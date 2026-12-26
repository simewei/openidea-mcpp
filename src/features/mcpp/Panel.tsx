import { useEffect, useState, type ReactNode } from "react";
import { onEditorEvent } from "@/editor/api";
import { onServerSettled } from "@/editor/lsp/availability";
import { tx } from "@/platform/i18n";
import { call, commands, type McppDependency, type McppLibrary, type McppMemberState } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { useMcppMembers } from "@/platform/mcppWorkspace";
import { basename, relativePath, useProject } from "@/platform/project";
import { Button, Icon, IconButton, SearchField, SegmentedControl, Select, SelectListbox } from "@/ui";
import { editorService, notifications, runConfigurationChecks } from "@/workbench/contributions";
import { change, openManifest, select, useMcpp, refresh, type Page } from ".";
import { readCompileTimes, localFile } from "./compileTimes";
import { graph, type Link } from "./moduleGraph";
import { useBuilds } from "./builds";
import { useRead } from "./useRead";
import { executeAction, executeActionOrThrow } from "@/platform/actions";
import s from "./Panel.module.css";

function Heading({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  return (
    <div className={s.heading}>
      <strong>{children}</strong>
      {extra}
    </div>
  );
}

function Version({ root, lib, current }: { root: string; lib: McppLibrary; current?: string }) {
  const [choice, set] = useState("");
  const busy = useMcpp((state) => state.busy);
  const versions = lib.versions.filter((v) => v !== current);
  const version = versions.includes(choice) ? choice : versions[0];
  const dependency = lib.identity;
  if (!version)
    return (
      <div className={s.note}>
        {current ? tx`No other versions available for ${dependency}.` : tx`No versions available for ${dependency}.`}
      </div>
    );
  return (
    <div className={s.controls}>
      <Select
        className={s.grow}
        aria-label={tx("Version")}
        value={version}
        options={versions.map((value) => ({ value, label: value, verbatim: true }))}
        onChange={set}
        disabled={busy}
      />
      <Button
        variant="primary"
        disabled={busy}
        onClick={() =>
          void change(
            root,
            current ? { kind: "change", dependency, previous: current, version } : { kind: "add", dependency, version },
          )
        }
      >
        {current ? tx("Change Version") : tx("Add to project")}
      </Button>
    </div>
  );
}

function DepDetails({ row, root }: { row: McppDependency; root: string }) {
  const busy = useMcpp((state) => state.busy);
  const { identity: dependency, version: previous } = row;
  const query = dependency.slice(dependency.lastIndexOf(".") + 1);
  const { data, notice } = useRead(dependency, (id) => call(commands.mcppLibrarySearch(root, query, null, id)));
  const lib = data?.packages.find((item) => item.identity === dependency);
  if (!previous) return null;
  return (
    <div className={s.detail}>
      {notice}
      {lib ? (
        <Version root={root} lib={lib} current={previous} />
      ) : (
        data && <div className={s.note}>{tx`No other versions available for ${dependency}.`}</div>
      )}
      <div className={s.controls}>
        <Button
          size="small"
          disabled={busy}
          title={tx("Update within the declared version range")}
          onClick={() => void change(root, { kind: "update", dependency, previous })}
        >
          {tx("Update lock file")}
        </Button>
        <Button
          variant="ghost"
          className={s.remove}
          size="small"
          disabled={busy}
          onClick={() => void change(root, { kind: "remove", dependency, previous })}
        >
          {tx("Remove dependency")}
        </Button>
      </div>
    </div>
  );
}

function CompileTimes({ root }: { root: string }) {
  const record = useBuilds((s) => s.members.get(root));
  const { data, notice } = useRead(record ?? root, (_, signal) => readCompileTimes(root, signal, record));
  async function open(path: string) {
    const available = await localFile(path);
    if (useMcpp.getState().root !== root) return;
    if (!available) {
      notifications().notify({ level: "warning", title: tx`Cannot open build source ${path}.` });
      return;
    }
    await editorService().openFile(path, { focus: true });
  }
  if (!data) return notice;
  if (!data.length) return <div className={s.note}>{tx("Compile times appear after a successful build.")}</div>;
  return (
    <div className={s.branch}>
      <div className={s.note}>
        {tx("Times are from each file’s most recent compilation, which may be from an earlier build.")}
      </div>
      {data.map(({ path, module, ms }) => (
        <button type="button" className={s.row} title={path} key={path} onClick={() => void open(path)}>
          <Icon name={module ? "module" : "file"} />
          <span className={s.grow}>
            {module && <span className={s.name}>{module}</span>}
            <span className={module ? s.meta : s.name}>{relativePath(root, path)}</span>
          </span>
          <span>{tx`${ms} ms`}</span>
        </button>
      ))}
    </div>
  );
}

function TestPrograms({ root }: { root: string }) {
  const [expanded, setExpanded] = useState(false);
  const base = runConfigurationChecks()
    ?.configurations()
    .find(
      (c) =>
        c.kind === "mcpp" &&
        c.detected &&
        c.params?.mcppRoot === root &&
        c.params.mcppAction === "test" &&
        !c.params.mcppTest,
    );
  if (!base) return null;
  return (
    <details className={s.group} onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>
        <Icon name="chevron-right" size={12} />
        <Icon name="run" />
        {tx("Test programs")}
      </summary>
      {expanded && <Programs root={root} base={base} />}
    </details>
  );
}

function Programs({ root, base }: { root: string; base: object }) {
  const { data, notice } = useRead(base, async () => {
    await executeActionOrThrow("run.loadMcppTests", root);
    return (
      runConfigurationChecks()
        ?.configurations()
        .filter((c) => c.kind === "mcpp" && c.params?.mcppRoot === root && c.params.mcppTest && !c.params.mcppCase) ??
      []
    );
  });
  if (!data) return notice;
  if (!data.length) return <div className={s.note}>{tx("No test programs found.")}</div>;
  return data.map((c) => (
    <div className={s.line} key={c.id}>
      <strong>{c.params!.mcppTest}</strong>
      <Button size="small" icon="run" onClick={() => void executeAction("run.runConfig", c)}>
        {tx("Run")}
      </Button>
    </div>
  ));
}

function issueLabel(state: McppMemberState) {
  switch (state) {
    case "missing":
      return tx("Missing mcpp.toml");
    case "invalid":
      return tx("Invalid MCPP member declaration");
    case "outside":
      return tx("Outside the workspace or linked directory");
    case "duplicate":
      return tx("Duplicate MCPP member");
    case "excluded":
      return tx("Excluded by project settings");
    case "choose":
      return tx("Choose a build system");
    case "cmake":
      return "CMake";
    default:
      return "";
  }
}

type Summary = {
  targets?: { name: string; configuration?: string }[];
  toolchain?: string;
};
function BuildStatus({
  root,
  workspace = false,
  unassigned = false,
}: {
  root: string;
  workspace?: boolean;
  unassigned?: boolean;
}) {
  const record = useBuilds((s) => (workspace ? s.latest : s.members).get(root));
  if (!record || (unassigned && record.packages.some(Boolean))) return null;
  const status =
    record.status === "ok"
      ? tx("Success")
      : record.status === "running"
        ? tx("Running")
        : record.status === "cancelled"
          ? tx("Cancelled")
          : tx("Failed");
  return (
    <div className={s.note} title={record.directory ?? root}>
      {[
        workspace ? tx("Workspace build") : tx("Last build"),
        status,
        record.profile,
        record.finishedAt && new Date(record.finishedAt).toLocaleString(),
      ]
        .filter(Boolean)
        .join(" · ")}
    </div>
  );
}
function Project({ root, rows }: { root: string; rows?: McppDependency[] }) {
  const [open, setOpen] = useState("");
  const [times, setTimes] = useState(false);
  const { data, notice } = useRead(
    "summary",
    async (id) => JSON.parse(await call(commands.mcppView(root, "summary", id))) as Summary,
    0,
    [root, "summary"],
  );
  return (
    <>
      <Heading
        extra={
          <Button size="small" variant="ghost" onClick={() => openManifest(root)}>
            mcpp.toml
          </Button>
        }
      >
        {tx("Build targets")}
      </Heading>
      {notice}
      {data?.targets?.map((target) => (
        <div className={s.line} key={target.name + target.configuration}>
          <Icon name="module" />
          <strong>{target.name}</strong>
          <span className={s.meta}>{target.configuration}</span>
        </div>
      ))}
      {data?.toolchain && <div className={s.note}>{data.toolchain}</div>}
      <BuildStatus root={root} />
      <TestPrograms root={root} />
      <details className={s.group} onToggle={(e) => setTimes(e.currentTarget.open)}>
        <summary>
          <Icon name="chevron-right" size={12} />
          <Icon name="clock" />
          {tx("Compile times")}
        </summary>
        {times && <CompileTimes root={root} />}
      </details>
      <Heading
        extra={
          <Button size="small" icon="plus" onClick={() => select(root, "libraries")}>
            {tx("Add library")}
          </Button>
        }
      >
        {tx("Dependencies")} {rows?.length}
      </Heading>
      {rows?.length === 0 && <div className={s.note}>{tx("No dependencies declared in mcpp.toml.")}</div>}
      {rows?.map((row) => {
        const key = row.section + ":" + row.identity;
        const expanded = key === open;
        const section =
          row.section === "dev-dependencies"
            ? tx("Development")
            : row.section === "build-dependencies"
              ? tx("Build")
              : tx("Direct dependency");
        return (
          <div key={key}>
            <button
              type="button"
              className={s.row}
              title={!row.editable ? tx("Edit in mcpp.toml") : undefined}
              aria-expanded={row.editable ? expanded : undefined}
              onClick={() => (row.editable ? setOpen(expanded ? "" : key) : openManifest(root))}
            >
              <Icon name="library" />
              <span className={s.grow}>
                <span className={s.name}>{row.identity}</span>
                <span className={s.meta}>
                  {section}
                  {row.resolved && " · mcpp.lock " + row.resolved}
                </span>
              </span>
              <span>{row.version}</span>
              <Icon name={row.editable ? (expanded ? "chevron-down" : "chevron-right") : "edit"} size={12} />
            </button>
            {expanded && row.editable && <DepDetails root={root} row={row} />}
          </div>
        );
      })}
      <div className={s.shortcuts}>
        <Button variant="ghost" icon="hierarchy" onClick={() => void executeAction("mcpp.showModuleGraph", root)}>
          {tx("Module dependency graph")}
        </Button>
        <Button variant="ghost" icon="package" onClick={() => void executeAction("mcpp.showPackageGraph", root)}>
          {tx("Package dependency graph")}
        </Button>
        <Button variant="ghost" icon="folder" onClick={() => select(root, "cache")}>
          {tx("Cache and downloads")}
        </Button>
      </div>
    </>
  );
}

function Libraries({ root, rows }: { root: string; rows?: McppDependency[] }) {
  const [text, search] = useState("");
  const [index, filter] = useState("");
  const [selected, pick] = useState("");

  const query = text.trim();
  const { data, notice, previous } = useRead(
    JSON.stringify([index, query]),
    (id) => call(commands.mcppLibrarySearch(root, query, index || null, id)),
    250,
  );
  const indexes = previous?.indexes ?? [];
  const lib = data?.packages.find((item) => item.identity === selected) ?? data?.packages[0];
  const installed = rows?.find((row) => row.section === "dependencies" && row.identity === lib?.identity);
  const count = data?.packages.length ?? 0,
    total = data?.total ?? 0;
  return (
    <div className={s.library}>
      <div className={s.filters}>
        <SearchField
          className={s.grow}
          placeholder={tx("Library name or keyword")}
          aria-label={tx("Search MCPP libraries")}
          value={text}
          onChange={search}
        />
        <Select
          aria-label={tx("Index")}
          value={index}
          onChange={filter}
          options={[
            { value: "", label: tx("All indexes") },
            ...indexes.map((value) => ({ value, label: value, verbatim: true })),
          ]}
        />
      </div>
      {notice}
      {data && (
        <div className={s.note}>
          {total > count ? tx`Showing ${count} of ${total} libraries` : tx`${count} libraries`}
        </div>
      )}
      {data && !count && <div className={s.note}>{tx("Try a different name or index.")}</div>}
      <div className={s.list}>
        {data?.packages.map((item) => (
          <button
            key={item.identity}
            type="button"
            className={s.row}
            aria-pressed={item === lib}
            onClick={() => pick(item.identity)}
          >
            <Icon name="library" />
            <span className={s.grow}>
              <span className={s.name}>{item.identity}</span>
              <span className={s.short}>{item.description}</span>
            </span>
            <span className={s.meta}>{item.latest}</span>
          </button>
        ))}
      </div>
      {lib && (
        <div className={s.info}>
          <strong>{lib.identity}</strong>
          {lib.description && <div>{lib.description}</div>}
          <div className={s.meta}>{[lib.index, ...lib.licenses].filter(Boolean).join(" · ")}</div>
          {lib.repo && /^https?:\/\//i.test(lib.repo) && (
            <button type="button" className={s.link} onClick={() => void openExternalUrl(lib.repo!)}>
              {tx("Repository")} ↗
            </button>
          )}
          {rows &&
            (installed ? (
              <Button onClick={() => select(root, "project")}>
                {tx("In project")} · {installed.version ?? "mcpp.toml"}
              </Button>
            ) : (
              <Version key={lib.identity} root={root} lib={lib} />
            ))}
        </div>
      )}
    </div>
  );
}

