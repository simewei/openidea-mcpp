import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setFileDiagnostics } from "@/editor/lsp/diagnostics";
import { setContext } from "@/platform/context";
import { executeAction, getAction, registerAction } from "@/platform/actions";
import { emitLocalIdeEvent, type RunConfig } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useMcppMembers, useMcppProfiles } from "@/platform/mcppWorkspace";
import {
  menuGroupItems,
  notifyBuildCompleted,
  notifications,
  provideRunConfigurationChecks,
  provideNotificationService,
  useBuildViewTabs,
  useContributions,
  useMenuSlotItems,
} from "@/workbench/contributions";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { createElement } from "react";
import { ProjectPanel } from "./ProjectPanel";
import { PackagesPanel, PackagesHeaderActions } from "./PackagesPanel";
import { ModulesPanel, ModulesHeaderActions } from "./ModulesPanel";
import { CachePanel } from "./CachePanel";
import { EnvironmentStatus } from "./EnvironmentStatus";
import { moduleDependencies, directDependencies } from "./moduleGraph";
import { Diagram, layoutInput, boundedGraph } from "./Diagram";
import ELK from "elkjs/lib/elk.bundled.js";
import { activate, owner, useMcpp, change, selectRoot } from ".";

const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
  environment: vi.fn(),
  tool: vi.fn(),
  servers: vi.fn(),
  restart: vi.fn(),
  describe: vi.fn(),
  expire: vi.fn(),
  graph: vi.fn(),
  openFile: vi.fn(),
  openInput: vi.fn(),
  search: vi.fn(),
  add: vi.fn(),
  list: vi.fn(),
  manage: vi.fn(),
  folder: vi.fn(),
  cancel: vi.fn(),
  show: vi.fn(),
  view: vi.fn(),
  confirm: vi.fn(),
  notify: vi.fn(),
  dirty: vi.fn(),
  release: vi.fn(),
}));
vi.mock("@/platform/ipc", async (original) => {
  const ipc = await original<typeof import("@/platform/ipc")>();
  return {
    ...ipc,
    commands: {
      ...ipc.commands,
      mcppSelectProfile: mocks.profile,
      mcppEnvironment: mocks.environment,
      toolsInfo: mocks.tool,
      lspServers: mocks.servers,
      lspRestart: mocks.restart,
      mcppDescribeOnline: mocks.describe,
      mcppView: mocks.view,
      mcppModuleGraph: mocks.graph,
      mcppLibrarySearch: mocks.search,
      mcppLibraryAdd: mocks.add,
      mcppDependencies: mocks.list,
      mcppManageDependency: mocks.manage,
      cancelRequest: mocks.cancel,
    },
  };
});
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  toolWindowService: () => ({ show: mocks.show }),
  editorService: () => ({ openFile: mocks.openFile, openInput: mocks.openInput }),
}));

vi.mock("@/platform/choosePath", () => ({ choosePath: mocks.folder }));
vi.mock("@/workbench/messages", () => ({ confirm: mocks.confirm }));
vi.mock("@/editor/api", async (original) => ({
  ...(await original<typeof import("@/editor/api")>()),
  activeEditor: () => ({ ctx: { doc: 29, path: "/app/lib/src/main.cpp", language: "cpp" } }),
  openEditorPaths: () => ["/app/mcpp.toml"],
  attachDocument: () => Promise.resolve({ dirty: mocks.dirty, release: mocks.release }),
}));

