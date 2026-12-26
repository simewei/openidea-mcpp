import { useMemo, useState } from "react";
import { executeAction, executeActionOrThrow } from "@/platform/actions";
import { useContextKeys } from "@/platform/context";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { useMcppMembers, useMcppProfiles } from "@/platform/mcppWorkspace";
import { basename, relativePath, useProject } from "@/platform/project";
import { Button, Icon, IconButton, SearchField } from "@/ui";
import { editorService, runConfigurationChecks, toolWindowService } from "@/workbench/contributions";
import { McppProfileSelect } from "@/workbench/McppProfileSelect";
import { useBuilds } from "./builds";
import { openManifest, refresh, selectRoot, useMcpp } from ".";
import { BuildStatus, issueLabel, MemberChooser, memberDisplayName, memberMap } from "./shared";
import { useRead } from "./useRead";
import shared from "./shared.module.css";
import s from "./ProjectPanel.module.css";

type Summary = {
  targets?: { name: string; configuration?: string; kind?: string; main?: string }[];
  toolchain?: string;
};

export function ProjectHeaderActions() {
  const root = useMcpp((state) => state.root);
  const trusted = useProject((state) => state.project?.trusted);
  const building = useContextKeys((c) => !!c["build.running"]);
  if (!trusted) return null;
  return (
    <>
      {root && (
        <IconButton
          icon="build-project"
          size="small"
          title={tx("Build Member")}
          disabled={building}
          onClick={() => void executeAction("build.buildModule", { target: root })}
        />
      )}
      {root && <IconButton icon="file-toml" size="small" title={tx("mcpp.toml")} onClick={() => openManifest(root)} />}
      <IconButton icon="refresh" size="small" title={tx("Refresh")} onClick={refresh} />
    </>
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
    <section className={s.section}>
      <details className={s.group} onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary>
          <Icon name="chevron-right" size={12} />
          <Icon name="run" size={14} />
          {tx("Test programs")}
        </summary>
        {expanded && <Programs root={root} base={base} />}
      </details>
    </section>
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
  return (
    <>
      {data.map((c) => (
        <div className={s.line} key={c.id}>
          <Icon name="run" size={13} />
          <strong className={s.grow}>{c.params!.mcppTest}</strong>
          <Button size="small" icon="run" onClick={() => void executeAction("run.runConfig", c)}>
            {tx("Run")}
          </Button>
        </div>
      ))}
    </>
  );
}

function MemberDetail({ root, name }: { root: string; name: string }) {
  const building = useContextKeys((c) => !!c["build.running"]);
  const busy = useMcpp((state) => state.busy);
  const { data, notice } = useRead(
    "summary",
    async (id) => JSON.parse(await call(commands.mcppView(root, "summary", id))) as Summary,
    0,
    [root, "summary"],
  );
  const configs = runConfigurationChecks()?.configurations() ?? [];
  const testAll = configs.find(
    (c) =>
      c.kind === "mcpp" &&
      c.detected &&
      c.params?.mcppRoot === root &&
      c.params.mcppAction === "test" &&
      !c.params.mcppTest,
  );
  const cleanAvailable = configs.some(
    (c) => c.detected && c.kind === "mcpp" && c.params?.mcppAction === "clean" && c.cwd === root,
  );

  return (
    <>
      <div className={s.card}>
        <div className={s.cardHeader}>
          <span className={s.cardTitle} title={root}>
            {name}
          </span>
          {busy && (
            <span className={s.meta} role="status">
              {tx("Working…")}
            </span>
          )}
        </div>
        <BuildStatus root={root} />
        <div className={s.profileRow}>
          <span className={s.meta}>{tx("Build profile")}</span>
          <McppProfileSelect root={root} className={s.grow} />
        </div>
        {data?.toolchain && <div className={s.meta}>{data.toolchain}</div>}
      </div>

      <section className={s.section}>
        <div className={s.sectionTitle}>
          <span>{tx("Lifecycle")}</span>
        </div>
        <div className={s.lifecycleGrid}>
          <button
            type="button"
            className={s.lifecycleBtn}
            disabled={building}
            onClick={() => void executeAction("build.buildModule", { target: root })}
          >
            <Icon name="build-project" size={14} />
            <span>build</span>
          </button>
          <button
            type="button"
            className={s.lifecycleBtn}
            disabled={!testAll}
            onClick={() => testAll && void executeAction("run.runConfig", testAll)}
          >
            <Icon name="run" size={14} />
            <span>test</span>
          </button>
          <button
            type="button"
            className={s.lifecycleBtn}
            disabled={building || !cleanAvailable}
            onClick={() => void executeAction("mcpp.clean", root)}
          >
            <Icon name="trash" size={14} />
            <span>clean</span>
          </button>
          <button type="button" className={s.lifecycleBtn} onClick={() => toolWindowService().show("mcpp-cache", true)}>
            <Icon name="download" size={14} />
            <span>fetch</span>
          </button>
        </div>
      </section>

      <section className={s.section}>
        <div className={s.sectionTitle}>
          <span>{tx("Build targets")}</span>
          <Button size="small" variant="ghost" onClick={() => openManifest(root)}>
            mcpp.toml
          </Button>
        </div>
        {notice}
        {data?.targets?.map((target) => {
          const entry = target.main ? `${root.replace(/\/$/, "")}/${target.main.replace(/^\.\//, "")}` : null;
          return (
            <button
              type="button"
              className={s.row}
              key={target.name + (target.configuration ?? "")}
              title={entry ?? root}
              onClick={() => (entry ? void editorService().openFile(entry, { focus: true }) : openManifest(root))}
            >
              <Icon name="module" size={14} />
              {target.kind && <span className={shared.chip}>{target.kind}</span>}
              <span className={`${s.rowName} ${s.grow}`}>{target.name}</span>
              {target.configuration && (
                <span className={s.meta}>
                  {(target.configuration === "dev" || target.configuration === "release") &&
                    tx("Project default") + " · "}
                  {target.configuration}
                </span>
              )}
            </button>
          );
        })}
      </section>

      <TestPrograms root={root} />
    </>
  );
}

export function ProjectPanel() {
  const { roots, root, busy } = useMcpp();
  const members = useMcppMembers((state) => state.members);
  const profiles = useMcppProfiles((state) => state.values);
  const builds = useBuilds((state) => state.members);
  const trusted = useProject((state) => state.project?.trusted);
  const [filter, setFilter] = useState("");

  const workspace = members.some((m) => m.workspaceRoot);
  const byRoot = useMemo(() => memberMap(members), [members]);
  const issues = useMemo(
    () =>
      new Map(
        members
          .filter((m) => m.workspaceRoot && issueLabel(m.state))
          .map((m) => [JSON.stringify([m.workspaceRoot, m.root, m.state]), m]),
      ),
    [members],
  );
  const count = roots.length;
  const activeWorkspace = byRoot.get(root)?.workspaceRoot;
  const keyword = filter.trim().toLowerCase();
  const filteredRoots = useMemo(
    () =>
      roots.filter((value) => {
        if (!keyword) return true;
        const member = byRoot.get(value);
        const name = (member?.name || basename(value)).toLowerCase();
        const rel = ((member?.workspaceRoot && relativePath(member.workspaceRoot, value)) || value).toLowerCase();
        return name.includes(keyword) || rel.includes(keyword);
      }),
    [roots, byRoot, keyword],
  );

  if (!root && !workspace) return null;

  return (
    <div className={s.panel} data-mcpp="project">
      {workspace && root && (
        <section className={s.section}>
          <div className={s.sectionTitle}>
            <span>
              {tx("Members")} · {count}
            </span>
          </div>
          {count > 3 && (
            <SearchField
              aria-label={tx("Search members")}
              placeholder={tx("Search members")}
              value={filter}
              onChange={setFilter}
              onKeyDown={(e) => {
                if (e.key === "Enter" && filteredRoots[0]) selectRoot(filteredRoots[0]);
              }}
            />
          )}
          <div className={s.memberList}>
            {filteredRoots.map((value) => {
              const member = byRoot.get(value);
              const rel = member?.workspaceRoot ? relativePath(member.workspaceRoot, value) : value;
              const rec = builds.get(value);
              const profile = profiles[value];
              return (
                <button
                  type="button"
                  key={value}
                  className={s.row}
                  aria-pressed={value === root}
                  disabled={busy}
                  title={value}
                  onClick={() => selectRoot(value)}
                >
                  <span className={s.dot} data-status={rec?.status} aria-hidden="true" />
                  <span className={s.rowName}>{member?.name || basename(value)}</span>
                  <span className={`${s.meta} ${s.grow}`}>{rel}</span>
                  {profile && profile !== "project" && <span className={shared.chip}>{profile}</span>}
                </button>
              );
            })}
          </div>
          {trusted && activeWorkspace && <BuildStatus root={activeWorkspace} workspace unassigned />}
        </section>
      )}

      {!root && workspace && (
        <section className={s.section}>
          <div className={s.sectionTitle}>
            <span>
              {tx("Members")} · {count}
            </span>
          </div>
          {trusted &&
            members
              .filter((m) => m.state === "virtualRoot")
              .map((m) => <BuildStatus key={m.root} root={m.root} workspace />)}
          {count > 0 && <MemberChooser hideHeader />}
        </section>
      )}

      {root && !trusted && (
        <div className={s.note} title={root}>
          {root}
        </div>
      )}

      {root && trusted && <MemberDetail key={root} root={root} name={memberDisplayName(root, byRoot)} />}

      {issues.size > 0 && (
        <section className={s.section}>
          <details className={s.group} open={!count}>
            <summary>
              <Icon name="chevron-right" size={12} />
              {tx("Unavailable members")} · {issues.size}
            </summary>
            {[...issues].map(([key, m]) => (
              <div key={key} className={s.issueRow}>
                <span className={s.rowLabel} title={m.root}>
                  {m.root} · {issueLabel(m.state)}
                </span>
                {m.state === "choose" && trusted && (
                  <Button
                    size="small"
                    variant="ghost"
                    onClick={() => void executeAction("run.chooseBuildSystem", m.root)}
                  >
                    {tx("Choose…")}
                  </Button>
                )}
              </div>
            ))}
          </details>
        </section>
      )}
    </div>
  );
}
