import { create } from "zustand";
import type { McppMember, McppProfile } from "./ipc";
import { ipcPath } from "./paths";

/** The host reads manifests even for members whose run configurations are hidden. */
export const useMcppMembers = create<{ project: string; members: McppMember[] }>(() => ({
  project: "",
  members: [],
}));

// Build once per catalog. Look up the deepest owner in O(path depth) on editor and index requests.
let indexed: McppMember[] | undefined;
const folders = new Map<string, McppMember>();
export function mcppMemberFor(path: string, project: string) {
  const state = useMcppMembers.getState();
  if (state.project !== project) return;
  if (indexed !== state.members) {
    indexed = state.members;
    folders.clear();
    for (const member of indexed) {
      if (member.state === "duplicate" || member.state === "outside" || member.state === "invalid") continue;
      folders.set(member.root.replace(/\/$/, ""), member);
    }
  }
  let dir = ipcPath(path);
  while (true) {
    const found = folders.get(dir);
    if (found) return found;
    const end = dir.lastIndexOf("/");
    if (end < 0) return;
    dir = dir.slice(0, end);
  }
}

export function mcppScope(root: string, path: string) {
  const { project } = useMcppMembers.getState();
  const member = mcppMemberFor(root, project);
  const workspace = member?.workspaceRoot;
  const visible = new Set([root, ...(member?.dependencies ?? [])]);
  if (/^(test|tests)\//.test(path.slice(root.length + 1)))
    for (const dir of member?.devDependencies ?? []) visible.add(dir);
  return { workspace: workspace ?? root, visible };
}

export const useMcppProfiles = create<{ values: Partial<Record<string, McppProfile>>; pending: boolean }>(() => ({
  values: {},
  pending: false,
}));

// Reverse the declared path edges once per search, including consumers of re-exporting members.
export function mcppConsumers(root: string) {
  const { workspace } = mcppScope(root, root);
  const { members } = useMcppMembers.getState();
  const reverse = new Map<string, string[]>();
  for (const member of members) {
    if (member.workspaceRoot !== workspace || member.state !== "ready") continue;
    for (const dep of [...(member.dependencies ?? []), ...(member.devDependencies ?? [])]) {
      const list = reverse.get(dep) ?? [];
      list.push(member.root);
      reverse.set(dep, list);
    }
  }
  const roots = new Set([root]);
  for (const dir of roots) for (const child of reverse.get(dir) ?? []) roots.add(child);
  return { workspace, roots };
}
