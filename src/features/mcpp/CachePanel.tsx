import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { basename, useProject } from "@/platform/project";
import { Button, EmptyState, Icon, IconButton } from "@/ui";
import { change, refresh, useMcpp } from ".";
import { MemberChooser, MemberPicker, parseByteSize } from "./shared";
import { useRead } from "./useRead";
import s from "./CachePanel.module.css";

type Inventory = {
  root?: string;
  totalText: string;
  totalEntries: number;
  byKind?: { kind: string; bytesText: string; entries: number }[];
  topLabels?: { label: string; bytesText: string; entries: number }[];
};

export function CacheHeaderActions() {
  const trusted = useProject((state) => state.project?.trusted);
  if (!trusted) return null;
  return <IconButton icon="refresh" size="small" title={tx("Refresh")} onClick={refresh} />;
}

function CacheContent({ root }: { root: string }) {
  const busy = useMcpp((state) => state.busy);
  const { data, notice } = useRead(
    "cache",
    async (id) => JSON.parse(await call(commands.mcppView(root, "cache", id))) as Inventory,
  );
  const entries = data?.totalEntries ?? 0;
  const kindSizes = (data?.byKind ?? []).map((item) => parseByteSize(item.bytesText));
  const totalBytes = Math.max(
    parseByteSize(data?.totalText ?? ""),
    kindSizes.reduce((acc, value) => acc + value, 0),
    1,
  );

  return (
    <div className={s.panel} data-mcpp="cache">
      <div className={s.syncCard}>
        <div className={s.syncInfo}>
          <Icon name="folder" size={14} />
          <span className={s.syncTitle}>{tx("Project dependencies")}</span>
          <MemberPicker />
          <span className={s.meta}>{basename(root)}</span>
        </div>
        <div className={s.controls}>
          <Button
            variant="primary"
            size="small"
            disabled={busy}
            onClick={() => void change(root, { kind: "fetch", from: null })}
          >
            {tx("Fetch missing dependencies")}
          </Button>
          <Button size="small" disabled={busy} onClick={() => void change(root, { kind: "offline" })}>
            {tx("Import offline dependencies…")}
          </Button>
        </div>
      </div>

      {notice}
      {data && (
        <div className={s.grid}>
          <div className={s.column}>
            <div className={s.heading}>
              <span>{tx("Global build cache")}</span>
              <span>{tx`${entries} entries`}</span>
            </div>
            <div className={s.summary}>
              <Icon name="archive" size={16} />
              <strong>{data.totalText}</strong>
            </div>
            {data.root && (
              <div className={s.path} title={data.root}>
                {data.root}
              </div>
            )}
            {data.byKind?.map((item, idx) => {
              const pct = Math.max(4, Math.min(100, Math.round(((kindSizes[idx] ?? 0) / totalBytes) * 100)));
              return (
                <div className={s.kindRow} key={item.kind}>
                  <div className={s.kindHead}>
                    <span>{item.kind}</span>
                    <span className={s.size}>{item.bytesText}</span>
                  </div>
                  <div className={s.track} aria-hidden="true">
                    <div className={s.bar} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          {!!data.topLabels?.length && (
            <div className={s.column}>
              <div className={s.heading}>
                <span>{tx("Largest entries")}</span>
              </div>
              {data.topLabels.map((item) => (
                <div key={item.label} className={s.topRow} title={item.label}>
                  <span className={s.topLabel}>{item.label}</span>
                  <span className={s.size}>{item.bytesText}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function CachePanel() {
  const root = useMcpp((state) => state.root);
  const trusted = useProject((state) => state.project?.trusted);
  if (!trusted) {
    return (
      <EmptyState title={tx("MCPP Cache")}>{tx("Trust this project to inspect the MCPP build cache.")}</EmptyState>
    );
  }
  if (!root) {
    return (
      <div className={s.panel}>
        <MemberChooser />
      </div>
    );
  }
  return <CacheContent key={root} root={root} />;
}