function roleName(role: string) {
  if (role === "import") return tx("Imported by");
  if (role === "dependent") return tx("Required by");
  if (role === "dependency") return tx("Depends on");
  if (role.endsWith("-interface")) return tx("Module interface");
  if (role.endsWith("-implementation")) return tx("Module implementation");
  return tx("Source");
}

function Source({ link }: { link: Link }) {
  const { path, pos, role, name } = link;
  const label = path && path === name ? basename(path) : name;
  const body = (
    <>
      <span className={s.meta}>{roleName(role)}</span>
      <span className={s.grow}>
        {label}
        {pos && ":" + (pos.line + 1)}
      </span>
    </>
  );
  return path ? (
    <button
      type="button"
      className={s.row}
      title={path}
      onClick={() => void editorService().openFile(path, { selection: pos ?? { line: 0, col: 0 }, focus: true })}
    >
      {body}
    </button>
  ) : (
    <div className={s.line}>{body}</div>
  );
}

function Modules({ root }: { root: string }) {
  const [kind, set] = useState<"modules" | "packages">("modules");
  const [query, search] = useState("");
  const [revision, update] = useState(0);
  const { data, notice } = useRead(kind + revision, (id) => graph(root, kind, id), 0, [root, kind]);
  useEffect(
    () =>
      onEditorEvent((e) => {
        if (e.type === "activeEditorChanged" || e.type === "docSaved") update((i) => i + 1);
      }),
    [],
  );
  useEffect(() => (kind === "modules" ? onServerSettled(() => update((i) => i + 1)) : undefined), [kind]);
  const keyword = query.trim().toLowerCase();
  const groups = data?.filter(
    (group) =>
      group.name.toLowerCase().includes(keyword) ||
      group.links.some((link) => link.name.toLowerCase().includes(keyword)),
  );
  return (
    <>
      <div className={s.filters}>
        <Select
          value={kind}
          onChange={set}
          aria-label={tx("Graph")}
          options={[
            { value: "modules", label: tx("C++ Modules") },
            { value: "packages", label: tx("Packages") },
          ]}
        />
        <SearchField
          className={s.grow}
          aria-label={tx("Filter")}
          placeholder={tx("Filter")}
          value={query}
          onChange={search}
        />
      </div>
      <Button
        size="small"
        icon="hierarchy"
        className={s.graphButton}
        onClick={() => void executeAction(kind === "modules" ? "mcpp.showModuleGraph" : "mcpp.showPackageGraph", root)}
      >
        {kind === "modules" ? tx("Module dependency graph") : tx("Package dependency graph")}
      </Button>
      {notice}
      {groups && !groups.length && (
        <div className={s.note}>{keyword ? tx("No matches") : tx("Build the project to load the graph.")}</div>
      )}
      {groups?.map((group) => (
        <details open key={group.name} className={s.group}>
          <summary>
            <Icon name="chevron-right" size={12} />
            <Icon name={kind === "modules" ? "module" : "package"} />
            <span className={s.grow}>{group.name}</span>
            <span className={s.meta}>{group.links.length}</span>
          </summary>
          <div className={s.branch}>
            {group.links.map((link) => (
              <Source key={[link.name, link.role, link.pos?.line, link.pos?.col].join(":")} link={link} />
            ))}
          </div>
        </details>
      ))}
    </>
  );
}

