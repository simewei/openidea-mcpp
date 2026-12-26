import { useMemo, useState } from "react";
import { tx } from "@/platform/i18n";
import { relativePath, useProject } from "@/platform/project";
import { EmptyState, Icon, SearchField } from "@/ui";
import { editorService, notifications } from "@/workbench/contributions";
import { useBuilds } from "./builds";
import { localFile, readCompileTimes } from "./compileTimes";
import { useMcpp } from ".";
import { MemberChooser, MemberPicker } from "./shared";
import { useRead } from "./useRead";
import s from "./CompileTimesView.module.css";

function CompileTimesContent({ root }: { root: string }) {
  const [query, setQuery] = useState("");
  const record = useBuilds((state) => state.members.get(root));
  const { data, notice } = useRead(record ?? root, (_, signal) => readCompileTimes(root, signal, record));

  const keyword = query.trim().toLowerCase();
  const rows = useMemo(() => {
    if (!data) return [];
    if (!keyword) return data;
    return data.filter(
      (item) => item.path.toLowerCase().includes(keyword) || (item.module?.toLowerCase().includes(keyword) ?? false),
    );
  }, [data, keyword]);

  const maxMs = useMemo(() => Math.max(...(data ?? []).map((item) => item.ms), 1), [data]);
  const totalMs = useMemo(() => rows.reduce((sum, item) => sum + item.ms, 0), [rows]);

  async function open(path: string) {
    const available = await localFile(path);
    if (useMcpp.getState().root !== root) return;
    if (!available) {
      notifications().notify({ level: "warning", title: tx`Cannot open build source ${path}.` });
      return;
    }
    await editorService().openFile(path, { focus: true });
  }

  return (
    <div className={s.view} data-mcpp="compile-times">
      <div className={s.toolbar}>
        <MemberPicker />
        <SearchField
          className={s.search}
          aria-label={tx("Filter")}
          placeholder={tx("Filter")}
          value={query}
          onChange={setQuery}
        />
        {data && data.length > 0 && (
          <span
            className={s.summary}
            title={tx("Times are from each file’s most recent compilation, which may be from an earlier build.")}
          >
            {rows.length} · {tx`${totalMs} ms`}
          </span>
        )}
      </div>
      {notice}
      {data && !data.length && (
        <EmptyState title={tx("Compile times")}>{tx("Compile times appear after a successful build.")}</EmptyState>
      )}
      {data && data.length > 0 && (
        <div className={s.list}>
          {!rows.length && <div className={s.note}>{tx("No matches")}</div>}
          {rows.map(({ path, module, ms }) => {
            const pct = Math.max(4, Math.round((ms / maxMs) * 100));
            return (
              <button type="button" className={s.row} title={path} key={path} onClick={() => void open(path)}>
                <span className={s.module}>
                  <Icon name={module ? "module" : "file"} size={14} className={s.icon} />
                  <span className={s.moduleText}>{module ?? tx("Source")}</span>
                </span>
                <span className={s.file}>{relativePath(root, path)}</span>
                <span className={s.track} aria-hidden="true">
                  <span className={s.bar} style={{ width: `${pct}%` }} />
                </span>
                <span className={s.ms}>{tx`${ms} ms`}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CompileTimesView() {
  const root = useMcpp((state) => state.root);
  const trusted = useProject((state) => state.project?.trusted);
  if (!trusted) {
    return (
      <div className={s.view}>
        <EmptyState title={tx("Compile times")}>{tx("Compile times appear after a successful build.")}</EmptyState>
      </div>
    );
  }
  if (!root) {
    return (
      <div className={s.view}>
        <MemberChooser />
      </div>
    );
  }
  return <CompileTimesContent key={root} root={root} />;
}
