import { create } from "zustand";
import { call, commands, onIdeEvent, type McppBuildRecord } from "@/platform/ipc";
import { useMcppMembers } from "@/platform/mcppWorkspace";
import { useProject } from "@/platform/project";
import { ipcPath } from "@/platform/paths";

type RecordAt = McppBuildRecord & { origin: string };
type Views = "modules" | "packages" | "summary" | "dependencies";
export const useBuilds = create<{
  members: Map<string, RecordAt>;
  latest: Map<string, RecordAt>;
  changes: Map<string, Partial<Record<Views, number>>>;
}>(() => ({ members: new Map(), latest: new Map(), changes: new Map() }));

export function invalidate(roots: Iterable<string>, views: Views[]) {
  const changes = new Map(useBuilds.getState().changes);
  for (const root of roots) {
    const row = { ...changes.get(root) };
    for (const view of views) row[view] = (row[view] ?? 0) + 1;
    changes.set(root, row);
  }
  useBuilds.setState({ changes });
}

// The project host reads the pointer. A directory notification alone carries no job or member identity.
export function watchBuilds(
  selected: () => string,
  completed: (roots: string[], success: boolean) => void,
  manifest: (root: string) => void,
) {
  let disposed = false;
  const pending = new Set<string>();
  const again = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const known = new Map<string, string>();
  const workspaces = new Set<string>();
  const observed = new Set<string>();

  function catalog() {
    known.clear();
    workspaces.clear();
    for (const m of useMcppMembers.getState().members) {
      if (m.state !== "ready" && m.state !== "virtualRoot") continue;
      known.set(m.root, m.workspaceRoot ?? m.root);
      if (m.workspaceRoot) workspaces.add(m.workspaceRoot);
    }
    for (const dir of observed) if (!known.has(dir)) observed.delete(dir);
    const { members, latest } = useBuilds.getState();
    useBuilds.setState({
      members: new Map([...members].filter(([dir, r]) => known.has(dir) && known.has(r.origin))),
      latest: new Map([...latest].filter(([dir]) => known.has(dir))),
    });
    check();
  }

  async function read(origin: string) {
    if (disposed || !known.has(origin) || !useProject.getState().project?.trusted) return;
    if (pending.has(origin)) {
      again.add(origin);
      return;
    }
    pending.add(origin);
    try {
      const previous = useBuilds.getState().latest.get(origin);
      const record = await call(commands.mcppBuildResult(origin, previous?.revision ?? ""));
      if (disposed || !known.has(origin) || !useProject.getState().project?.trusted) return;
      const initial = !observed.has(origin);
      observed.add(origin);
      if (!record || record.revision === previous?.revision) return;
      const next = { ...record, origin };
      const members = new Map(useBuilds.getState().members);
      const latest = new Map(useBuilds.getState().latest);
      const affected = new Set<string>();
      if (previous?.status === "running") {
        for (const [dir, item] of members) {
          if (item === previous && !record.packages.includes(dir)) {
            members.delete(dir);
            affected.add(dir);
          }
        }
      }
      if (record.status) {
        latest.set(origin, next);
        for (const root of record.packages) {
          if (!root || !known.has(root) || (root !== origin && known.get(root) !== origin)) continue;
          const old = members.get(root);
          if (old && old.origin !== origin && (old.finishedAt ?? Infinity) > (record.finishedAt ?? Infinity)) continue;
          members.set(root, next);
          affected.add(root);
        }
      } else {
        latest.delete(origin);
        for (const [root, item] of members) {
          if (item.origin !== origin) continue;
          members.delete(root);
          affected.add(root);
        }
      }
      useBuilds.setState({ latest, members });
      if (
        record.status === "running" ||
        !affected.size ||
        (initial && (workspaces.has(origin) || origin === selected()))
      )
        return;
      invalidate(affected, ["summary", "modules", "packages", "dependencies"]);
      completed([...affected], record.status === "ok");
    } catch {
      // A clean, a project switch or a reconnect can race this read. Retry on the next check.
    } finally {
      pending.delete(origin);
      if (again.delete(origin)) schedule(origin);
    }
  }

  function schedule(root: string) {
    if (disposed || !known.has(root) || timers.has(root)) return;
    timers.set(
      root,
      setTimeout(() => {
        timers.delete(root);
        void read(root);
      }, 100),
    );
  }
  function check(root = selected()) {
    for (const ws of workspaces) schedule(ws);
    schedule(root);
  }
  function files(paths: string[]) {
    for (const path of paths) {
      const i = path.lastIndexOf("/target");
      if (i >= 0 && (path.length === i + 7 || path[i + 7] === "/")) schedule(path.slice(0, i));
    }
  }
  const focus = () => check();
  const off = [
    useMcppMembers.subscribe(catalog),
    onIdeEvent("mcppChanged", (e) => {
      const root = ipcPath(e.root);
      if (!known.has(root)) return;
      if (e.kind === "manifest") manifest(root);
      else if (e.kind === "result") schedule(root);
    }),
    onIdeEvent("excludedDirsChanged", (e) => files(e.dirs)),
    onIdeEvent("fsChanged", (e) => files([...e.created, ...e.modified, ...e.removed])),
  ];
  // Per-directory watchers skip target entirely. Only probe shared roots and the selected member.
  const poll = setInterval(() => {
    if (!document.hidden) check();
  }, 3000);
  window.addEventListener("focus", focus);
  catalog();
  return {
    check,
    dispose() {
      disposed = true;
      clearInterval(poll);
      for (const timer of timers.values()) clearTimeout(timer);
      window.removeEventListener("focus", focus);
      off.forEach((fn) => fn());
      useBuilds.setState(useBuilds.getInitialState());
    },
  };
}