const originalNotifications = notifications();
const id = "mcpp.addLibrary";
const manage = "mcpp.manageDependencies";
const config = (root: string): RunConfig => ({
  id: root,
  name: root,
  command: "mcpp",
  args: [],
  cwd: root,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
  kind: "mcpp",
  params: { mcppRoot: root },
});
const project = (trusted: boolean) => useProject.setState({ project: { root: "/app", trusted } as never });
let configs: RunConfig[];
let dispose: () => void;
let refresh: () => void;
beforeEach(() => {
  vi.resetAllMocks();
  configs = [config("/app")];
  provideNotificationService({ notify: mocks.notify, expire: mocks.expire });
  provideRunConfigurationChecks({
    configurations: () => configs,
    subscribe(listener) {
      refresh = listener;
      return () => {};
    },
    run: async () => [],
  });
  project(true);
  mocks.search.mockResolvedValue({
    status: "ok",
    data: {
      indexes: ["mcpplibs"],
      total: 1,
      packages: [
        {
          identity: "mcpplibs.mtest",
          description: "Library",
          versions: ["2", "1"],
          latest: "2",
          licenses: ["MIT"],
          index: "mcpplibs",
        },
      ],
    },
  });
  mocks.add.mockResolvedValue({ status: "ok", data: null });
  mocks.list.mockResolvedValue({
    status: "ok",
    data: [
      { section: "dependencies", identity: "mcpplibs.mtest", version: "1", resolved: "1.0.1", editable: true },
      { section: "dev-dependencies", identity: "helper", version: null, resolved: null, editable: false },
    ],
  });
  mocks.manage.mockResolvedValue({ status: "ok", data: null });
  mocks.cancel.mockResolvedValue(undefined);
  mocks.confirm.mockResolvedValue(true);
  mocks.view.mockResolvedValue({
    status: "ok",
    data: JSON.stringify({ targets: [{ name: "score_app" }], totalText: "2 MiB", totalEntries: 2 }),
  });
  dispose = activate();
});
afterEach(() => {
  cleanup();
  setContext("editorLangId", null);
  setContext("projectOpen", false);
  dispose();
  provideRunConfigurationChecks(undefined);
  provideNotificationService(originalNotifications);
  useProject.setState({ project: null });
});

it("only offers the action for trusted MCPP projects", () => {
  expect(getAction(id)).toBeDefined();
  expect(getAction(manage)).toBeDefined();
  project(false);
  expect(getAction(id)).toBeUndefined();
  expect(getAction(manage)).toBeUndefined();
  configs = [
    config("/app"),
    { ...config("/app"), kind: "cmake", params: { buildSystemRoot: "/app", buildSystemChoice: "cmake" } },
  ];
  project(true);
  expect(getAction(id)).toBeUndefined();
  configs = [config("/other")];
  refresh();
  expect(getAction(id)).toBeUndefined();
});

const mountProject = () => render(createElement(ProjectPanel));
const mountPackages = () => render(createElement(PackagesPanel));
const mountModules = () => render(createElement(ModulesPanel));
const mountCache = () => render(createElement(CachePanel));
const click = async (text: string) => fireEvent.click((await screen.findAllByText(text))[0]!);

it("registers dedicated tool windows, build compile-times tab and environment status item by responsibility", () => {
  const toolWindows = useContributions.getState().toolWindows;
  expect(toolWindows.get("mcpp")?.anchor).toBe("right");
  expect(toolWindows.get("mcpp")?.secondary).toBeUndefined();
  expect(toolWindows.get("mcpp-modules")).toMatchObject({ anchor: "right", secondary: true });
  expect(toolWindows.get("mcpp-packages")?.anchor).toBe("bottom");
  expect(toolWindows.get("mcpp-packages")?.secondary).toBeUndefined();
  expect(toolWindows.get("mcpp-cache")).toMatchObject({ anchor: "bottom", secondary: true });
  expect(useBuildViewTabs.getState().tabs.has("mcpp-compile-times")).toBe(true);
  expect(useContributions.getState().statusItems.has("mcpp.environment")).toBe(true);
  project(false);
  expect(useContributions.getState().toolWindows.has("mcpp")).toBe(false);
  expect(useContributions.getState().toolWindows.has("mcpp-packages")).toBe(false);
  expect(useContributions.getState().toolWindows.has("mcpp-modules")).toBe(false);
  expect(useContributions.getState().toolWindows.has("mcpp-cache")).toBe(false);
  expect(useBuildViewTabs.getState().tabs.has("mcpp-compile-times")).toBe(false);
  expect(useContributions.getState().statusItems.has("mcpp.environment")).toBe(false);
  useMcppMembers.setState({
    project: "/app",
    members: [{ root: "/app", workspaceRoot: "/app", name: "app", state: "ready" }],
  });
  expect(useContributions.getState().toolWindows.has("mcpp")).toBe(true);
  expect(useContributions.getState().toolWindows.has("mcpp-packages")).toBe(false);
  expect(useContributions.getState().toolWindows.has("mcpp-modules")).toBe(false);
  expect(useContributions.getState().toolWindows.has("mcpp-cache")).toBe(false);
});

