import type { RunConfig } from "@/platform/ipc";
import { ipcPath, isSameOrInside } from "@/platform/paths";
import { joinPath } from "./links";

/** A nested project owns its files even when the enclosing workspace also has a launch target. */
export function mcppRootFor(path: string, configs: readonly RunConfig[], projectRoot: string): string | undefined {
  let owner: string | undefined;
  for (const c of configs) {
    const root = c.kind === "mcpp" && c.params?.mcppRoot;
    if (root && isSameOrInside(path, root) && (!owner || root.length > owner.length)) owner = ipcPath(root);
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

export function mcppConfig(configs: readonly RunConfig[], root: string, action: "run" | "test") {
  return configs.find(
    (c) => c.kind === "mcpp" && c.params?.mcppAction === action && ipcPath(c.params.mcppRoot ?? "") === root,
  );
}
