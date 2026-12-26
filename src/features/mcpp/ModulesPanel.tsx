import { useEffect, useState } from "react";
import { activeEditor, onEditorEvent } from "@/editor/api";
import { onServerSettled } from "@/editor/lsp/availability";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import { EmptyState, Icon, IconButton, SearchField } from "@/ui";
import { editorService } from "@/workbench/contributions";
import { owner, refresh, setFollowEditor, useMcpp } from ".";
import { moduleGraph, type Link } from "./moduleGraph";
import { MemberChooser, MemberPicker } from "./shared";
import { useRead } from "./useRead";
import s from "./ModulesPanel.module.css";

function roleName(role: string) {
  if (role === "import") return tx("Imported by");
  if (role.endsWith("-interface")) return tx("Module interface");
  if (role.endsWith("-implementation")) return tx("Module implementation");
  return tx("Source");
}

function roleTag(role: string) {
  if (role.endsWith("-interface")) return "interface";
  if (role.endsWith("-implementation")) return "impl";
  return "";
}

function roleIcon(role: string) {
  if (role === "import") return "arrow-right" as const;
  if (role.endsWith("-interface")) return "module" as const;
  return "file" as const;
}

function Source({ link }: { link: Link }) {
  const { path, pos, role, name } = link;
  const label = path && path === name ? basename(path) : name;
  const display = `${label}${pos ? `:${pos.line + 1}` : ""}`;
  const tag = roleTag(role);
  const tip = [roleName(role), path || name].filter(Boolean).join(" · ");
  const isInterface = role.endsWith("-interface");
  const body = (
    <>
      <Icon name={roleIcon(role)} size={13} className={isInterface ? s.ifaceIcon : s.refIcon} />
      <span className={isInterface ? s.pathStrong : s.path}>{display}</span>
      {tag && <span className={s.roleTag}>{tag}</span>}
    </>
  );
  return path ? (
    <button
      type="button"
      className={s.row}
      title={tip}
      onClick={() => void editorService().openFile(path, { selection: pos ?? { line: 0, col: 0 }, focus: true })}
    >
      {body}
    </button>
  ) : (
    <div className={s.line} title={tip}>
      {body}
    </div>
  );
}

export function ModulesHeaderActions() {
  const root = useMcpp((state) => state.root);
  const followEditor = useMcpp((state) => state.followEditor);
  const trusted = useProject((state) => state.project?.trusted);
  if (!trusted) return null;
  return (
    <>
      <IconButton
        icon="locate"
        size="small"
        title={tx("Follow active editor")}
        pressed={followEditor}
        onClick={() => setFollowEditor(!followEditor)}
      />
      {root && (
        <IconButton
          icon="hierarchy"
          size="small"
          title={tx("Module dependency graph")}
          onClick={() => void executeAction("mcpp.showModuleGraph", root)}
        />
      )}
      <IconButton icon="refresh" size="small" title={tx("Refresh")} onClick={refresh} />
    </>
  );
}

function ModulesContent({ root }: { root: string }) {
  const followEditor = useMcpp((state) => state.followEditor);
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const [activePath, setActivePath] = useState(() => activeEditor()?.ctx.path ?? "");

  const { data, notice } = useRead(`${root}:${revision}`, (id) => moduleGraph(root, id), 0, [root, "modules"]);

  useEffect(
    () =>
      onEditorEvent((e) => {
        if (e.type === "activeEditorChanged") {
          setActivePath(activeEditor()?.ctx.path ?? "");
          setRevision((i) => i + 1);
        } else if (e.type === "docSaved") {
          setRevision((i) => i + 1);
        }
      }),
    [],
  );
  useEffect(() => onServerSettled(() => setRevision((i) => i + 1)), []);

  const keyword = query.trim().toLowerCase();
  const inCurrentFile =
    followEditor &&
    !keyword &&
    !!activePath &&
    owner(activePath) === root &&
    data?.groups.some((group) => group.links.some((link) => link.path === activePath));

  const groups = data?.groups.filter((group) => {
    if (inCurrentFile) return group.links.some((link) => link.path === activePath);
    if (!keyword) return true;
    return (
      group.name.toLowerCase().includes(keyword) ||
      group.links.some((link) => link.name.toLowerCase().includes(keyword))
    );
  });

  const sourceLabel = data?.live ? "mcppls" : tx("Build graph");
  const scopeLabel = inCurrentFile ? tx("Current file") : tx("All modules");

  return (
    <div className={s.panel} data-mcpp="modules">
      <div className={s.toolbar}>
        <MemberPicker />
        <SearchField
          className={s.grow}
          aria-label={tx("Filter")}
          placeholder={tx("Filter")}
          value={query}
          onChange={setQuery}
        />
      </div>
      {data && (
        <div className={s.statusBar}>
          <span className={s.statusLeft}>
            {groups ? `${groups.length} · ` : ""}
            {scopeLabel} · {sourceLabel}
          </span>
          {followEditor && !keyword && activePath && owner(activePath) === root && (
            <button type="button" className={s.linkBtn} onClick={() => setFollowEditor(false)}>
              {tx("Show all")}
            </button>
          )}
          {!followEditor && (
            <button type="button" className={s.linkBtn} onClick={() => setFollowEditor(true)}>
              {tx("Follow active editor")}
            </button>
          )}
        </div>
      )}
      {notice}
      <div className={s.body}>
        {groups && !groups.length && (
          <div className={s.note}>{keyword ? tx("No matches") : tx("Build the project to load the graph.")}</div>
        )}
        {groups?.map((group) => (
          <details key={group.name} className={s.group}>
            <summary>
              <Icon name="chevron-right" size={12} className={s.chevron} />
              <Icon name="module" size={14} className={s.modIcon} />
              <span className={s.modName}>{group.name}</span>
              <span className={s.count}>{group.links.length}</span>
            </summary>
            <div className={s.branch}>
              {group.links.map((link) => (
                <Source key={[link.name, link.role, link.pos?.line, link.pos?.col].join(":")} link={link} />
              ))}
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}

export function ModulesPanel() {
  const root = useMcpp((state) => state.root);
  const trusted = useProject((state) => state.project?.trusted);
  if (!trusted) {
    return <EmptyState title={tx("C++ Modules")}>{tx("Trust this project to inspect C++ modules.")}</EmptyState>;
  }
  if (!root) {
    return (
      <div className={s.panel}>
        <MemberChooser />
      </div>
    );
  }
  return <ModulesContent key={root} root={root} />;
}