it("opens the packages window with versions and inline actions", async () => {
  await executeAction(manage);
  expect(mocks.show).toHaveBeenCalledWith("mcpp-packages", true);
  mountPackages();
  await click("mcpplibs.mtest");
  expect(screen.getAllByText(/mcpp.lock 1.0.1/).length).toBeGreaterThan(0);
  await click("Change Version");
  await waitFor(() =>
    expect(mocks.manage).toHaveBeenCalledWith(
      "/app",
      { kind: "change", dependency: "mcpplibs.mtest", previous: "1", version: "2" },
      expect.any(Number),
    ),
  );
});
it("opens special entries in the manifest and lets the user cancel removal", async () => {
  mountPackages();
  await click("helper");
  const editButtons = await screen.findAllByRole("button", { name: "Edit in mcpp.toml" });
  fireEvent.click(editButtons[0]!);
  expect(mocks.openFile).toHaveBeenCalledWith("/app/mcpp.toml", { focus: true });
  mocks.confirm.mockResolvedValue(false);
  await click("mcpplibs.mtest");
  await click("Remove dependency");
  await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ focusCancel: true })));
  expect(mocks.manage).not.toHaveBeenCalled();
});
it.each(["remove", "update"] as const)("confirms %s against the selected member", async (kind) => {
  configs = [config("/app"), config("/app/lib")];
  refresh();
  await executeAction(manage, "/app/lib");
  mountPackages();
  await click("mcpplibs.mtest");
  await click(kind === "remove" ? "Remove dependency" : "Update lock file");
  await waitFor(() =>
    expect(mocks.manage).toHaveBeenCalledWith(
      "/app/lib",
      { kind, dependency: "mcpplibs.mtest", previous: "1" },
      expect.any(Number),
    ),
  );
});
it("shows cache and sends the selected host directory offline", async () => {
  mocks.folder.mockResolvedValue("/tmp/离线 包");
  mountCache();
  await screen.findByText("2 MiB");
  await click("Import offline dependencies…");
  await waitFor(() =>
    expect(mocks.manage).toHaveBeenCalledWith("/app", { kind: "fetch", from: "/tmp/离线 包" }, expect.any(Number)),
  );
});
it("searches the catalogue, shows details and adds to the selected member", async () => {
  configs = [config("/app"), config("/app"), config("/app/lib")];
  refresh();
  expect(menuGroupItems("projectView", { paths: ["/app/lib/mcpp.toml"] })).toContainEqual(
    expect.objectContaining({ action: id, arg: "/app/lib" }),
  );
  mocks.list.mockResolvedValue({ status: "ok", data: [] });
  await executeAction(id);
  expect(mocks.show).toHaveBeenCalledWith("mcpp-packages", true);
  expect(useMcpp.getState().roots).toHaveLength(2);
  mountPackages();
  fireEvent.change(screen.getByLabelText("Search MCPP libraries"), { target: { value: " mtest " } });
  await screen.findAllByText(/mcpplibs · MIT/);
  await click("Add to project");
  expect(mocks.search).toHaveBeenCalledWith("/app/lib", "mtest", null, expect.any(Number));
  await waitFor(() => expect(mocks.add).toHaveBeenCalledWith("/app/lib", "mcpplibs.mtest", "2", expect.any(Number)));
  expect(mocks.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ message: "Add mcpplibs.mtest 2 to /app/lib/mcpp.toml?" }),
  );
});
it("rechecks unsaved edits and trust after confirmation", async () => {
  const add = { kind: "add", dependency: "lib", version: "1" } as const;
  mocks.dirty.mockReturnValueOnce(false).mockReturnValueOnce(true);
  await change("/app", add);
  expect(mocks.release).toHaveBeenCalledTimes(2);
  expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ level: "warning" }));
  mocks.confirm.mockImplementationOnce(() => {
    project(false);
    return true;
  });
  await change("/app", add);
  expect(mocks.add).not.toHaveBeenCalled();
});
it("cancels the current search on unmount", async () => {
  mocks.search.mockImplementation(() => new Promise(() => {}));
  await executeAction(id);
  const view = mountPackages();
  await waitFor(() => expect(mocks.search).toHaveBeenCalled());
  const requestId = mocks.search.mock.calls[0]?.[3];
  view.unmount();
  expect(mocks.cancel).toHaveBeenCalledWith(requestId);
});
it("reports failed jobs and permits retry", async () => {
  const add = { kind: "add", dependency: "lib", version: "1" } as const;
  mocks.add.mockRejectedValueOnce(new Error("read only"));
  await change("/app", add);
  expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ level: "error", body: "read only" }));
  await change("/app", add);
  expect(mocks.add).toHaveBeenCalledTimes(2);
});
it("groups interfaces with their importers and navigates to the import", async () => {
  configs = [config("/app"), config("/app/lib")];
  refresh();
  const pos = { line: 5, col: 7 },
    path = "/app/lib/tests/check.cpp";
  mocks.graph.mockResolvedValue({
    status: "ok",
    data: JSON.stringify([
      { name: "score", role: "module-interface", path: "/app/lib/src/score.cppm" },
      { name: "score", role: "import", path, pos },
    ]),
  });
  await executeAction("mcpp.moduleGraph");
  expect(mocks.show).toHaveBeenCalledWith("mcpp-modules", true);
  mountModules();
  await click("tests/check.cpp:6");
  expect(screen.getByText("src/score.cppm")).toBeTruthy();
  expect(mocks.openFile).toHaveBeenCalledWith(path, { selection: pos, focus: true });
});
it("shows the build graph when the language server is unavailable", async () => {
  mocks.graph.mockRejectedValue(new Error("offline"));
  mocks.view.mockResolvedValue({
    status: "ok",
    data: JSON.stringify({
      nodes: [
        { id: "score", kind: "module", source: "/app/src/score.cppm" },
        { id: "app", kind: "unit", source: "/app/src/main.cpp" },
      ],
      edges: [{ from: "app", to: "score" }],
    }),
  });
  await executeAction("mcpp.moduleGraph");
  mountModules();
  await click("src/main.cpp");
  expect(screen.getByText("score")).toBeTruthy();
  expect(mocks.openFile).toHaveBeenCalledWith("/app/src/main.cpp", expect.any(Object));
});
it("cancels an active graph request on trust loss", async () => {
  mocks.graph.mockImplementation(() => new Promise(() => {}));
  await executeAction("mcpp.moduleGraph");
  mountModules();
  await waitFor(() => expect(mocks.graph).toHaveBeenCalledOnce());
  act(() => project(false));
  expect(mocks.cancel).toHaveBeenCalledWith(mocks.graph.mock.calls[0]?.[0]);
});

