import {
  activeEditor,
  attachDocument,
  onEditorEvent,
  openEditorPaths,
  registerEditorContribution,
  registerRenameProvider,
  registerUsageProvider,
} from "@/editor/api";
import { diagnosticsFor } from "@/editor/lsp/diagnostics";
import { choosePath } from "@/platform/choosePath";
import { executeAction, registerAction } from "@/platform/actions";
import { tx, txTemplate } from "@/platform/i18n";
import { useMcppMembers, mcppMemberFor, useMcppProfiles } from "@/platform/mcppWorkspace";
import {
  call,
  commands,
  isCancelled,
  isTauri,
  onIdeEvent,
  nextRequestId,
  type McppDependencyAction,
  type RequestId,
} from "@/platform/ipc";
import { ipcPath, isSameOrInside } from "@/platform/paths";
import { basename, useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import {
  editorService,
  notifications,
  onBuildCompleted,
  registerBuildViewTab,
  registerEditorKind,
  registerStatusItem,
  registerToolWindow,
  toolWindowService,
  registerMenuGroup,
  registerMenuSlotItem,
  runConfigurationChecks,
} from "@/workbench/contributions";
import { lazyComponent } from "@/ui";
import { create } from "zustand";
import { confirm } from "@/workbench/messages";
import { invalidate, useBuilds, watchBuilds } from "./builds";
import { installModuleDownloads } from "./downloads";
import { EnvironmentStatus } from "./EnvironmentStatus";
import { moduleImports } from "./moduleImports";
import { symbolRename, symbolUsages } from "./symbols";
import { moduleRename } from "./moduleRename";
import { moduleLocations, type GraphKind } from "./moduleGraph";
import { upsertTaskSoon } from "@/workbench/tasks";

const id = "mcpp.addLibrary";
const title = "Add MCPP Library…";
const manageTitle = "Manage MCPP Dependencies…";
const cleanTitle = "Clean MCPP Project";
export const manifestOf = (root: string) => root.replace(/\/$/, "") + "/mcpp.toml";

function projectRoots() {
  const { project } = useProject.getState();
  if (!project) return [];
  const catalog = useMcppMembers.getState();
  if (catalog.project === project.root) return catalog.members.filter((m) => m.state === "ready").map((m) => m.root);
  if (!project.trusted || isTauri()) return [];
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

function cleanConfig(root: unknown) {
  if (typeof root !== "string" || !useMcpp.getState().roots.includes(root)) return;
  return runConfigurationChecks()
    ?.configurations()
    .find((c) => c.detected && c.kind === "mcpp" && c.params?.mcppAction === "clean" && c.cwd === root);
}

async function savedManifest(manifest: string, signal: AbortSignal) {
  if (signal.aborted) return false;
  if (!openEditorPaths().includes(manifest)) return true;
  const doc = await attachDocument(manifest);
  try {
    if (!doc.dirty()) return !signal.aborted;
    if (!signal.aborted)
      notifications().notify({ level: "warning", title: tx`Save ${manifest} before changing dependencies.` });
    return false;
  } finally {
    doc.release();
  }
}

export const useMcpp = create<{
  roots: string[];
  root: string;
  revision: number;
  busy: boolean;
  followEditor: boolean;
  packagesFocusSeq: number;
}>(() => ({
  roots: [],
  root: "",
  revision: 0,
  busy: false,
  followEditor: true,
  packagesFocusSeq: 0,
}));

export function refresh() {
  useMcpp.setState((s) => ({ revision: s.revision + 1 }));
}

let active: AbortController | undefined;

export function selectRoot(root: string) {
  if (!useMcpp.getState().roots.includes(root)) return;
  if (useMcpp.getState().root !== root) active?.abort();
  useMcpp.setState({ root });
}

export function setFollowEditor(followEditor: boolean) {
  useMcpp.setState({ followEditor });
}

export function focusPackagesSearch() {
  useMcpp.setState((s) => ({ packagesFocusSeq: s.packagesFocusSeq + 1 }));
}

type Edit = McppDependencyAction | { kind: "add"; dependency: string; version: string } | { kind: "offline" };
export async function change(root: string, edit: Edit) {
  if (active || useMcpp.getState().root !== root || !projectRoots().includes(root)) return;
  const manifest = manifestOf(root);
  active = new AbortController();
  const { signal } = active;
  useMcpp.setState({ busy: true });
  try {
    if (!(await savedManifest(manifest, signal))) return;
    let action = edit;
    if (action.kind === "offline") {
      const from = await choosePath({ directory: true, title: tx("Select an MCPP archive directory") }, signal);
      if (!from || signal.aborted) return;
      action = { kind: "fetch", from };
    }
    let message: string, ok: string, success: string;
    if (action.kind === "fetch") {
      const { from } = action;
      message = from
        ? tx`Import dependencies from ${from} into ${root} offline?`
        : tx`Download missing dependencies for ${root}?`;
      ok = from ? tx("Import") : tx("Fetch");
      success = tx`MCPP dependencies are ready for ${root}.`;
    } else if (action.kind === "add") {
      const { dependency, version } = action;
      message = tx`Add ${dependency} ${version} to ${manifest}?`;
      ok = tx("Add");
      success = tx`Added ${dependency} ${version} to ${manifest}. Build the project to use it.`;
    } else {
      const { dependency, previous } = action;
      if (action.kind === "change") {
        const { version } = action;
        message = tx`Change ${dependency} from ${previous} to ${version} in ${manifest}?`;
        ok = tx("Change Version");
        success = tx`Changed ${dependency} to ${version}. Build the project to resolve dependencies.`;
      } else if (action.kind === "remove") {
        message = tx`Remove ${dependency} ${previous} from ${manifest}?`;
        ok = tx("Remove dependency");
        success = tx`Removed ${dependency} from ${manifest}. Build the project to resolve dependencies.`;
      } else {
        message = tx`Refresh the index and update ${dependency} within ${previous} for ${root}? This may access the network and change mcpp.lock.`;
        ok = tx("Update");
        success = tx`MCPP finished resolving ${dependency}. Check mcpp.lock for the selected version.`;
      }
    }
    const members = useMcppMembers.getState().members;
    const workspace = members.find((m) => m.root === root && m.state === "ready")?.workspaceRoot;
    if (workspace) {
      const count = members.filter((m) => m.workspaceRoot === workspace && m.state === "ready").length;
      const lock = workspace + "/mcpp.lock";
      message += "\n\n" + tx`Member manifest: ${manifest}. Shared lock file: ${lock} (${count} members).`;
    }
    if (
      !(await confirm({
        title: tx(action.kind === "add" ? title : manageTitle),
        message,
        ok,
        focusCancel: action.kind === "remove",
        signal,
      }))
    )
      return;
    if (!(await savedManifest(manifest, signal)) || !projectRoots().includes(root)) return;
    if (
      workspace &&
      (!(await savedManifest(manifestOf(workspace), signal)) ||
        !(await savedManifest(workspace + "/mcpp.lock", signal)))
    )
      return;
    const request: RequestId = nextRequestId();
    const cancel = () => void commands.cancelRequest(request).catch(() => {});
    const task = {
      id: `mcpp.library:${request}`,
      title: ok,
      message: action.kind === "fetch" ? root : action.dependency,
      fraction: null,
      cancel,
    };
    signal.addEventListener("abort", cancel);
    upsertTaskSoon({ ...task, done: false });
    try {
      if (action.kind === "add") await call(commands.mcppLibraryAdd(root, action.dependency, action.version, request));
      else await call(commands.mcppManageDependency(root, action, request));
      if (!signal.aborted) notifications().notify({ level: "info", title: success, userInitiated: true });
    } finally {
      signal.removeEventListener("abort", cancel);
      upsertTaskSoon({ ...task, done: true });
      if (!signal.aborted) {
        refresh();
        if (workspace)
          invalidate(
            members.filter((m) => m.workspaceRoot === workspace && m.state === "ready").map((m) => m.root),
            ["dependencies", "packages"],
          );
      }
    }
  } catch (e) {
    if (!signal.aborted && !isCancelled(e))
      notifications().notify({
        level: "error",
        title: tx("Could not manage MCPP dependencies"),
        body: e instanceof Error ? txTemplate(e.message) : String(e),
      });
  } finally {
    active = undefined;
    useMcpp.setState({ busy: false });
  }
}

export function openManifest(root: string) {
  if (projectRoots().includes(root)) void editorService().openFile(manifestOf(root), { focus: true });
}

export function owner(path: string) {
  const member = mcppMemberFor(path, useProject.getState().project?.root ?? "");
  if (member) return member.state === "ready" ? member.root : undefined;
  if (useMcppMembers.getState().project) return;
  return useMcpp
    .getState()
    .roots.filter((r) => isSameOrInside(path, r))
    .sort((a, b) => b.length - a.length)[0];
}

export type DiagramInput = { root: string; kind: GraphKind };
const diagramTitle = (kind: GraphKind) =>
  kind === "modules" ? tx("Module dependency graph") : tx("Package dependency graph");

function refreshMissingModule(root: string) {
  // A newly added module may be missing from the running server's compilation database.
  const ctx = activeEditor()?.ctx;
  const project = useProject.getState().project;
  if (!project?.trusted || !ctx || ctx.language !== "cpp" || owner(ctx.path) !== root) return;
  const record = useBuilds.getState().members.get(root);
  const current = () =>
    project === useProject.getState().project &&
    activeEditor()?.ctx.doc === ctx.doc &&
    owner(ctx.path) === root &&
    record === useBuilds.getState().members.get(root);
  const missing = () => diagnosticsFor(ctx.path).filter((d) => d.code === "module_not_found");
  if (!missing().length) return;
  void call(commands.lspServers())
    .then(async (servers) => {
      const server = servers.find((s) => s.name === "mcppls" && ipcPath(s.root) === root);
      if (!server || !current() || !missing().length) return;
      await call(commands.lspRestart(server.id));
      // mcppls 0.25 can publish the updated S3 graph while clangd still uses a stub.
      // Retry once only if a reported import now has an interface in this member.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (!current() || !missing().length) return;
      const rows = await moduleLocations(nextRequestId(), ctx.doc);
      if (!current()) return;
      const lines = new Set(missing().map((d) => d.range.start.line));
      const provided = new Set(
        rows.filter((r) => r.role === "module-interface" && owner(r.path) === root).map((r) => r.name),
      );
      if (
        rows.some(
          (r) => r.role === "import" && r.path === ctx.path && r.pos && lines.has(r.pos.line) && provided.has(r.name),
        )
      )
        await call(commands.lspRestart(server.id));
    })
    .catch(() => {});
}

export function activate() {
  const offDownloads = installModuleDownloads((root) => {
    if (root === useMcpp.getState().root) refresh();
  });
  const offRename = registerRenameProvider(moduleRename);
  const offSymbolRename = registerRenameProvider(symbolRename);
  const offUsages = registerUsageProvider(symbolUsages);
  const offImports = registerEditorContribution({ id: "mcpp.import", extensions: moduleImports });
  const unregisterDiagram = registerEditorKind({
    kind: "mcpp-diagram",
    component: lazyComponent(() => import("./Diagram").then((m) => m.Diagram)),
    title: (input) => {
      const { root, kind } = input.data as DiagramInput;
      return diagramTitle(kind) + " · " + basename(root);
    },
    icon: () => "hierarchy",
    restorable: false,
  });
  let dispose: (() => void) | undefined;
  let generation = 0;
  let profileSeq = 0;

  async function readProfiles() {
    if (!isTauri() || !useProject.getState().project?.trusted) return;
    const seq = ++profileSeq;
    try {
      const values = await call(commands.mcppProfiles());
      if (seq === profileSeq) useMcppProfiles.setState({ values });
    } catch (error) {
      if (seq === profileSeq && !isCancelled(error)) console.warn("MCPP profiles unavailable", error);
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  async function readMembers() {
    const project = useProject.getState().project;
    if (!isTauri() || !project) return;
    const seq = ++generation;
    try {
      const members = await call(commands.mcppMembers());
      if (seq !== generation || project.root !== useProject.getState().project?.root) return;
      useMcppMembers.setState({ project: project.root, members });
    } catch (error) {
      if (seq === generation && !isCancelled(error)) console.warn("MCPP member discovery failed", error);
    }
  }

  const changed = new Set<string>();
  function manifestChanged(root: string) {
    changed.add(root);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const roots = new Set(changed);
      changed.clear();
      for (const m of useMcppMembers.getState().members) {
        if (m.workspaceRoot && roots.has(m.workspaceRoot) && m.state === "ready") roots.add(m.root);
      }
      invalidate(roots, ["summary", "modules", "packages", "dependencies"]);
      void readMembers();
    }, 150);
  }

  function reset() {
    changed.clear();
    ++generation;
    ++profileSeq;
    useMcppProfiles.setState(useMcppProfiles.getInitialState());
    clearTimeout(timer);
    useMcppMembers.setState(useMcppMembers.getInitialState());
    active?.abort();
    dispose?.();
    dispose = undefined;
    useMcpp.setState(useMcpp.getInitialState());
  }

  function sync() {
    const roots = projectRoots();
    const state = useMcpp.getState();
    const members = useMcppMembers.getState().members;
    if (!roots.length && !members.some((m) => m.workspaceRoot && m.state !== "cmake" && m.state !== "choose")) {
      dispose?.();
      dispose = undefined;
      active?.abort();
      useMcpp.setState(useMcpp.getInitialState());
      return;
    }
    if (!roots.includes(state.root)) active?.abort();
    const choose =
      members.some((m) => m.state === "virtualRoot") || (roots.length > 1 && members.some((m) => m.workspaceRoot));
    const root = roots.includes(state.root) ? state.root : choose ? "" : (roots[0] ?? "");
    useMcpp.setState({ roots, root });
    if (dispose) return;

    const projectWindow = registerToolWindow({
      id: "mcpp",
      title: "MCPP",
      icon: "module-outline",
      anchor: "right",
      order: 2,
      stripe: "shown",
      component: lazyComponent(() => import("./ProjectPanel").then((m) => m.ProjectPanel)),
      headerActions: lazyComponent(() => import("./ProjectPanel").then((m) => m.ProjectHeaderActions)),
    });
    if (!useProject.getState().project?.trusted) {
      dispose = projectWindow;
      return;
    }

    type TargetWindow = "mcpp" | "mcpp-packages" | "mcpp-modules" | "mcpp-cache";
    function register(
      actionId: string,
      actionTitle: string,
      target: TargetWindow,
      options?: { diagram?: GraphKind; focusSearch?: boolean },
    ) {
      const diagram = options?.diagram;
      const action = registerAction({
        id: actionId,
        title: actionTitle,
        category: "MCPP",
        icon: diagram
          ? "hierarchy"
          : options?.focusSearch
            ? "plus"
            : target === "mcpp-packages"
              ? "package"
              : target === "mcpp-cache"
                ? "archive"
                : "module-outline",
        keywords: target === "mcpp-modules" ? ["mcppls", "import", "cppm"] : ["mcpp"],
        run({ arg }) {
          const current = useMcpp.getState();
          const chosen = typeof arg === "string" ? arg : (owner(activeEditor()?.ctx.path ?? "") ?? current.root);
          if (!chosen && !diagram) {
            if (options?.focusSearch) focusPackagesSearch();
            toolWindowService().show(target, true);
            return;
          }
          if (!current.roots.includes(chosen)) return;
          if (diagram) {
            refresh();
            return editorService().openInput(
              {
                kind: "mcpp-diagram",
                key: "mcpp-diagram:" + diagram + ":" + chosen,
                data: { root: chosen, kind: diagram } satisfies DiagramInput,
              },
              { focus: true },
            );
          }
          selectRoot(chosen);
          refresh();
          if (options?.focusSearch) focusPackagesSearch();
          toolWindowService().show(target, true);
        },
      });
      const menu = registerMenuSlotItem("pluginTools", { action: actionId, label: actionTitle });
      const context = registerMenuGroup({
        id: actionId,
        menus: ["projectView", "editor", "editorTab"],
        items: (_, ctx) => {
          const path = ctx.paths.length === 1 && ctx.paths[0];
          if (!path) return [];
          const memberRoot = owner(path);
          const isModuleAction = target === "mcpp-modules" && diagram !== "packages";
          return memberRoot &&
            (path === memberRoot ||
              path === manifestOf(memberRoot) ||
              (isModuleAction && activeEditor()?.ctx.language === "cpp" && activeEditor()?.ctx.path === path))
            ? [{ kind: "action", action: actionId, arg: memberRoot, label: actionTitle }]
            : [];
        },
      });
      return () => {
        context();
        menu();
        action();
      };
    }

    void readProfiles();
    const builds = isTauri()
      ? watchBuilds(
          () => useMcpp.getState().root,
          (roots, success) => {
            if (success) {
              const current = owner(activeEditor()?.ctx.path ?? "");
              if (current && roots.includes(current)) refreshMissingModule(current);
            }
            void executeAction("run.refreshMcppPrograms", roots);
          },
          manifestChanged,
        )
      : undefined;

    const off = [
      registerToolWindow({
        id: "mcpp-modules",
        title: "C++ Modules",
        icon: "hierarchy",
        anchor: "right",
        secondary: true,
        order: 20,
        stripe: "shown",
        component: lazyComponent(() => import("./ModulesPanel").then((m) => m.ModulesPanel)),
        headerActions: lazyComponent(() => import("./ModulesPanel").then((m) => m.ModulesHeaderActions)),
      }),
      registerToolWindow({
        id: "mcpp-packages",
        title: "MCPP Packages",
        icon: "package",
        anchor: "bottom",
        order: 28,
        stripe: "shown",
        component: lazyComponent(() => import("./PackagesPanel").then((m) => m.PackagesPanel)),
        headerActions: lazyComponent(() => import("./PackagesPanel").then((m) => m.PackagesHeaderActions)),
      }),
      registerToolWindow({
        id: "mcpp-cache",
        title: "MCPP Cache",
        icon: "archive",
        anchor: "bottom",
        secondary: true,
        order: 10,
        stripe: "shown",
        component: lazyComponent(() => import("./CachePanel").then((m) => m.CachePanel)),
        headerActions: lazyComponent(() => import("./CachePanel").then((m) => m.CacheHeaderActions)),
      }),
      registerBuildViewTab({
        id: "mcpp-compile-times",
        label: "Compile times",
        order: 10,
        component: lazyComponent(() => import("./CompileTimesView").then((m) => m.CompileTimesView)),
      }),
      registerStatusItem({
        id: "mcpp.environment",
        align: "right",
        priority: 24,
        title: "MCPP Environment",
        component: EnvironmentStatus,
      }),
      () => builds?.dispose(),
      onIdeEvent("mcppChanged", (e) => {
        if (e.kind === "profile") void readProfiles();
      }),
      registerAction({
        id: "mcpp.selectProfile",
        title: "MCPP build profile",
        category: "MCPP",
        hidden: true,
        when: "projectOpen && !build.running",
        async run({ arg }) {
          if (!arg || typeof arg !== "object" || !("root" in arg) || !("profile" in arg)) return;
          const { root, profile } = arg;
          if (
            typeof root !== "string" ||
            !projectRoots().includes(root) ||
            useMcppProfiles.getState().pending ||
            (profile !== "project" && profile !== "dev" && profile !== "release")
          )
            return;
          const project = useProject.getState().project?.root;
          const session = useRemote.getState().session;
          const current = () =>
            project === useProject.getState().project?.root && session === useRemote.getState().session;
          ++profileSeq;
          useMcppProfiles.setState({ pending: true });
          try {
            await call(commands.mcppSelectProfile(root, profile));
            if (current()) useMcppProfiles.setState((s) => ({ values: { ...s.values, [root]: profile } }));
          } catch (error) {
            if (current() && !isCancelled(error))
              notifications().notify({
                level: "error",
                title: tx("Could not save the MCPP build profile"),
                body: String(error),
              });
          } finally {
            if (current()) useMcppProfiles.setState({ pending: false });
          }
        },
      }),
      useMcpp.subscribe((state, prev) => {
        if (state.root !== prev.root || state.revision !== prev.revision) builds?.check(state.root);
        if (state.revision !== prev.revision) void readMembers();
      }),
      registerAction({
        id: "mcpp.clean",
        title: cleanTitle,
        category: "Build",
        keywords: ["mcpp clean", "target"],
        when: "projectOpen && !build.running",
        enabled: ({ ctx, arg }) => !!cleanConfig(arg ?? ctx["run.mcppBuild"]),
        async run({ ctx, arg }) {
          const config = cleanConfig(arg ?? ctx["run.mcppBuild"]);
          if (config) await executeAction("run.runConfig", config);
        },
      }),
      registerMenuSlotItem("mcppBuild", { action: "mcpp.clean", label: cleanTitle }),
      onBuildCompleted(({ system, file, kind }) => {
        if (system !== "mcpp") return;
        const root = ipcPath(file ?? useProject.getState().project?.root ?? "");
        if (builds) {
          builds.check(root);
          return;
        }
        if (root === useMcpp.getState().root) refresh();
        if (kind === "clean") return;
        refreshMissingModule(root);
      }),
      register(id, title, "mcpp-packages", { focusSearch: true }),
      register("mcpp.manageDependencies", manageTitle, "mcpp-packages"),
      register("mcpp.moduleGraph", "C++ Module Graph", "mcpp-modules"),
      register("mcpp.cache", "MCPP Cache", "mcpp-cache"),
      register("mcpp.showModuleGraph", "Module dependency graph", "mcpp-modules", { diagram: "modules" }),
      register("mcpp.showPackageGraph", "Package dependency graph", "mcpp-packages", { diagram: "packages" }),
    ];
    dispose = () => {
      off.forEach((fn) => fn());
      projectWindow();
    };
  }

  const offRun = runConfigurationChecks()?.subscribe(sync);
  const offChoices = useMcppMembers.subscribe((s) => {
    if (s.project) sync();
  });
  const offFiles = onIdeEvent("fsChanged", ({ created, modified, removed }) => {
    for (const path of [...created, ...modified, ...removed]) {
      if (/(?:^|\/)(?:mcpp\.toml|CMakeLists\.txt|build-system\.local|workspace\.json)$/.test(path))
        manifestChanged(path.slice(0, path.lastIndexOf("/")));
      if (path.endsWith("/mcpp.lock") || path.endsWith("/build.mcpp")) {
        const dir = path.slice(0, path.lastIndexOf("/"));
        const roots = useMcppMembers
          .getState()
          .members.filter((m) => m.state === "ready" && (m.root === dir || m.workspaceRoot === dir));
        invalidate(
          roots.map((m) => m.root),
          ["dependencies", "packages"],
        );
      }
    }
  });
  const offProject = useProject.subscribe((s, prev) => {
    if (s.project === prev.project) return;
    if (s.project?.root !== prev.project?.root || s.project?.trusted !== prev.project?.trusted) {
      reset();
      sync();
    }
    void readMembers();
  });
  const offRemote = useRemote.subscribe((s, prev) => {
    if (s.session !== prev.session) {
      reset();
      sync();
      void readMembers();
    }
  });
  const offEditor = onEditorEvent((e) => {
    if (
      e.type === "docSaved" &&
      [manifestOf(useMcpp.getState().root), useMcpp.getState().root + "/mcpp.lock"].includes(e.path)
    ) {
      refresh();
      return;
    }
    if (e.type === "activeEditorChanged") {
      const state = useMcpp.getState();
      if (!state.followEditor || active) return;
      const path = activeEditor()?.ctx.path;
      const member = path && owner(path);
      if (member && member !== state.root && state.roots.includes(member)) selectRoot(member);
    }
  });
  sync();
  void readMembers();
  return () => {
    offFiles();
    offChoices();
    offDownloads();
    offRename();
    offSymbolRename();
    offUsages();
    offImports();
    unregisterDiagram();
    offEditor();
    offRun?.();
    offProject();
    offRemote();
    reset();
  };
}
