import { confirm } from "@/workbench/messages";
import { tx } from "@/platform/i18n";
import { mcppMemberFor } from "@/platform/mcppWorkspace";
import type { RunConfig } from "@/platform/ipc";
import { ipcPath, isSameOrInside } from "@/platform/paths";
import type { RunTarget } from "./targets";
import { joinPath } from "./links";

/** A nested project owns its files even when the enclosing workspace also has a launch target. */
export function mcppRootFor(path: string, configs: readonly RunConfig[], projectRoot: string): string | undefined {
  const member = mcppMemberFor(path, projectRoot);
  if (member && member.state !== "ready" && member.state !== "choose") return;
  let owner = member?.root;
  if (!member) {
    for (const c of configs) {
      const root = c.kind === "mcpp" && c.params?.mcppRoot;
      if (root && isSameOrInside(path, root) && (!owner || root.length > owner.length)) owner = ipcPath(root);
    }
  }
  if (!owner) return;
  for (const c of configs) {
    if (c.params?.buildSystemChoice === "cmake" && ipcPath(c.params.buildSystemRoot ?? "") === owner) return;
    if (!c.detected || c.kind !== "cmake" || !["-S", "--preset"].includes(c.args[0] ?? "")) continue;
    const root = joinPath(projectRoot, c.module || c.cwd || ".");
    if (root.length > owner.length && isSameOrInside(path, root)) return;
  }
  return owner;
}

export function mcppAllTests(configs: readonly RunConfig[], root: string) {
  return configs.find(
    (c) =>
      c.kind === "mcpp" &&
      c.params?.mcppAction === "test" &&
      !c.params.mcppTest &&
      ipcPath(c.params.mcppRoot ?? "") === root,
  );
}

export function mcppTestProgram(config: RunConfig) {
  if (
    config.kind === "mcpp" &&
    config.args.length === 2 &&
    config.args[0] === "test" &&
    config.args[1] === config.params?.mcppTest
  )
    return config.params?.mcppTest;
}

function includesFile(files: string | undefined, path: string): boolean {
  if (!files) return false;
  try {
    const paths: unknown = JSON.parse(files);
    return Array.isArray(paths) && paths.some((p) => typeof p === "string" && ipcPath(p) === path);
  } catch {
    return false;
  }
}

/** Undefined outside MCPP, empty for a member source with no runnable target. */
export function mcppFileConfigs(
  path: string,
  configs: readonly RunConfig[],
  projectRoot: string,
): RunConfig[] | undefined {
  const root = mcppRootFor(path, configs, projectRoot);
  if (!root) return;
  path = ipcPath(path);
  const member = configs.filter((c) => c.kind === "mcpp" && ipcPath(c.params?.mcppRoot ?? "") === root);
  const matches = member.filter(({ params }) => {
    if (params?.mcppCase) return false;
    if (params?.mcppAction === "run") return !!params.mcppMain && ipcPath(params.mcppMain) === path;
    return params?.mcppAction === "test" && params.mcppTest && includesFile(params.mcppFiles, path);
  });
  if (matches.length) return matches;

  // Older saved configurations may only identify the member.
  const rel = path.slice(root.length + 1);
  if (/^src\/main\.(c|cpp|cc|cxx|c\+\+)$/i.test(rel)) {
    const runs = member.filter((c) => c.params?.mcppAction === "run");
    const params = runs[0]?.params;
    if (runs.length === 1 && !params?.mcppBin && params?.mcppMain === undefined) return runs;
  }
  return [];
}

export function selectableCase(id: string) {
  return !!id.trim() && !/^[!?]|[\n\r\0]/.test(id);
}

export function mcppCaseTargets(content: string, program?: string): RunTarget[] {
  const targets: RunTarget[] = [];
  const source = content.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"/g, (token) =>
    token.startsWith("/") ? token.replace(/[^\n]/g, " ") : token,
  );
  const declaration =
    /^\s*(?:(?:static|inline|const)\s+)*(?:(?:mcpplibs::)?mtest::)?UTest\s+\w+\s*[{(]\s*"([^"\\\n]+)"\s*,/;
  source.split("\n").forEach((text, line) => {
    const name = declaration.exec(text)?.[1];
    if (name && selectableCase(name))
      targets.push({ line, kind: "test", name, path: program ? [program, name] : [name] });
  });
  return targets;
}

export function mcppSelection(config: RunConfig, program: string, id?: string): RunConfig {
  const params: Record<string, string> = { ...config.params, mcppTest: program };
  delete params.mcppCase;
  return {
    ...config,
    id: `context:mcpp:${JSON.stringify([params.mcppRoot, program, id])}`,
    name: [program, id].filter(Boolean).join(" · "),
    args: ["test", program],
    params: id ? { ...params, mcppCase: id } : params,
    debugAdapter: id ? "lldb-dap" : null,
    detected: true,
    isTest: true,
  };
}

export function confirmMcppClean(config: RunConfig) {
  const workspace = config.params?.mcppWorkspace;
  if (
    !workspace ||
    config.kind !== "mcpp" ||
    config.command !== "mcpp" ||
    config.args[0] !== "clean" ||
    config.args.includes("--report")
  )
    return;
  const member = config.params?.mcppRoot;
  if (!member) return;
  const shared = member === workspace || config.args.includes("--stale");
  const target = (shared ? workspace : member) + "/target";
  return confirm({
    title: tx("Clean MCPP Project"),
    message: shared
      ? tx`This cleanup affects the shared workspace directory ${target}. Continue?`
      : tx`Clean ${target}? Shared workspace build results will be kept.`,
    ok: tx("Clean"),
    focusCancel: true,
  });
}
