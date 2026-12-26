import { useEffect, useId, useState } from "react";
import type { ToolInfo } from "@/bindings";
import { FormGroup, Row, Section } from "@/features/settings/components/Form";
import { executeAction } from "@/platform/actions";
import { choosePath } from "@/platform/choosePath";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, IconButton, Input } from "@/ui";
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
      <FormGroup>
        <Section title={tx("Toolchain")}>
          <Row label={tx("MCPP executable")} htmlFor={pathId}>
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
              <IconButton icon="refresh" size="small" title={tx("Refresh")} onClick={() => setTick((n) => n + 1)} />
            </div>
          </Row>
          <Row label={tx("Version")}>
            {!cli ? (
              <span className={s.muted}>{tx("Loading…")}</span>
            ) : cli.customError ? (
              <span className={s.statusError}>{cli.customError}</span>
            ) : cli.status === "missing" ? (
              <span className={s.statusWarn}>{tx("Missing")}</span>
            ) : (
              <span className={s.statusOk} title={cli.path ?? undefined}>
                {cli.version || tx("Detected")}
                {cli.path ? <span className={s.pathMuted}> · {cli.path}</span> : null}
              </span>
            )}
          </Row>
          <Row label={tx("Installed toolchains")}>
            <span className={s.mono}>
              {toolchains === undefined
                ? tx("Loading…")
                : toolchains?.length
                  ? toolchains.join(", ")
                  : toolchains
                    ? tx("None")
                    : tx("Unknown")}
            </span>
          </Row>
        </Section>

        <Section title={tx("Companion services")}>
          {COMPANIONS.map((name, i) => {
            const info = companions[i];
            const missing = info?.status === "missing";
            const status = !info
              ? tx("Unknown")
              : missing
                ? tx("Missing")
                : info.version || (info.path ? tx("Detected") : tx("Unknown"));
            return (
              <Row label={name} key={name}>
                <span className={missing ? s.statusWarn : s.mono} title={info?.path ?? undefined}>
                  {status}
                </span>
              </Row>
            );
          })}
          <div className={s.linkRow}>
            <button
              type="button"
              className={s.link}
              onClick={() => void executeAction("tools.languageServers", "mcpp")}
            >
              {tx("Configure Language Servers…")}
            </button>
          </div>
        </Section>
      </FormGroup>
    </div>
  );
}
