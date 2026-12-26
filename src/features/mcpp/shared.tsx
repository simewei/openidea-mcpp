import { useMemo, useState } from "react";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { McppMember, McppMemberState } from "@/platform/ipc";
import { useMcppMembers } from "@/platform/mcppWorkspace";
import { basename, relativePath, useProject } from "@/platform/project";
import { Button, Icon, SearchField, Select, type SelectProps } from "@/ui";
import { useBuilds } from "./builds";
import { refresh, selectRoot, useMcpp } from ".";
import s from "./shared.module.css";

export function issueLabel(state: McppMemberState) {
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

export function memberMap(members: readonly McppMember[]) {
  return new Map(members.filter((m) => m.state === "ready").map((m) => [m.root, m]));
}

export function memberDisplayName(root: string, byRoot: ReadonlyMap<string, McppMember>) {
  return byRoot.get(root)?.name || basename(root);
}

export function useMemberOptions() {
  const roots = useMcpp((state) => state.roots);
  const members = useMcppMembers((state) => state.members);
  return useMemo(() => {
    const byRoot = memberMap(members);
    return roots.map((value) => {
      const member = byRoot.get(value);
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
  }, [roots, members]);
}

export function MemberPicker({
  className,
  variant = "ghost",
}: {
  className?: string;
  variant?: SelectProps["variant"];
}) {
  const { roots, root, busy } = useMcpp();
  const options = useMemberOptions();
  if (!roots.length || (roots.length === 1 && root === roots[0])) return null;
  return (
    <Select
      variant={variant}
      className={className ? `${s.memberSelect} ${className}` : s.memberSelect}
      aria-label={tx("Choose an MCPP project")}
      value={root || null}
      searchable
      placeholder={tx("Choose an MCPP project")}
      searchPlaceholder={tx("Search members")}
      options={options}
      onChange={(next) => selectRoot(next)}
      disabled={busy}
    />
  );
}

export function MemberChooser({ hideHeader = false }: { hideHeader?: boolean }) {
  const { roots, busy } = useMcpp();
  const members = useMcppMembers((state) => state.members);
  const trusted = useProject((state) => state.project?.trusted);
  const options = useMemberOptions();
  const [query, setQuery] = useState("");
  const keyword = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      options.filter((item) => {
        if (!keyword) return true;
        return (
          item.label.toLowerCase().includes(keyword) ||
          (item.detail?.toLowerCase().includes(keyword) ?? false) ||
          item.value.toLowerCase().includes(keyword)
        );
      }),
    [options, keyword],
  );
  const issues = useMemo(() => members.filter((m) => m.workspaceRoot && issueLabel(m.state)), [members]);

  if (!roots.length) {
    return (
      <div className={s.chooserEmpty}>
        <div>{tx("No available MCPP members.")}</div>
        {issues.map((m) => (
          <div key={`${m.root}:${m.state}`} className={s.status}>
            <span className={s.text} title={m.root}>
              {m.root} · {issueLabel(m.state)}
            </span>
            {m.state === "choose" && trusted && (
              <Button size="small" variant="ghost" onClick={() => void executeAction("run.chooseBuildSystem", m.root)}>
                {tx("Choose…")}
              </Button>
            )}
          </div>
        ))}
        <Button size="small" icon="refresh" onClick={refresh}>
          {tx("Refresh")}
        </Button>
      </div>
    );
  }

  return (
    <div className={s.chooser}>
      {!hideHeader && (
        <div className={s.chooserHeader}>
          <span>{tx("Choose an MCPP project")}</span>
          <span>
            {tx("Members")} · {roots.length}
          </span>
        </div>
      )}
      <SearchField
        aria-label={tx("Search members")}
        placeholder={tx("Search members")}
        value={query}
        onChange={setQuery}
        onKeyDown={(e) => {
          if (e.key === "Enter" && filtered[0]) selectRoot(filtered[0].value);
        }}
      />
      <div className={s.chooserList} role="listbox" aria-label={tx("Choose an MCPP project")}>
        {!filtered.length && <div className={s.notice}>{tx("No matches")}</div>}
        {filtered.map((item) => (
          <button
            type="button"
            key={item.value}
            role="option"
            aria-selected={false}
            className={s.chooserItem}
            disabled={busy}
            title={item.value}
            onClick={() => selectRoot(item.value)}
          >
            <Icon name="folder" size={14} />
            <span className={s.chooserName}>{item.label}</span>
            {item.detail && <span className={s.chooserPath}>{item.detail}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

export function BuildStatus({
  root,
  workspace = false,
  unassigned = false,
  detail,
}: {
  root: string;
  workspace?: boolean;
  unassigned?: boolean;
  detail?: string;
}) {
  const record = useBuilds((state) => (workspace ? state.latest : state.members).get(root));
  if (!record || (unassigned && record.packages.some(Boolean))) return null;
  const status =
    record.status === "ok"
      ? tx("Built")
      : record.status === "running"
        ? tx("Building…")
        : record.status === "cancelled"
          ? tx("Cancelled")
          : tx("Build failed");
  const finished = record.finishedAt ? new Date(record.finishedAt) : null;
  const shortTime = finished?.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const summary = [workspace ? tx("Workspace") : null, status, record.profile, detail].filter(Boolean).join(" · ");
  const tooltip = [record.directory ?? root, finished?.toLocaleString()].filter(Boolean).join("\n");
  return (
    <div className={s.status} title={tooltip}>
      <span className={s.dot} data-status={record.status} aria-hidden="true" />
      <span className={s.text}>{summary}</span>
      {shortTime && <span className={s.time}>{shortTime}</span>}
    </div>
  );
}

export function parseByteSize(text: string): number {
  const match = /^\s*([0-9]+(?:\.[0-9]+)?)\s*([a-zA-Z]+)?/.exec(text);
  if (!match) return 0;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return 0;
  const unit = (match[2] ?? "b").toLowerCase();
  if (unit.startsWith("t")) return num * 1024 ** 4;
  if (unit.startsWith("g")) return num * 1024 ** 3;
  if (unit.startsWith("m")) return num * 1024 ** 2;
  if (unit.startsWith("k")) return num * 1024;
  return num;
}