it("opens a dedicated graph tab per member and kind and reuses its key", async () => {
  configs = [config("/app"), config("/app/lib")];
  refresh();
  render(createElement(ModulesHeaderActions));
  render(createElement(PackagesHeaderActions));
  fireEvent.click(screen.getByLabelText("Module dependency graph"));
  await executeAction("mcpp.showModuleGraph", "/app");
  fireEvent.click(screen.getByLabelText("Package dependency graph"));
  await executeAction("mcpp.showModuleGraph", "/app/lib");
  const inputs = mocks.openInput.mock.calls.map(([input]) => input);
  expect(inputs[0]).toMatchObject({ kind: "mcpp-diagram", data: { root: "/app", kind: "modules" } });
  expect(inputs[0].key).toBe(inputs[1].key);
  expect(new Set(inputs.map((i) => i.key)).size).toBe(3);
  expect(inputs[2].data.kind).toBe("packages");
  expect(inputs[3].data.root).toBe("/app/lib");
});

it("filters translation units before layout and connects only declared modules", async () => {
  const graph = {
    nodes: [
      ...Array.from({ length: 324 }, (_, i) => ({ id: "/cache/lib" + i + ".cc", kind: "unit" })),
      { id: "main", kind: "unit", source: "/app/main.cpp" },
      { id: "tests", kind: "unit", source: "/app/tests/test.cpp" },
      { id: "demo.infra.service", kind: "module", source: "/app/service.cppm" },
      { id: "demo.infra.observability", kind: "module", source: "/app/observability.cppm" },
      { id: "demo.infra.base", kind: "module", source: "/app/base.cppm" },
      { id: "std", kind: "module", source: "/app-deps/std.cppm" },
    ],
    edges: [
      { from: "main", to: "demo.infra.service" },
      { from: "tests", to: "demo.infra.base" },
      { from: "demo.infra.service", to: "demo.infra.observability" },
      { from: "demo.infra.observability", to: "demo.infra.base" },
      { from: "demo.infra.observability", to: "std" },
    ],
  };
  const local = moduleDependencies(graph, "/app", false, "");
  expect(local.nodes.map((n) => n.id)).toEqual(["demo.infra.service", "demo.infra.observability", "demo.infra.base"]);
  expect(local.edges).toEqual(graph.edges.slice(2, 4));
  const layout = await new ELK().layout(layoutInput(local));
  const [service, obs, base] = layout.children!;
  expect(service!.x!).toBeLessThan(obs!.x!);
  expect(obs!.x!).toBeLessThan(base!.x!);
  expect(layout.edges!.every((e) => e.sections?.length)).toBe(true);
  const full = moduleDependencies(graph, "/app", true, "observability");
  expect(full.nodes.map((n) => n.id)).toEqual([...local.nodes.map((n) => n.id), "std"]);
  expect(full.edges).toEqual(graph.edges.slice(2));
  expect(moduleDependencies(graph, "/app", true, "main").nodes).toHaveLength(0);
  expect(moduleDependencies(graph, "/app", true, "base").edges).toEqual([graph.edges[3]]);
});
it("keeps dependent pairs before isolated modules and searches beyond the layout limit", () => {
  const g = {
    nodes: Array.from({ length: 302 }, (_, i) => ({ id: "mod" + i, kind: "module" })),
    edges: [
      { from: "mod300", to: "mod301" },
      { from: "missing", to: "mod1" },
    ],
  };
  const all = boundedGraph(moduleDependencies(g, "/app", false, ""));
  expect(all.nodes).toHaveLength(300);
  expect(all.edges).toEqual([g.edges[0]]);
  expect(layoutInput(all).edges).toEqual([{ id: "e0", sources: ["n298"], targets: ["n299"] }]);
  expect(moduleDependencies(g, "/app", false, "mod301").nodes.map((n) => n.id)).toEqual(["mod300", "mod301"]);
});
it("reports an empty build graph, retries failures, and stops querying when trust is lost", async () => {
  mocks.view
    .mockRejectedValueOnce(new Error("database unavailable"))
    .mockResolvedValue({ status: "ok", data: '{"nodes":[],"edges":[]}' });
  render(
    createElement(Diagram, { input: { kind: "mcpp-diagram", key: "graph", data: { root: "/app", kind: "modules" } } }),
  );
  await screen.findByText("database unavailable");
  fireEvent.click(screen.getByLabelText("Refresh"));
  await screen.findByText("Build the project to load the graph.");
  expect(mocks.view).toHaveBeenCalledWith("/app", "modules", expect.any(Number));
  act(() => project(false));
  expect(screen.getByText("This MCPP project is unavailable.")).toBeTruthy();
  expect(mocks.view).toHaveBeenCalledTimes(2);
});

