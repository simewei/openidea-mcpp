import { create } from "zustand";
import type { McppMember } from "./ipc";
import { isSameOrInside } from "./paths";

/** The host reads manifests even for members whose run configurations are hidden. */
export const useMcppMembers = create<{ project: string; members: McppMember[] }>(() => ({
  project: "",
  members: [],
}));

export function mcppMemberFor(path: string, project: string) {
  const state = useMcppMembers.getState();
  if (state.project !== project) return;
  let owner: McppMember | undefined;
  for (const member of state.members) {
    if (member.state === "duplicate" || member.state === "outside" || member.state === "invalid") continue;
    if ((!owner || member.root.length > owner.root.length) && isSameOrInside(path, member.root)) owner = member;
  }
  return owner;
}
