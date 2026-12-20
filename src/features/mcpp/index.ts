import { attachDocument, openEditorPaths } from "@/editor/api";
import { registerAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands, isCancelled, nextRequestId } from "@/platform/ipc";
import { ipcPath, isSameOrInside } from "@/platform/paths";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import {
  notifications,
  registerMenuGroup,
  registerMenuSlotItem,
  runConfigurationChecks,
} from "@/workbench/contributions";
import { pickItems } from "@/workbench/inputDialogs";
import { confirm } from "@/workbench/messages";
import { registerModuleGraph } from "./moduleGraph";
import { upsertTaskSoon } from "@/workbench/tasks";

const id = "mcpp.addLibrary";
const title = "Add MCPP Library…";
const manifestOf = (root: string) => root.replace(/\/$/, "") + "/mcpp.toml";

function projectRoots() {
  const { project } = useProject.getState();
  if (!project?.trusted) return [];
  const folders = project.workspace?.projects ?? [project.root];
  const roots = new Set<string>();
  const excluded = new Set<string>();
  for (const config of runConfigurationChecks()?.configurations() ?? []) {
    const params = config.params;
    if (params?.buildSystemRoot && params.buildSystemChoice !== "mcpp") excluded.add(ipcPath(params.buildSystemRoot));
    const root = config.kind === "mcpp" && params?.mcppRoot;
    if (root && folders.some((folder) => isSameOrInside(root, folder))) roots.add(ipcPath(root));
  }
  return [...roots].filter((root) => !excluded.has(root));
}

async function addLibrary(roots: string[], target: unknown, signal: AbortSignal) {
  if (typeof target === "string" && !roots.includes(target)) return;
  const root =
    typeof target === "string"
      ? target
      : roots.length === 1
        ? roots[0]
        : (
            await pickItems({
              title: tx("Choose an MCPP project"),
              items: roots.map((key) => ({ key, label: key })),
              multiple: false,
              signal,
            })
          )?.[0];
  if (!root || signal.aborted) return;

  const versions = new Map<string, string[]>();
  const dependency = (
    await pickItems({
      title: tx("Search MCPP libraries"),
      filterPlaceholder: tx("Library name or keyword"),
      items: [],
      multiple: false,
      signal,
      async fetch(query, search) {
        if (!query.trim() || search.aborted || signal.aborted) return [];
        const request = nextRequestId();
        const cancel = () => void commands.cancelRequest(request).catch(() => {});
        search.addEventListener("abort", cancel);
        try {
          const results = await call(commands.mcppLibrarySearch(root, query.trim(), request));
          if (search.aborted) return [];
          versions.clear();
          return results.map(({ identity, description, versions: available }) => {
            versions.set(identity, available);
            return { key: identity, label: identity, description };
          });
        } finally {
          search.removeEventListener("abort", cancel);
        }
      },
    })
  )?.[0];
  if (!dependency || signal.aborted) return;
  const choices = versions.get(dependency);
  if (!choices?.length) {
    notifications().notify({ level: "warning", title: tx`No versions available for ${dependency}.` });
    return;
  }

  const version = (
    await pickItems({
      title: tx`Choose a version of ${dependency}`,
      items: choices.map((key) => ({ key, label: key })),
      multiple: false,
      signal,
    })
  )?.[0];
  if (!version || signal.aborted) return;
  const manifest = manifestOf(root);
  if (
    !(await confirm({
      title: tx(title),
      message: tx`Add ${dependency} ${version} to ${manifest}?`,
      ok: tx("Add"),
      signal,
    }))
  )
    return;
  if (signal.aborted) return;
  if (openEditorPaths().includes(manifest)) {
    const doc = await attachDocument(manifest);
    try {
      if (doc.dirty()) {
        notifications().notify({ level: "warning", title: tx`Save ${manifest} before adding a library.` });
        return;
      }
    } finally {
      doc.release();
    }
  }
  if (signal.aborted || !projectRoots().includes(root)) return;
  const request = nextRequestId();
  const cancel = () => void commands.cancelRequest(request).catch(() => {});
  const task = {
    id: `mcpp.add:${request}`,
    title: tx("Adding MCPP library"),
    message: dependency,
    fraction: null,
    cancel,
  };
  signal.addEventListener("abort", cancel);
  upsertTaskSoon({ ...task, done: false });
  try {
    await call(commands.mcppLibraryAdd(root, dependency, version, request));
    if (!signal.aborted)
      notifications().notify({
        level: "info",
        title: tx`Added ${dependency} ${version} to ${manifest}. Build the project to use it.`,
        userInitiated: true,
      });
  } finally {
    signal.removeEventListener("abort", cancel);
    upsertTaskSoon({ ...task, done: true });
  }
}

export function activate() {
  let active: AbortController | undefined;
  let roots: string[] = [];
  let dispose: (() => void) | undefined;
  function sync() {
    const next = projectRoots();
    if (next.length === roots.length && next.every((root, i) => root === roots[i])) return;
    active?.abort();
    roots = next;
    if (!roots.length) {
      dispose?.();
      dispose = undefined;
      return;
    }
    if (dispose) return;
    const modules = registerModuleGraph(() => roots);
    const action = registerAction({
      id,
      title,
      category: "MCPP",
      icon: "plus",
      async run({ arg }) {
        if (active || !roots.length) return;
        active = new AbortController();
        try {
          await addLibrary(roots, arg, active.signal);
        } catch (e) {
          if (!active.signal.aborted && !isCancelled(e))
            notifications().notify({
              level: "error",
              title: tx("Could not add MCPP library"),
              body: e instanceof Error ? e.message : String(e),
            });
        } finally {
          active = undefined;
        }
      },
    });
    const menu = registerMenuSlotItem("pluginTools", { action: id, label: title });
    const context = registerMenuGroup({
      id,
      menus: ["projectView", "editor", "editorTab"],
      items: (_, ctx) => {
        const root = ctx.paths.length === 1 && roots.find((r) => ctx.paths[0] === r || ctx.paths[0] === manifestOf(r));
        return root ? [{ kind: "action", action: id, arg: root, label: title }] : [];
      },
    });
    dispose = () => {
      modules();
      context();
      menu();
      action();
    };
  }
  const offRun = runConfigurationChecks()?.subscribe(sync);
  const offProject = useProject.subscribe((s, prev) => {
    if (s.project !== prev.project) sync();
  });
  const offRemote = useRemote.subscribe((s, prev) => {
    if (s.session !== prev.session) active?.abort();
  });
  sync();
  return () => {
    active?.abort();
    offRun?.();
    offProject();
    offRemote();
    dispose?.();
  };
}