it("shows the immediate dependencies and dependents of a matching package", () => {
  const nodes = ["app@1", "wrapper@1", "codec@1", "base@2"].map((id) => ({ id, kind: "package" }));
  const edges = [
    { from: "app@1", to: "wrapper@1" },
    { from: "wrapper@1", to: "codec@1" },
    { from: "codec@1", to: "base@2" },
  ];
  expect(directDependencies({ nodes, edges }, "wrapper")).toEqual({
    nodes: nodes.slice(0, 3),
    edges: edges.slice(0, 2),
  });
  expect(layoutInput({ nodes, edges }).children[0]?.height).toBe(58);
});

it("offers a one-time download for the reporting member and refreshes on completion", async () => {
  const offer = "the build description needs a download: toolchain 'llvm@23.1.3': offline";
  const event = { type: "mcppDownload", server: 3, root: "/app", result: null, offer } as const;
  mocks.describe.mockResolvedValue({ status: "ok", data: null });
  mocks.restart.mockResolvedValue({ status: "ok", data: null });
  const revision = useMcpp.getState().revision;
  emitLocalIdeEvent(event);
  const notice = mocks.notify.mock.calls[0]![0];
  expect(notice.body).toContain("llvm@23.1.3");
  expect(notice.actions[0].label).toBe("Download and Continue");
  expect(mocks.describe).not.toHaveBeenCalled();
  emitLocalIdeEvent({ ...event, root: "/app/lib", server: 4 });
  notice.actions[0].run();
  notice.actions[0].run();
  expect(mocks.describe).toHaveBeenCalledExactlyOnceWith(3, offer);
  expect(mocks.confirm).not.toHaveBeenCalled();
  expect(useMcpp.getState().revision).toBe(revision);
  emitLocalIdeEvent({ ...event, offer: null, result: null });
  expect(mocks.restart).not.toHaveBeenCalled();
  emitLocalIdeEvent({ ...event, offer: null, result: { fetched: true, message: "done" } });
  emitLocalIdeEvent({ ...event, offer: null, result: { fetched: true, message: "done" } });
  await vi.waitFor(() => expect(useMcpp.getState().revision).toBe(revision + 1));
  expect(mocks.restart).toHaveBeenCalledExactlyOnceWith(3);
  expect(mocks.notify).toHaveBeenLastCalledWith(expect.objectContaining({ level: "info" }));
  mocks.notify.mock.calls[1]![0].actions[0].run();
  emitLocalIdeEvent({
    ...event,
    root: "/app/lib",
    server: 4,
    offer: null,
    result: { fetched: false, message: "offline" },
  });
  expect(mocks.notify).toHaveBeenLastCalledWith(expect.objectContaining({ level: "error", body: "offline" }));
  expect(mocks.restart).toHaveBeenCalledTimes(1);
  expect(useMcpp.getState().revision).toBe(revision + 1);
});

