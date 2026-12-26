import { useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { useMcppProfiles } from "@/platform/mcppWorkspace";
import { basename, useProject } from "@/platform/project";
import { BarButton, Button, Popup } from "@/ui";
import { toolWindowService } from "@/workbench/contributions";
import { useBuilds } from "./builds";
import { useMcpp } from ".";
import { useRead } from "./useRead";
import s from "./EnvironmentStatus.module.css";

const TOOLS = ["mcpp", "mcpp-ide", "mcppls", "lldb-dap", "clang++", "g++"] as const;

function EnvironmentDetails({ root, onClose }: { root: string; onClose: () => void }) {
  const { data, notice } = useRead(
    root,
    async () => {
      const [env, entries] = await Promise.all([
        call(commands.mcppEnvironment(root)),
        Promise.all(TOOLS.map((name) => call(commands.toolsInfo(name)).catch(() => null))),
      ]);
      return { env, entries };
    },
    0,
    [root, "summary"],
  );

  return (
    <div className={s.panel} data-mcpp="environment">
      <div className={s.head}>
        <span className={s.title}>{tx("Build environment")}</span>
        {data?.env.host && (
          <span className={s.host} title={root}>
            {data.env.host}
          </span>
        )}
      </div>

      {notice}
      {data && (
        <>
          <div className={s.grid}>
            <span className={s.label}>{tx("Project default")}</span>
            <span className={`${s.value} ${s.mono}`}>{data.env.defaultProfile ?? "dev"}</span>

            {data.env.toolchain && (
              <>
                <span className={s.label}>
                  {data.env.inherited ? tx("Workspace toolchain") : tx("Member toolchain")}
                </span>
                <span className={`${s.value} ${s.mono}`}>{data.env.toolchain}</span>
              </>
            )}

            <span className={s.label}>{tx("Installed toolchains")}</span>
            <span className={`${s.value} ${s.mono} ${s.valueWrap}`}>
              {data.env.installed?.join(", ") || (data.env.installed ? tx("None") : tx("Unknown"))}
            </span>

            {data.env.compiler && (
              <>
                <span className={s.label}>{tx("Last build")}</span>
                <span className={`${s.value} ${s.mono}`}>
                  {[data.env.compiler, data.env.platform].filter(Boolean).join(" · ")}
                </span>
              </>
            )}
          </div>

          <div className={s.tools}>
            {data.entries.map((tool, i) => {
              const name = TOOLS[i]!;
              const missing = tool?.status === "missing";
              const tone = missing ? "warning" : tool?.path ? "ok" : "muted";
              const status = missing ? tx("Missing") : tool?.version || (tool?.path ? tx("Detected") : tx("Unknown"));
              return (
                <button
                  type="button"
                  className={s.row}
                  key={name}
                  title={tool?.customError || tool?.path || tx("Settings")}
                  onClick={() => {
                    onClose();
                    void executeAction("tools.languageServers", name);
                  }}
                >
                  <span className={s.dot} data-tone={tone} aria-hidden="true" />
                  <span className={s.rowName}>{name}</span>
                  <span className={s.rowVersion}>{status}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      <div className={s.footer}>
        <Button
          variant="ghost"
          size="small"
          onClick={() => {
            onClose();
            toolWindowService().show("mcpp-cache", true);
          }}
        >
          {tx("MCPP Cache")}
        </Button>
        <Button
          variant="ghost"
          size="small"
          onClick={() => {
            onClose();
            void executeAction("file.settings", "build.mcpp");
          }}
        >
          {tx("Settings…")}
        </Button>
      </div>
    </div>
  );
}

export function EnvironmentStatus() {
  const root = useMcpp((state) => state.root);
  const trusted = useProject((state) => state.project?.trusted);
  const profile = useMcppProfiles((state) => (root ? (state.values[root] ?? "project") : "project"));
  const build = useBuilds((state) => (root ? state.members.get(root) : undefined));
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);

  if (!trusted || !root) return null;

  const tone = build?.status === "failed" ? "danger" : build?.status === "cancelled" ? "warning" : "ok";
  const suffix = profile === "project" ? (build?.profile ?? basename(root)) : profile;

  return (
    <>
      <BarButton
        ref={anchor}
        className={s.button}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={tx("Build environment")}
        tooltip={tx("Build environment")}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={s.dot} data-tone={tone} aria-hidden="true" />
        <span>MCPP · {suffix}</span>
      </BarButton>
      <Popup
        open={open}
        anchor={anchor}
        placement="top-end"
        offset={6}
        onClose={() => setOpen(false)}
        aria-label={tx("Build environment")}
      >
        {open && <EnvironmentDetails root={root} onClose={() => setOpen(false)} />}
      </Popup>
    </>
  );
}