type Inventory = {
  root: string;
  totalText: string;
  totalEntries: number;
  byKind: { kind: string; bytesText: string; entries: number }[];
  topLabels: { label: string; bytesText: string; entries: number }[];
};
function Cache({ root }: { root: string }) {
  const { data, notice } = useRead(
    "cache",
    async (id) => JSON.parse(await call(commands.mcppView(root, "cache", id))) as Inventory,
  );
  const busy = useMcpp((state) => state.busy);
  const entries = data?.totalEntries ?? 0;
  return (
    <>
      <Heading>{tx("Project dependencies")}</Heading>
      <div className={s.controls}>
        <Button size="small" disabled={busy} onClick={() => void change(root, { kind: "fetch", from: null })}>
          {tx("Fetch missing dependencies")}
        </Button>
        <Button size="small" disabled={busy} onClick={() => void change(root, { kind: "offline" })}>
          {tx("Import offline dependencies…")}
        </Button>
      </div>
      <Heading>{tx("Global build cache")}</Heading>
      {notice}
      {data && (
        <>
          <div className={s.line}>
            <Icon name="folder" />
            <strong>{data.totalText}</strong>
            <span className={s.meta}>{tx`${entries} entries`}</span>
          </div>
          {data.root && <div className={s.note}>{data.root}</div>}
          {data.byKind?.map((item) => (
            <div className={s.line} key={item.kind}>
              <span className={s.grow}>{item.kind}</span>
              {item.bytesText}
            </div>
          ))}
          {!!data.topLabels?.length && <Heading>{tx("Largest entries")}</Heading>}
          {data.topLabels?.map((item) => (
            <div key={item.label} className={s.line}>
              <span className={s.grow}>{item.label}</span>
              {item.bytesText}
            </div>
          ))}
        </>
      )}
    </>
  );
}

