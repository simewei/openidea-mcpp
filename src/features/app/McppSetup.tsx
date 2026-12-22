import { useEffect, useState } from "react";
import { writeClipboardText } from "@/platform/clipboard";
import { useTx } from "@/platform/i18n";
import { call, commands, type Requirement } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { hostOs, isRemoteWindow, useRemote } from "@/platform/remote";
import { Button } from "@/ui";
import styles from "./newProject.module.css";

function useMcppTool(name: string) {
  const [status, setStatus] = useState("Checking…");
  useEffect(() => {
    let live = true;
    call(commands.toolsInfo(name))
      .then((tool) => live && setStatus(tool.status === "missing" ? "Missing" : "Detected"))
      .catch(() => live && setStatus("Unknown"));
    return () => {
      live = false;
    };
  }, [name]);
  return status;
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
        icon="copy"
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
      {isRemoteWindow() && <strong>{tx("Run these commands on the remote host.")}</strong>}
      <div>
        {windows
          ? tx("Open PowerShell. Review each command before running it.")
          : tx("Open Terminal. Review each command before running it.")}
      </div>
      {!hasCli && (
        <>
          <strong>{cli?.found ? tx("1. Upgrade MCPP") : tx("1. Install MCPP")}</strong>
          {windows ? (
            <>
              <div>{tx("If xlings is missing, install it first, then reopen PowerShell.")}</div>
              <CommandLine command="irm https://d2learn.org/xlings-install.ps1.txt | iex" />
              <CommandLine command="xlings install mcpp -y" />
            </>
          ) : (
            <>
              <div>{tx("Run the official installer, then reopen Terminal to load PATH.")}</div>
              <CommandLine command="curl -fsSL https://github.com/mcpp-community/mcpp/releases/latest/download/install.sh | bash" />
            </>
          )}
          <CommandLine command="mcpp --version" />
        </>
      )}
      <strong>{hasCli ? tx("Install a C++ toolchain") : tx("2. Install a C++ toolchain")}</strong>
      <div>
        {hasCompiler
          ? tx("A native toolchain is installed. Skip installation unless you need another version.")
          : tx("Skip installation if the list already shows an installed toolchain for this host.")}
      </div>
      <CommandLine command="mcpp toolchain list" />
      {!hasCompiler && (
        <div>
          {tx("The first build can download the compiler automatically. To install it now, run the command below.")}
        </div>
      )}
      <CommandLine command={os === "macos" ? "mcpp toolchain install llvm 22" : "mcpp toolchain install gcc 16"} />
      <div>
        {tx(
          "After installation, click Check again. If your shell finds mcpp but the IDE does not, quit and reopen the IDE.",
        )}
      </div>
      <div>
        <Button
          variant="ghost"
          size="small"
          onClick={() => void openExternalUrl("https://github.com/mcpp-community/mcpp#install")}
        >
          {tx("Official installation guide")}
        </Button>
      </div>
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
  const status = !requirements
    ? "Checking…"
    : !cli
      ? "Unknown"
      : cli.satisfied
        ? "Detected"
        : cli.found
          ? "Upgrade required"
          : "Missing";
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
  const pending = !requirements || (!!cli?.satisfied && tools === undefined);
  const open = expanded ?? (!pending && !tools?.length);
  return (
    <section className={styles.setup}>
      <div className={styles.setupBar}>
        <strong>{tx("MCPP setup")}</strong>
        <Button size="small" variant="ghost" icon="refresh" disabled={pending} onClick={recheck}>
          {tx("Check again")}
        </Button>
      </div>
      <div aria-live="polite">
        <div>
          {tx("mcpp (required to create projects)")} · {cli?.found && `${cli.found} · `}
          {tx(status)}
          {cli?.min && <div>{tx`OpenIDEA requires MCPP ${cli.min} or later.`}</div>}
        </div>
        {cli?.satisfied && (
          <div>
            {remote ? tx("Remote C++ toolchains") : tx("C++ toolchains for this host")} ·{" "}
            {tools === undefined
              ? tx("Checking…")
              : tools === null
                ? tx("Unknown")
                : tools.length
                  ? tools.join(", ")
                  : tx("Missing")}
          </div>
        )}
        <div className={styles.fieldHint}>
          {tx("mcpp-ide (optional, project tools)")} · {tx(backend)}
        </div>
        <div className={styles.fieldHint}>
          {tx("mcppls (optional, C++ code completion)")} · {tx(language)}
        </div>
      </div>
      {[backend, language].some((state) => state === "Missing" || state === "Unknown") && (
        <div className={styles.fieldHint}>
          {tx(
            "Install any missing optional tools and check their paths in Settings › Languages & Frameworks › Language Servers › MCPP.",
          )}
        </div>
      )}
      {cli?.satisfied && tools === null && (
        <div>{tx("Could not read the toolchain list. Check it in the terminal.")}</div>
      )}
      <div>
        <Button
          size="small"
          variant="ghost"
          icon={open ? "chevron-down" : "chevron-right"}
          aria-expanded={open}
          onClick={() => setExpanded(!open)}
        >
          {tx("Set up MCPP and the compiler")}
        </Button>
        {open && <InstallSteps cli={cli} hasCompiler={!!tools?.length} />}
      </div>
      {cli?.satisfied && (
        <div className={styles.fieldHint}>
          {library
            ? tx("After creation, select MCPP · build and click Run. A module library has no standalone program.")
            : tx("After creation, select MCPP · run in the toolbar and click Run to start your first program.")}
        </div>
      )}
    </section>
  );
}
