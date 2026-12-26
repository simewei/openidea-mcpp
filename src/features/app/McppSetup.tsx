import { useEffect, useState } from "react";
import { writeClipboardText } from "@/platform/clipboard";
import { useTx } from "@/platform/i18n";
import { call, commands, type Requirement } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { hostOs, isRemoteWindow, useRemote } from "@/platform/remote";
import { Button, Icon } from "@/ui";
import styles from "./newProject.module.css";

type ToolState = "Checking…" | "Detected" | "Missing" | "Unknown";
type Tone = "ok" | "warning" | "danger" | "muted";

interface ToolProbe {
  status: ToolState;
  version: string | null;
  path: string | null;
}

function useMcppTool(name: string): ToolProbe {
  const [probe, setProbe] = useState<ToolProbe>({ status: "Checking…", version: null, path: null });
  useEffect(() => {
    let live = true;
    call(commands.toolsInfo(name))
      .then((tool) => {
        if (!live) return;
        setProbe({
          status: tool.status === "missing" ? "Missing" : "Detected",
          version: tool.version ?? null,
          path: tool.path ?? null,
        });
      })
      .catch(() => live && setProbe({ status: "Unknown", version: null, path: null }));
    return () => {
      live = false;
    };
  }, [name]);
  return probe;
}

function toolTone(status: ToolState): Tone {
  if (status === "Detected") return "ok";
  if (status === "Missing") return "warning";
  return "muted";
}

function StatusRow({
  id,
  name,
  monoName = true,
  role,
  value,
  tone,
  title,
  wrapValue = false,
}: {
  id: string;
  name: string;
  monoName?: boolean;
  role?: string;
  value: string;
  tone: Tone;
  title?: string;
  wrapValue?: boolean;
}) {
  return (
    <div
      className={wrapValue ? `${styles.setupRow} ${styles.setupRowWrap}` : styles.setupRow}
      data-mcpp-check={id}
      title={title}
    >
      <span className={styles.setupDot} data-tone={tone} aria-hidden="true" />
      <span className={monoName ? styles.setupName : styles.setupLabel}>{name}</span>
      {role && <span className={styles.setupRole}>{role}</span>}
      <span
        className={wrapValue ? `${styles.setupValue} ${styles.setupValueWrap}` : styles.setupValue}
        data-tone={tone}
      >
        {value}
      </span>
    </div>
  );
}

function CommandLine({ command }: { command: string }) {
  const tx = useTx();
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);
  return (
    <div className={styles.setupCommand}>
      <code>{command}</code>
      <Button
        size="small"
        variant="ghost"
        icon={feedback === "Copied" ? "check" : "copy"}
        aria-label={tx`Copy ${command}`}
        onClick={() =>
          void writeClipboardText(command).then(
            () => setFeedback("Copied"),
            () => setFeedback("Select and copy manually"),
          )
        }
      >
        {feedback ? tx(feedback) : tx("Copy")}
      </Button>
    </div>
  );
}

function InstallSteps({ cli, hasCompiler }: { cli?: Requirement; hasCompiler: boolean }) {
  const hasCli = !!cli?.satisfied;
  const tx = useTx();
  const os = hostOs();
  const windows = os === "windows";
  return (
    <div className={styles.setupSteps}>
      {isRemoteWindow() && <div className={styles.setupStepTitle}>{tx("Run these commands on the remote host.")}</div>}
      <div className={styles.setupStepText}>
        {windows
          ? tx("Open PowerShell. Review each command before running it.")
          : tx("Open Terminal. Review each command before running it.")}
      </div>
      {!hasCli && (
        <>
          <div className={styles.setupStepTitle}>{cli?.found ? tx("1. Upgrade MCPP") : tx("1. Install MCPP")}</div>
          {windows ? (
            <>
              <div className={styles.setupStepText}>
                {tx("If xlings is missing, install it first, then reopen PowerShell.")}
              </div>
              <CommandLine command="irm https://d2learn.org/xlings-install.ps1.txt | iex" />
              <CommandLine command="xlings install mcpp -y" />
            </>
          ) : (
            <>
              <div className={styles.setupStepText}>
                {tx("Run the official installer, then reopen Terminal to load PATH.")}
              </div>
              <CommandLine command="curl -fsSL https://github.com/mcpp-community/mcpp/releases/latest/download/install.sh | bash" />
            </>
          )}
          <CommandLine command="mcpp --version" />
        </>
      )}
      <div className={styles.setupStepTitle}>
        {hasCli ? tx("Install a C++ toolchain") : tx("2. Install a C++ toolchain")}
      </div>
      <div className={styles.setupStepText}>
        {hasCompiler
          ? tx("A native toolchain is installed. Skip installation unless you need another version.")
          : tx("Skip installation if the list already shows an installed toolchain for this host.")}
      </div>
      <CommandLine command="mcpp toolchain list" />
      {!hasCompiler && (
        <div className={styles.setupStepText}>
          {tx("The first build can download the compiler automatically. To install it now, run the command below.")}
        </div>
      )}
      <CommandLine command={os === "macos" ? "mcpp toolchain install llvm 22" : "mcpp toolchain install gcc 16"} />
      <div className={styles.setupStepText}>
        {tx(
          "After installation, click Check again. If your shell finds mcpp but the IDE does not, quit and reopen the IDE.",
        )}
      </div>
      <button
        type="button"
        className={styles.setupLink}
        onClick={() => void openExternalUrl("https://github.com/mcpp-community/mcpp#install")}
      >
        <span>{tx("Official installation guide")}</span>
        <Icon name="external-link" size={12} />
      </button>
    </div>
  );
}