function Content({ root, page }: { root: string; page: Page }) {
  const { data, notice } = useRead(root, () => call(commands.mcppDependencies(root)), 0, [root, "dependencies"]);
  return (
    <>
      {notice}
      {page === "project" ? <Project root={root} rows={data} /> : <Libraries root={root} rows={data} />}
    </>
  );
}
export function Panel() {
  const { roots, root, page, busy } = useMcpp();
  const members = useMcppMembers((s) => s.members);
  const trusted = useProject((s) => s.project?.trusted);
  const workspace = members.some((m) => m.workspaceRoot);
  const issues = new Map(
    members
      .filter((m) => m.workspaceRoot && issueLabel(m.state))
      .map((m) => [JSON.stringify([m.workspaceRoot, m.root, m.state]), m]),
  );
  const memberByRoot = new Map(members.filter((m) => m.state === "ready").map((m) => [m.root, m]));
  const options = roots.map((value) => {
    const member = memberByRoot.get(value);
    const relative = member?.workspaceRoot && relativePath(member.workspaceRoot, value);
    return {
      value,
      label: member?.name || basename(value),
      detail: relative || value,
      keywords: value,
      icon: "folder",
      verbatim: true,
      verbatimDetail: true,
    };
  });
  const count = roots.length;
  const activeWorkspace = memberByRoot.get(root)?.workspaceRoot;
  if (!root && !workspace) return null;
  return (
    <div className={s.panel} data-mcpp={page}>
      {root && trusted && (
        <div className={s.top}>
          <SegmentedControl<Page>
            className={s.tabs}
            value={page}
            aria-label="MCPP"
            options={[
              { value: "project", label: tx("Project") },
              { value: "libraries", label: tx("Libraries") },
              { value: "modules", label: tx("Modules") },
              { value: "cache", label: tx("Cache") },
            ]}
            onChange={(p) => select(root, p)}
          />
          <IconButton icon="refresh" title={tx("Refresh")} onClick={refresh} />
        </div>
      )}
      {workspace && (
        <div className={s.heading}>
          <strong>
            {tx("Members")} · {count}
          </strong>
        </div>
      )}
      {root && (
        <div className={s.member}>
          {roots.length > 1 ? (
            <Select
              className={s.grow}
              aria-label={tx("Choose an MCPP project")}
              value={root || null}
              searchable
              placeholder={tx("Choose an MCPP project")}
              searchPlaceholder={tx("Search members")}
              options={options}
              onChange={(r) => select(r, page)}
              disabled={busy}
            />
          ) : (
            <>
              <Icon name="folder" />
              <strong title={root}>{basename(root)}</strong>
            </>
          )}
          {busy && (
            <span className={s.meta} role="status">
              {tx("Working…")}
            </span>
          )}
        </div>
      )}
      {trusted && activeWorkspace && <BuildStatus root={activeWorkspace} workspace unassigned />}
      {!root &&
        trusted &&
        members
          .filter((m) => m.state === "virtualRoot")
          .map((m) => <BuildStatus key={m.root} root={m.root} workspace />)}
      {!root && count > 0 && (
        <SelectListbox
          value={null}
          options={options}
          onChoose={(r) => select(r, page)}
          searchable
          searchLabel={tx("Search members")}
          searchPlaceholder={tx("Search members")}
          aria-label={tx("Choose an MCPP project")}
          highlightMatches
          listClassName={s.projects}
        />
      )}
      <div className={s.body} key={root}>
        {root && (workspace || !trusted) && (
          <div className={s.note} title={root}>
            {root}
          </div>
        )}
        {issues.size > 0 && (
          <details className={s.group} open={!count}>
            <summary>
              <Icon name="chevron-right" size={12} />
              {tx("Unavailable members")} · {issues.size}
            </summary>
            {[...issues].map(([key, m]) => (
              <div key={key} className={s.note}>
                {m.root} · {issueLabel(m.state)}
              </div>
            ))}
          </details>
        )}
        {!root || !trusted ? null : page === "modules" ? (
          <Modules root={root} />
        ) : page === "cache" ? (
          <Cache root={root} />
        ) : (
          <Content page={page} root={root} />
        )}
      </div>
    </div>
  );
}
