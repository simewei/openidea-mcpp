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

function shortToolchain(raw?: string) {
  if (!raw) return undefined;
  const m = /^(llvm|gcc|clang|msvc)[-\s@]+([0-9]+(?:\.[0-9]+)*)/i.exec(raw.trim());
  return m ? `${m[1]} ${m[2]}` : raw;
}

function shortTargetKind(kind?: string, configuration?: string) {
  if (configuration === "build-program") return "build";
  if (kind === "executable") return "bin";
  if (kind === "library") return "lib";
  return kind || configuration || "";
}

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
    <details className={s.group} onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary className={s.treeHead}>
        <Icon name="chevron-right" size={12} className={s.chevron} />
        <span className={s.groupLabel}>{tx("Test programs")}</span>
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
  if (!data.length) return <div className={s.emptyNote}>{tx("No test programs found.")}</div>;
  return (
    <div className={s.groupBody}>
      {data.map((c) => (
        <button
          type="button"
          className={s.leaf}
          key={c.id}
          title={tx("Run")}
          onClick={() => void executeAction("run.runConfig", c)}
        >
          <Icon name="run" size={14} className={s.runIcon} />
          <span className={s.leafName}>{c.params!.mcppTest}</span>
          <span className={s.leafMeta}>{tx("Run")}</span>
        </button>
      ))}
    </div>
  );
}

function MemberDetail({ root, name }: { root: string; name: string }) {
  const building = useContextKeys((c) => !!c["build.running"]);
  const busy = useMcpp((state) => state.busy);
  const buildRecord = useBuilds((state) => state.members.get(root));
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
  const tc = shortToolchain(data?.toolchain);
  const targets = data?.targets ?? [];

  return (
    <>
      <div className={s.toolbar}>
        <span className={s.memberName} title={root}>
          {name}
        </span>
        <span className={s.sep} aria-hidden="true" />
        <McppProfileSelect root={root} variant="ghost" className={s.profileSelect} />
        {busy && (
          <span className={s.working} role="status">
            {tx("Working…")}
          </span>
        )}
      </div>

      {(buildRecord || tc) && (
        <div className={s.banner} title={data?.toolchain}>
          {buildRecord ? (
            <BuildStatus root={root} detail={tc} />
          ) : (
            <span className={s.bannerText}>{tc}</span>
          )}
        </div>
      )}

      <div className={s.tree}>
        <details open className={s.group}>
          <summary className={s.treeHead}>
            <Icon name="chevron-right" size={12} className={s.chevron} />
            <span className={s.groupLabel}>{tx("Lifecycle")}</span>
          </summary>
          <div className={s.groupBody}>
            <button
              type="button"
              className={s.leaf}
              disabled={building}
              onClick={() => void executeAction("build.buildModule", { target: root })}
            >
              <Icon name="build-project" size={14} className={s.leafIcon} />
              <span className={s.leafName}>build</span>
            </button>
            <button
              type="button"
              className={s.leaf}
              disabled={!testAll}
              onClick={() => testAll && void executeAction("run.runConfig", testAll)}
            >
              <Icon name="run" size={14} className={s.runIcon} />
              <span className={s.leafName}>test</span>
            </button>
            <button
              type="button"
              className={s.leaf}
              disabled={building || !cleanAvailable}
              onClick={() => void executeAction("mcpp.clean", root)}
            >
              <Icon name="trash" size={14} className={s.leafIcon} />
              <span className={s.leafName}>clean</span>
            </button>
            <button type="button" className={s.leaf} onClick={() => toolWindowService().show("mcpp-cache", true)}>
              <Icon name="download" size={14} className={s.leafIcon} />
              <span className={s.leafName}>fetch</span>
            </button>
          </div>
        </details>

        <details open className={s.group}>
          <summary className={s.treeHead}>
            <Icon name="chevron-right" size={12} className={s.chevron} />
            <span className={s.groupLabel}>{tx("Build targets")}</span>
            {targets.length > 0 && <span className={s.count}>{targets.length}</span>}
          </summary>
          <div className={s.groupBody}>
            {notice}
            {targets.map((target) => {
              const entry = target.main ? `${root.replace(/\/$/, "")}/${target.main.replace(/^\.\//, "")}` : null;
              const isBuildProgram = target.configuration === "build-program";
              const meta = shortTargetKind(target.kind, target.configuration);
              return (
                <button
                  type="button"
                  className={s.leaf}
                  key={target.name + (target.configuration ?? "")}
                  title={[entry ?? root, target.kind, target.configuration].filter(Boolean).join(" · ")}
                  onClick={() => (entry ? void editorService().openFile(entry, { focus: true }) : openManifest(root))}
                >
                  <Icon
                    name={isBuildProgram ? "settings" : target.kind === "executable" ? "run" : "module"}
                    size={14}
                    className={!isBuildProgram && target.kind === "executable" ? s.runIcon : s.leafIcon}
                  />
                  <span className={s.leafName}>{target.name}</span>
                  {meta && <span className={s.leafMeta}>{meta}</span>}
                </button>
              );
            })}
          </div>
        </details>

        <TestPrograms root={root} />
      </div>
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
        <section className={s.members}>
          <div className={s.membersHead}>
            <span>
              {tx("Members")} · {count}
            </span>
          </div>
          {count > 3 && (
            <div className={s.memberSearch}>
              <SearchField
                aria-label={tx("Search members")}
                placeholder={tx("Search members")}
                value={filter}
                onChange={setFilter}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filteredRoots[0]) selectRoot(filteredRoots[0]);
                }}
              />
            </div>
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
                  <span className={s.rowPath}>{rel}</span>
                  {profile && profile !== "project" && <span className={shared.tag}>{profile}</span>}
                </button>
              );
            })}
          </div>
          {trusted && activeWorkspace && (
            <div className={s.banner}>
              <BuildStatus root={activeWorkspace} workspace unassigned />
            </div>
          )}
        </section>
      )}

      {!root && workspace && (
        <section className={s.members}>
          <div className={s.membersHead}>
            <span>
              {tx("Members")} · {count}
            </span>
          </div>
          {trusted &&
            members
              .filter((m) => m.state === "virtualRoot")
              .map((m) => (
                <div className={s.banner} key={m.root}>
                  <BuildStatus root={m.root} workspace />
                </div>
              ))}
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
        <details className={s.issues} open={!count}>
          <summary className={s.treeHead}>
            <Icon name="chevron-right" size={12} className={s.chevron} />
            <span className={s.groupLabel}>
              {tx("Unavailable members")} · {issues.size}
            </span>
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
      )}
    </div>
  );
}