it("expires module downloads after recovery, server removal or loss of trust", () => {
  const event = { type: "mcppDownload", server: 3, root: "/app", result: null, offer: "package score" } as const;
  emitLocalIdeEvent({ ...event, root: "/other" });
  expect(mocks.notify).not.toHaveBeenCalled();
  emitLocalIdeEvent(event);
  emitLocalIdeEvent({ ...event, offer: null });
  emitLocalIdeEvent({ ...event });
  emitLocalIdeEvent({ type: "languageServerRemoved", server: 3 });
  emitLocalIdeEvent({ ...event });
  project(false);
  emitLocalIdeEvent(event);
  expect(mocks.notify).toHaveBeenCalledTimes(3);
  expect(mocks.expire).toHaveBeenCalledTimes(3);
  for (const [notice] of mocks.notify.mock.calls) notice.actions[0].run();
  expect(mocks.describe).not.toHaveBeenCalled();
});

it("cleans only the selected MCPP member and drops the menu when trust is lost", async () => {
  const clean = (root: string) => ({
    ...config(root),
    args: ["clean"],
    params: { mcppRoot: root, mcppAction: "clean" },
  });
  configs = [clean("/app"), clean("/app/lib")];
  refresh();
  const run = vi.fn();
  const off = registerAction({ id: "run.runConfig", title: "Run", run });
  setContext("projectOpen", true);
  try {
    expect(useMenuSlotItems.getState().slots.mcppBuild).toContainEqual(
      expect.objectContaining({ action: "mcpp.clean" }),
    );
    setContext("run.mcppBuild", "/app/lib");
    await executeAction("mcpp.clean");
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ arg: configs[1] }));
    setContext("run.mcppBuild", "/app");
    await executeAction("mcpp.clean");
    expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ arg: configs[0] }));
    setContext("build.running", true);
    expect(await executeAction("mcpp.clean")).toBe(false);
    setContext("build.running", false);
    setContext("run.mcppBuild", "/other");
    expect(await executeAction("mcpp.clean")).toBe(false);
    const revision = useMcpp.getState().revision;
    notifyBuildCompleted({ kind: "clean", system: "mcpp", file: "/app", userInitiated: true });
    expect(useMcpp.getState().revision).toBe(revision + 1);
    expect(mocks.servers).not.toHaveBeenCalled();
    project(false);
    expect(useMenuSlotItems.getState().slots.mcppBuild).toEqual([]);
    expect(getAction("mcpp.clean")).toBeUndefined();
  } finally {
    off();
    setContext("run.mcppBuild", null);
    setContext("build.running", false);
  }
});