export function McppGuide({
  library,
  requirements,
  recheck,
}: {
  library: boolean;
  requirements?: Requirement[];
  recheck: () => void;
}) {
  const tx = useTx();
  const backend = useMcppTool("mcpp-ide");
  const language = useMcppTool("mcppls");
  const cli = requirements?.find((r) => r.program === "mcpp");
  const cliTone: Tone = !requirements || !cli ? "muted" : cli.satisfied ? "ok" : cli.found ? "warning" : "danger";
  const cliValue = !requirements
    ? tx("Checking…")
    : !cli
      ? tx("Unknown")
      : cli.satisfied
        ? cli.found || tx("Detected")
        : cli.found
          ? `${cli.found} · ${tx("Upgrade required")}`
          : tx("Missing");

  const remote = useRemote((s) => s.session);
  const supported = !remote || remote.commands.includes("scaffold_mcpp_toolchains");
  const [inventory, setTools] = useState<string[] | null>();
  const tools = supported ? inventory : null;
  const [expanded, setExpanded] = useState<boolean>();
  useEffect(() => {
    if (!cli?.satisfied || !supported) return;
    let live = true;
    call(commands.scaffoldMcppToolchains())
      .then((list) => live && setTools(list))
      .catch(() => live && setTools(null));
    return () => {
      live = false;
    };
  }, [cli?.satisfied, supported]);

  const toolsTone: Tone = tools === undefined || tools === null ? "muted" : tools.length ? "ok" : "warning";
  const toolsValue =
    tools === undefined
      ? tx("Checking…")
      : tools === null
        ? tx("Unknown")
        : tools.length
          ? tools.join(", ")
          : tx("Missing");

  const pending = !requirements || (!!cli?.satisfied && tools === undefined);
  const open = expanded ?? (!pending && !tools?.length);

  return (
    <section className={styles.setup}>
      <div className={styles.setupHead}>
        <span className={styles.setupTitle}>{tx("MCPP setup")}</span>
        <span className={styles.setupRule} aria-hidden="true" />
        <Button size="small" variant="ghost" icon="refresh" disabled={pending} onClick={recheck}>
          {tx("Check again")}
        </Button>
      </div>

      <div className={styles.setupList} aria-live="polite">
        <StatusRow id="mcpp" name="mcpp" role={tx("Required")} value={cliValue} tone={cliTone} />
        {cli && !cli.satisfied && cli.min && (
          <div className={styles.setupAlert} data-tone={cliTone}>
            {tx`OpenIDEA requires MCPP ${cli.min} or later.`}
          </div>
        )}
        {cli?.satisfied && (
          <>
            <StatusRow
              id="toolchains"
              name={remote ? tx("Remote C++ toolchains") : tx("C++ toolchains for this host")}
              monoName={false}
              value={toolsValue}
              tone={toolsTone}
              title={tools?.length ? tools.join(", ") : undefined}
              wrapValue
            />
            {tools === null && (
              <div className={styles.setupNote}>
                {tx("Could not read the toolchain list. Check it in the terminal.")}
              </div>
            )}
          </>
        )}
        <StatusRow
          id="mcpp-ide"
          name="mcpp-ide"
          role={`${tx("Project tools")} · ${tx("Optional")}`}
          value={backend.status === "Detected" ? backend.version || tx("Detected") : tx(backend.status)}
          tone={toolTone(backend.status)}
          title={backend.path ?? undefined}
        />
        <StatusRow
          id="mcppls"
          name="mcppls"
          role={`${tx("C++ code completion")} · ${tx("Optional")}`}
          value={language.status === "Detected" ? language.version || tx("Detected") : tx(language.status)}
          tone={toolTone(language.status)}
          title={language.path ?? undefined}
        />
      </div>

      {[backend.status, language.status].some((state) => state === "Missing" || state === "Unknown") && (
        <div className={styles.setupNote}>
          {tx(
            "Install any missing optional tools and check their paths in Settings › Languages & Frameworks › Language Servers › MCPP.",
          )}
        </div>
      )}

      <div className={styles.setupGuide}>
        <button type="button" className={styles.setupToggle} aria-expanded={open} onClick={() => setExpanded(!open)}>
          <Icon name="chevron-right" size={12} className={styles.setupChevron} data-open={open || undefined} />
          <span>{tx("Set up MCPP and the compiler")}</span>
        </button>
        {open && <InstallSteps cli={cli} hasCompiler={!!tools?.length} />}
      </div>

      {cli?.satisfied && (
        <div className={styles.setupTip}>
          {library
            ? tx("After creation, select MCPP · build and click Run. A module library has no standalone program.")
            : tx("After creation, select MCPP · run in the toolbar and click Run to start your first program.")}
        </div>
      )}
    </section>
  );
}
