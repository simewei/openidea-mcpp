import { useEffect, useId, useState } from "react";
import type { ToolInfo } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { choosePath } from "@/platform/choosePath";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, Input } from "@/ui";
import { useSettingsForm } from "@/workbench/contributions";
import s from "./McppSettingsPage.module.css";

const COMPANIONS = ["mcpp-ide", "mcppls", "lldb-dap"] as const;

export function McppSettingsPage() {
  const form = useSettingsForm();
  const pathId = useId();
  const project = useProject((state) => state.project);
  const tools = form.useValue("tools") as Record<string, { path?: string }> | undefined;
  const configured = tools?.mcpp?.path ?? "";

  const [cli, setCli] = useState<ToolInfo | null>(null);
  const [companions, setCompanions] = useState<Array<ToolInfo | null>>([]);
  const [toolchains, setToolchains] = useState<string[] | null | undefined>(undefined);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    void Promise.all([
      call(commands.toolsInfo("mcpp")).catch(() => null),
      Promise.all(COMPANIONS.map((name) => call(commands.toolsInfo(name)).catch(() => null))),
      call(commands.scaffoldMcppToolchains()).catch(() => null),
    ]).then(([mcppInfo, list, tc]) => {
      if (!live) return;
      setCli(mcppInfo);
      setCompanions(list);
      setToolchains(tc);
    });
    return () => {
      live = false;
    };
  }, [tick, project?.root]);

  const setPath = (value: string) => {
    const trimmed = value.trim();
    form.set("tools.mcpp.path", trimmed || null);
  };

  async function browse() {
    const picked = await choosePath({ directory: false, title: tx("MCPP executable") });
    if (picked) setPath(picked);
  }

  return (
    <div className={s.page}>
      <section className={s.section}>
        <div className={s.heading}>MCPP</div>
        <div className={s.hint}>
          {tx("Configure the MCPP CLI executable, view installed toolchains, and inspect companion services.")}
        </div>
        <div className={s.row}>
          <label className={s.label} htmlFor={pathId}>
            {tx("MCPP executable")}
          </label>
          <div className={s.control}>
            <Input
              id={pathId}
              mono
              className={s.grow}
              value={configured}
              placeholder={tx("Auto-detect")}
              onChange={(e) => setPath(e.target.value)}
            />
            <Button size="small" onClick={() => void browse()}>
              {tx("Browse…")}
            </Button>
            <Button size="small" onClick={() => setTick((n) => n + 1)}>
              {tx("Refresh")}
            </Button>
          </div>
        </div>
        <div className={s.row}>
          <span className={s.label}>{tx("Version")}</span>
          <div>
            {!cli ? (
              <span className={s.hint}>{tx("Loading…")}</span>
            ) : cli.customError ? (
              <span className={s.statusError}>{cli.customError}</span>
            ) : cli.status === "missing" ? (
              <span className={s.statusWarn}>{tx("Missing")}</span>
            ) : (
              <span className={s.statusOk}>
                {cli.version || tx("Detected")}
                {cli.path ? ` (${cli.path})` : ""}
              </span>
            )}
          </div>
        </div>
        <div className={s.row}>
          <span className={s.label}>{tx("Installed toolchains")}</span>
          <span className={s.mono}>
            {toolchains === undefined
              ? tx("Loading…")
              : toolchains?.length
                ? toolchains.join(", ")
                : toolchains
                  ? tx("None")
                  : tx("Unknown")}
          </span>
        </div>
      </section>

      <section className={s.section}>
        <div className={s.heading}>{tx("Companion services")}</div>
        <div className={s.toolsList}>
          {COMPANIONS.map((name, i) => {
            const info = companions[i];
            const status = !info
              ? tx("Unknown")
              : info.status === "missing"
                ? tx("Missing")
                : info.version || (info.path ? tx("Detected") : tx("Unknown"));
            return (
              <div className={s.toolLine} key={name}>
                <span className={s.mono}>{name}</span>
                <span className={s.mono}>{status}</span>
              </div>
            );
          })}
        </div>
        <div className={s.actions}>
          <Button size="small" onClick={() => void executeAction("tools.languageServers", "mcpp")}>
            {tx("Configure Language Servers…")}
          </Button>
        </div>
      </section>
    </div>
  );
}