it("refreshes only the matching MCPP server after building a newly added module", async () => {
  const path = "/app/lib/src/main.cpp";
  const pos = { line: 0, col: 7 };
  const built = (file: string) => notifyBuildCompleted({ kind: "build", system: "mcpp", file, userInitiated: true });
  mocks.servers.mockResolvedValue({
    status: "ok",
    data: [
      { id: 1, name: "mcppls", root: "/app/lib" },
      { id: 2, name: "clangd", root: "/app" },
      { id: 3, name: "mcppls", root: "/app" },
    ],
  });
  mocks.restart.mockResolvedValue({ status: "ok", data: null });
  built("/app");
  expect(mocks.servers).not.toHaveBeenCalled();
  try {
    setFileDiagnostics(path, "mcppls", [
      {
        range: { start: pos, end: pos },
        code: "module_not_found",
        source: "clang",
        severity: "error",
        message: "Module not found",
      },
    ]);
    built("/app/lib");
    expect(mocks.servers).not.toHaveBeenCalled();
    built("/app");
    await vi.waitFor(() => expect(mocks.restart).toHaveBeenCalledExactlyOnceWith(3));
  } finally {
    setFileDiagnostics(path, "mcppls", []);
  }
});

it("lists declared members without visible run actions and waits for an explicit choice at a virtual root", async () => {
  const root = "/app";
  const deep = "/app/packages/tools/image/resize";
  configs = [];
  useMcppMembers.setState({
    project: root,
    members: [
      { root, workspaceRoot: root, name: "virtual", state: "virtualRoot" },
      { root: deep, workspaceRoot: root, name: "resize", state: "ready" },
      { root: root + "/tools", workspaceRoot: root, name: "tools", state: "ready" },
      { root: root + "/gone", workspaceRoot: root, name: "gone", state: "missing" },
    ],
  });
  refresh();
  mountProject();
  expect(useMcpp.getState().root).toBe("");
  expect(useMcpp.getState().roots).toEqual([deep, "/app/tools"]);
  expect(owner(deep + "/tests/main.cpp")).toBe(deep);
  expect(owner("/app/samples/foo.cpp")).toBeUndefined();
  expect(screen.getByText(/Members · 2/)).toBeTruthy();
  expect(screen.getByText(/Unavailable members/)).toBeTruthy();
  expect(mocks.view).not.toHaveBeenCalled();
  expect(mocks.list).not.toHaveBeenCalled();
  const search = screen.getByLabelText("Search members");
  fireEvent.change(search, { target: { value: "image/resize" } });
  fireEvent.keyDown(search, { key: "Enter" });
  await screen.findByText("score_app");
  expect(mocks.view).toHaveBeenCalledWith(deep, "summary", expect.any(Number));
});

it.each([true, false])(
  "rechecks a lingering missing module once only for a confirmed interface (present: %s)",
  async (provided) => {
    const path = "/app/lib/src/main.cpp";
    const pos = { line: 2, col: 7 };
    mocks.servers.mockResolvedValue({ status: "ok", data: [{ id: 3, name: "mcppls", root: "/app" }] });
    mocks.restart.mockResolvedValue({ status: "ok", data: null });
    mocks.graph.mockResolvedValue({
      status: "ok",
      data: JSON.stringify([
        { role: "import", name: "score", path, pos },
        { role: "module-interface", name: provided ? "score" : "other", path: "/app/lib/src/score.cppm" },
      ]),
    });
    vi.useFakeTimers();
    try {
      setFileDiagnostics(path, "mcppls", [
        {
          range: { start: pos, end: pos },
          code: "module_not_found",
          source: "clang",
          severity: "error",
          message: "Module not found",
        },
      ]);
      notifyBuildCompleted({ kind: "build", system: "mcpp", file: "/app", userInitiated: true });
      await vi.advanceTimersByTimeAsync(5000);
      expect(mocks.graph).toHaveBeenCalledOnce();
      expect(mocks.restart).toHaveBeenCalledTimes(provided ? 2 : 1);
    } finally {
      vi.useRealTimers();
      setFileDiagnostics(path, "mcppls", []);
    }
  },
);

it("keeps profile choices with the member and only probes tools when opening the status popup", async () => {
  setContext("projectOpen", true);
  mocks.profile.mockResolvedValue({ status: "ok", data: null });
  mocks.environment.mockResolvedValue({
    status: "ok",
    data: {
      defaultProfile: "release",
      toolchain: "llvm@22",
      inherited: true,
      host: "example-host",
      installed: ["llvm 22"],
    },
  });
  mocks.tool.mockImplementation((name: string) =>
    Promise.resolve({ status: "ok", data: { path: "/tools/" + name, status: "onPath", version: "1.2.3" } }),
  );
  configs = [config("/app"), config("/app/lib")];
  refresh();
  selectRoot("/app");
  mountProject();
  render(createElement(EnvironmentStatus));
  await screen.findByText("score_app");
  expect(mocks.environment).not.toHaveBeenCalled();
  await act(async () => {
    await executeAction("mcpp.selectProfile", { root: "/app", profile: "dev" });
  });
  expect(mocks.profile).toHaveBeenCalledExactlyOnceWith("/app", "dev");
  expect(useMcppProfiles.getState().values["/app"]).toBe("dev");
  await act(async () => {
    selectRoot("/app/lib");
  });
  expect(screen.getByLabelText("MCPP build profile").textContent).toContain("Project default");
  fireEvent.click(screen.getByLabelText("Build environment"));
  expect(await screen.findByText(/Workspace toolchain/)).toBeTruthy();
  expect(screen.getByText("llvm@22")).toBeTruthy();
  expect(mocks.environment).toHaveBeenCalledWith("/app/lib");
  expect(screen.getByText("/tools/lldb-dap")).toBeTruthy();
  await executeAction("mcpp.selectProfile", { root: "/elsewhere", profile: "release" });
  expect(mocks.profile).toHaveBeenCalledTimes(1);
});

it("shows the inherited declaration and the resolved package source together", async () => {
  mocks.list.mockResolvedValue({
    status: "ok",
    data: [
      {
        section: "dependencies",
        identity: "lib.net",
        workspaceVersion: "2",
        inherited: true,
        resolved: "2.1",
        source: "index+lib@2.1",
        editable: false,
      },
    ],
  });
  mountPackages();
  expect(await screen.findByText(/Inherited from workspace.*Workspace 2.*index\+lib@2.1/)).toBeTruthy();
  expect(screen.getAllByText(/mcpp.lock 2.1/).length).toBeGreaterThan(0);
});

it("offers selectable member options in packages panel even for a single-member virtual root and explains empty workspaces", async () => {
  const root = "/app";
  const only = "/app/apps/demo";
  configs = [];
  useMcppMembers.setState({
    project: root,
    members: [
      { root, workspaceRoot: root, name: "ws", state: "virtualRoot" },
      { root: only, workspaceRoot: root, name: "demo", state: "ready" },
    ],
  });
  refresh();
  mountPackages();
  expect(useMcpp.getState().root).toBe("");
  fireEvent.click(await screen.findByRole("option", { name: /demo/ }));
  expect(useMcpp.getState().root).toBe(only);
  expect((await screen.findAllByText(/mcpp.lock 1.0.1/)).length).toBeGreaterThan(0);

  cleanup();
  useMcppMembers.setState({
    project: root,
    members: [
      { root, workspaceRoot: root, name: "ws", state: "virtualRoot" },
      { root: "/app/broken", workspaceRoot: root, name: "broken", state: "missing" },
    ],
  });
  refresh();
  mountPackages();
  expect(await screen.findByText("No available MCPP members.")).toBeTruthy();
  expect(screen.getByText(/\/app\/broken · Missing mcpp.toml/)).toBeTruthy();
});
