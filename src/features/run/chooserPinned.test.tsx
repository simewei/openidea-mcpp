import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const ipc = vi.hoisted(() => ({ runConfigs: vi.fn(), mcppSelectBuildSystem: vi.fn() }));
vi.mock("@/platform/ipc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/ipc")>()),
  isTauri: () => true,
  commands: ipc,
}));

import type { RunConfig } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { executeAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { MessagesHost } from "@/workbench/messages";
import { registerBuildSystemChooser } from "./buildSystem";
import { cmakeConfigName } from "./cmake";
import { buildRows, ConfigChooserOverlay } from "./ConfigChooser";
import {
  CURRENT_FILE,
  loadConfigs,
  resetRuns,
  selectConfig,
  toggleAllConfigurations,
  togglePinned,
  useRun,
} from "./store";

const config = (id: string, kind = "npm"): RunConfig => ({
  id,
  name: id,
  kind,
  command: "run",
  args: [],
  cwd: null,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
});
const configs = [config("build"), config("serve"), config("App", "application")];

beforeEach(() => {
  resetRuns();
  localStorage.clear();
  useProject.setState({ project: { root: "/pinned" } as never });
  ipc.runConfigs.mockImplementation(async () => ({ status: "ok", data: configs }));
});
afterEach(() => {
  cleanup();
  useProject.setState({ project: null });
});

const names = (rows: ReturnType<typeof buildRows>) =>
  rows.map((r) =>
    r.type === "section"
      ? r.label
        ? `[${r.label}]`
        : "---"
      : r.type === "config"
        ? cmakeConfigName(r.config)
        : r.type === "all"
          ? `all ${r.count}${r.expanded ? " v" : " >"}`
          : r.type,
  );

it("offers the MCPP or CMake choice once per root, then lets the user switch explicitly", async () => {
  const buildSystemRoot = "/pinned/score";
  const mcpp = {
    ...config("mcpp:run", "mcpp"),
    params: { mcppRoot: buildSystemRoot, mcppAction: "run", buildSystemRoot, buildSystemChoice: "ask" },
  };
  const cmake = {
    ...config("cmake:app", "cmake-application"),
    params: { buildSystemRoot, buildSystemChoice: "cmake" },
  };
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [mcpp] });
  ipc.mcppSelectBuildSystem.mockResolvedValue({ status: "ok", data: null });
  setContext("projectOpen", true);
  const dispose = registerBuildSystemChooser();
  try {
    render(<MessagesHost />);
    await act(async () => loadConfigs());
    expect(screen.getByRole("dialog")).toHaveTextContent(buildSystemRoot);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    await act(async () => loadConfigs());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(ipc.mcppSelectBuildSystem).not.toHaveBeenCalled();

    const saved = { ...mcpp, detected: false, params: { ...mcpp.params, buildSystemChoice: "cmake" } };
    ipc.runConfigs.mockResolvedValue({ status: "ok", data: [cmake, saved] });
    act(() => void executeAction("run.chooseBuildSystem"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Use CMake" })));
    expect(ipc.mcppSelectBuildSystem).toHaveBeenCalledWith(buildSystemRoot, "cmake");
    expect(useRun.getState().selectedId).toBe(cmake.id);
    expect(useRun.getState().configs).toContainEqual(saved);
    expect(screen.queryByRole("dialog")).toBeNull();
  } finally {
    dispose();
    setContext("projectOpen", false);
  }
});

it("keeps the chosen MCPP program across reloads and returns to Current File if removed", async () => {
  const program = (name: string) => ({
    ...config("mcpp:run:" + name, "mcpp"),
    name,
    params: { mcppRoot: "/pinned", mcppAction: "run", mcppBin: name },
  });
  const a = program("alpha");
  const b = program("beta");
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [a, b] });
  await loadConfigs();
  expect(useRun.getState().selectedId).toBe(CURRENT_FILE);
  expect(names(buildRows(useRun.getState().configs, ""))).toContain("beta");
  selectConfig(b.id);
  resetRuns();
  await loadConfigs();
  expect(useRun.getState().selectedId).toBe(b.id);
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [a] });
  await loadConfigs();
  expect(useRun.getState().selectedId).toBe(CURRENT_FILE);
});

it("discards a stale single-file launch inside MCPP and preserves manual configurations", async () => {
  const mcpp = { ...config("mcpp:run", "mcpp"), params: { mcppRoot: "/pinned", mcppAction: "run" } };
  const temp = config("context:file:src/main.cpp", "cc");
  const manual = { ...config("manual", "cc"), detected: false };
  localStorage.setItem("openidea.run.temporary.v2:/pinned", JSON.stringify([temp]));
  useRun.setState({ selectedId: temp.id });
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [manual, mcpp] });
  await loadConfigs();
  expect(useRun.getState().configs).toEqual([manual, mcpp]);
  expect(useRun.getState().selectedId).toBe(mcpp.id);
});

it("lists pinned configurations first, in pin order, and not again in their group", () => {
  expect(names(buildRows(configs, "", null, [], ["serve", "App", "gone"]))).toEqual([
    "[Pinned]",
    "serve",
    "App",
    "[npm]",
    "build",
    "---",
    "current",
    "---",
    "edit",
  ]);
  // A search keeps the pinned matches on top.
  expect(names(buildRows(configs, "s", null, [], ["serve"]))).toEqual(["[Pinned]", "serve", "---", "edit"]);
});

it("keeps the current selection and a manual choice when an Android configuration is loaded", async () => {
  await loadConfigs();
  expect(useRun.getState().selectedId).toBe("serve");
  const android = { ...config("app", "android"), detected: false, params: { module: ":app" } };
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [...configs, android] });
  await loadConfigs();
  expect(useRun.getState().configs).toEqual([...configs, android]);
  expect(useRun.getState().selectedId).toBe("serve");
  selectConfig("App");
  await loadConfigs();
  expect(useRun.getState().selectedId).toBe("App");
  expect(useRun.getState().configs).toEqual([...configs, android]);
});

it("keeps the selection the IDE made when a better configuration of another kind appears", async () => {
  await loadConfigs();
  expect(useRun.getState().selectedId).toBe("serve");
  ipc.runConfigs.mockImplementation(async () => ({ status: "ok", data: [...configs, config("boot", "spring-boot")] }));
  await loadConfigs();
  expect(useRun.getState().selectedId).toBe("serve");
});

it("does not inject Unity or Android configurations when reloading a project with Unity metadata", async () => {
  useProject.setState({ project: { root: "/pinned", unity: {} } as never });
  await loadConfigs();
  expect(useRun.getState().configs).toEqual(configs);
  expect(useRun.getState().selectedId).toBe("serve");
  await loadConfigs();
  expect(useRun.getState().configs).toEqual(configs);
  expect(useRun.getState().selectedId).toBe("serve");
});

it("keeps a saved program named unity-editor without injecting an attach configuration", async () => {
  useProject.setState({ project: { root: "/pinned", unity: {} } as never });
  const program = { ...config("unity-editor", "program"), detected: false, command: "./app", args: ["--verbose"] };
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [program] });
  await loadConfigs();
  expect(useRun.getState().configs).toEqual([program]);
  expect(useRun.getState().selectedId).toBe(program.id);
});

it("retains a saved Unity configuration and selected configuration", async () => {
  useProject.setState({ project: { root: "/pinned", unity: {} } as never });
  const unity = { ...config("my-unity", "unity-editor"), detected: false };
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [...configs, unity] });
  useRun.setState({ selectedId: "serve" });
  await loadConfigs();
  expect(useRun.getState().configs).toEqual([...configs, unity]);
  expect(useRun.getState().selectedId).toBe("serve");
});

it("keeps pins per project across reloads", async () => {
  await loadConfigs();
  togglePinned("serve");
  togglePinned("build");
  resetRuns();
  await loadConfigs();
  expect(useRun.getState().pinned).toEqual(["serve", "build"]);
  togglePinned("serve");
  expect(useRun.getState().pinned).toEqual(["build"]);
  useProject.setState({ project: { root: "/other" } as never });
  resetRuns();
  await loadConfigs();
  expect(useRun.getState().pinned).toEqual([]);
});

it("pins and unpins from the row's actions menu", async () => {
  await loadConfigs();
  useRun.setState({ chooserOpen: true });
  render(<ConfigChooserOverlay />);
  fireEvent.pointerMove(screen.getByRole("option", { name: /^build/ }));
  fireEvent.click(screen.getByRole("button", { name: "More Actions" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Pin" }));
  expect(useRun.getState().pinned).toEqual(["build"]);
  expect(useRun.getState().chooserOpen).toBe(true);
  expect(screen.getByText("Pinned")).toBeInTheDocument();
  fireEvent.pointerMove(screen.getByRole("option", { name: /^build/ }));
  fireEvent.click(screen.getByRole("button", { name: "More Actions" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Unpin" }));
  expect(useRun.getState().pinned).toEqual([]);
});

it("offers the configuration's executors, Edit and Delete in its actions menu, also on →", async () => {
  await loadConfigs();
  useRun.setState({ chooserOpen: true });
  render(<ConfigChooserOverlay />);
  fireEvent.pointerMove(screen.getByRole("option", { name: /^serve/ }));
  fireEvent.keyDown(screen.getByLabelText("Search configurations"), { key: "ArrowRight" });
  const items = screen.getAllByRole("menuitem").map((el) => el.textContent);
  expect(items).toEqual(["Run", "Debug", "Edit…", "Pin", "Delete"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Edit…" }));
  expect(useRun.getState().chooserOpen).toBe(false);
  expect(useRun.getState().selectedId).toBe("serve");
});

const many = ["a", "b", "c", "d", "e", "f"].map((id) => config(id));

it("folds the other configurations under All Configurations once some are pinned or recent", () => {
  // Fewer than five configurations: no folding.
  expect(names(buildRows(configs, "", null, [], [], ["serve"]))).toEqual([
    "[Recent]",
    "serve",
    "[npm]",
    "build",
    "[Application]",
    "App",
    "---",
    "current",
    "---",
    "edit",
  ]);
  // Nothing pinned or recent: everything stays listed.
  expect(names(buildRows(many, ""))[0]).toBe("[npm]");
  expect(names(buildRows(many, "", null, [], ["b"], ["d"]))).toEqual([
    "[Pinned]",
    "b",
    "[Recent]",
    "d",
    "all 6 >",
    "---",
    "current",
    "---",
    "edit",
  ]);
  // Expanded, it lists every configuration by type, the pinned and recent ones included.
  expect(names(buildRows(many, "", null, [], ["b"], ["d"], true))).toEqual([
    "[Pinned]",
    "b",
    "[Recent]",
    "d",
    "all 6 v",
    "[npm]",
    "a",
    "b",
    "c",
    "d",
    "e",
    "f",
    "---",
    "current",
    "---",
    "edit",
  ]);
  // A search finds the folded ones, once each.
  expect(names(buildRows(many, "e", null, [], ["b"], ["d"]))).toEqual(["[npm]", "e", "---", "current", "---", "edit"]);
});

it("folds a collapsed group's configurations under its header, a search still finds them", () => {
  expect(names(buildRows(many, "", null, [], [], [], true, ["kind:npm"]))).toEqual([
    "[npm]",
    "---",
    "current",
    "---",
    "edit",
  ]);
  expect(names(buildRows(many, "e", null, [], [], [], false, ["kind:npm"]))).toEqual([
    "[npm]",
    "e",
    "---",
    "current",
    "---",
    "edit",
  ]);
});

it("collapses a labelled group from its header and remembers it per project", async () => {
  ipc.runConfigs.mockImplementation(async () => ({ status: "ok", data: many }));
  await loadConfigs();
  togglePinned("a");
  useRun.setState({ chooserOpen: true, allExpanded: true });
  render(<ConfigChooserOverlay />);
  expect(screen.getByRole("option", { name: /^b$/ })).toBeInTheDocument();
  // The group header is a real button (keyboard-togglable) with an expanded state.
  const header = screen.getByRole("button", { name: /^npm/ });
  expect(header).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(header);
  expect(useRun.getState().collapsedGroups).toEqual(["kind:npm"]);
  expect(screen.queryByRole("option", { name: /^b$/ })).not.toBeInTheDocument();
  cleanup();
  resetRuns();
  await loadConfigs();
  expect(useRun.getState().collapsedGroups).toEqual(["kind:npm"]);
  // A search ignores the folding and still lists the group's matches.
  useRun.setState({ chooserOpen: true, allExpanded: true });
  render(<ConfigChooserOverlay />);
  fireEvent.change(screen.getByLabelText("Search configurations"), { target: { value: "b" } });
  expect(screen.getByRole("option", { name: /^b$/ })).toBeInTheDocument();
  // Unfolding restores the configurations and forgets the fold.
  fireEvent.change(screen.getByLabelText("Search configurations"), { target: { value: "" } });
  fireEvent.click(screen.getByText("npm"));
  expect(useRun.getState().collapsedGroups).toEqual([]);
  expect(screen.getByRole("option", { name: /^b$/ })).toBeInTheDocument();
});

it("expands All Configurations in place and remembers it per project", async () => {
  ipc.runConfigs.mockImplementation(async () => ({ status: "ok", data: many }));
  await loadConfigs();
  togglePinned("a");
  useRun.setState({ chooserOpen: true });
  render(<ConfigChooserOverlay />);
  expect(screen.queryByRole("option", { name: /^c/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("option", { name: /^All Configurations/ }));
  expect(useRun.getState().chooserOpen).toBe(true);
  expect(screen.getByRole("option", { name: /^c/ })).toBeInTheDocument();
  cleanup();
  resetRuns();
  await loadConfigs();
  expect(useRun.getState().allExpanded).toBe(true);
  useProject.setState({ project: { root: "/other" } as never });
  resetRuns();
  await loadConfigs();
  expect(useRun.getState().allExpanded).toBe(false);
});

it("shows one row per CMake target and restores the runnable counterpart of an old build selection", async () => {
  const prefix = "cmake:profile";
  const app = { ...config(`${prefix}:target:app`, "cmake-application"), name: "app" };
  const appBuild = {
    ...config(`${app.id}:build`, "cmake"),
    name: "Build app",
    args: ["--build", "build", "--target", "app"],
    params: { cmakeTargetKind: "EXECUTABLE" },
  };
  const projectBuild = { ...appBuild, id: `${prefix}:build`, params: {}, name: "CMake Build" };
  const library = {
    ...appBuild,
    id: `${prefix}:target:core:build`,
    name: "Build core",
    args: ["--build", "build", "--target", "core"],
    params: { cmakeTargetKind: "STATIC_LIBRARY" },
  };
  const ctest = { ...config(`${prefix}:test`, "cmake"), name: "CTest", isTest: true, testRunner: "ctest" };
  const tests = { ...app, id: `${prefix}:target:tests`, name: "tests", isTest: true };
  const testBuild = { ...appBuild, id: `${tests.id}:build`, name: "Build tests" };
  const utility = {
    ...appBuild,
    id: `${prefix}:target:format:build`,
    name: "format",
    params: { cmakeTargetKind: "UTILITY" },
  };
  const cmake = [projectBuild, ctest, appBuild, app, library, testBuild, tests, utility];
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: cmake });
  localStorage.setItem("openidea.run.recent:/pinned", JSON.stringify([appBuild.id, app.id]));
  useRun.setState({ selectedId: appBuild.id });
  await loadConfigs();
  const { selectedId, recent, allExpanded } = useRun.getState();
  expect(selectedId).toBe(app.id);
  expect(recent).toEqual([app.id]);
  expect(allExpanded).toBe(true);
  expect(names(buildRows(cmake, "", app, [], [], recent, allExpanded))).toEqual([
    "[Recent Configurations]",
    "app",
    "---",
    "all 5 v",
    "format",
    "app",
    "core",
    "---",
    "All CTest",
    "---",
    "tests",
    "---",
    "edit",
  ]);
  expect(names(buildRows(cmake, "app", app, [], [], recent))).toEqual([
    "[Recent Configurations]",
    "app",
    "---",
    "edit",
  ]);
  expect(names(buildRows(cmake, "CMake Build"))).toEqual(["edit"]);
  toggleAllConfigurations();
  await loadConfigs();
  expect(useRun.getState().allExpanded).toBe(false);
});

it("lists the configurations started last after the pinned ones, newest first", () => {
  expect(names(buildRows(configs, "", null, [], ["serve"], ["App", "serve", "build"]))).toEqual([
    "[Pinned]",
    "serve",
    "[Recent]",
    "App",
    "build",
    "---",
    "current",
    "---",
    "edit",
  ]);
});

it("marks a configuration recent when a run or debug session starts", async () => {
  const { markRecent, trackRecentConfigurations, MAX_RECENT } = await import("./store");
  const { useDebugRunSessions } = await import("@/workbench/contributions");
  await loadConfigs();
  const off = trackRecentConfigurations();
  const session = (id: string, startedAt: number) =>
    ({ id: `s-${id}`, config: config(id), runId: null, status: "running", startedAt }) as never;
  useRun.setState({ sessions: [session("build", 1)] });
  useDebugRunSessions.setState({
    sessions: [
      {
        id: 1,
        configId: "App",
        name: "App",
        startedAt: 2,
        paused: false,
        rerun: null,
        stop: () => {},
        resume: () => {},
      },
    ],
  });
  expect(useRun.getState().recent).toEqual(["App", "build"]);
  // A rerun reuses the session with a new start time.
  useRun.setState({ sessions: [session("build", 3)] });
  expect(useRun.getState().recent).toEqual(["build", "App"]);
  off();
  useDebugRunSessions.setState({ sessions: [] });
  for (let i = 0; i < MAX_RECENT + 2; i++) markRecent(`c${i}`);
  expect(useRun.getState().recent).toHaveLength(MAX_RECENT);
  resetRuns();
  await loadConfigs();
  expect(useRun.getState().recent[0]).toBe(`c${MAX_RECENT + 1}`);
});

it("keeps row keys unique when a configuration's id equals its type", () => {
  const same = [config("phpunit", "phpunit"), config("other", "phpunit"), config("serve")];
  for (const rows of [
    buildRows(same, ""),
    buildRows(same, "", null, [], ["serve"], [], true),
    buildRows([...same, config("a"), config("b"), config("c"), config("d")], "", null, [], ["serve"], [], true),
  ]) {
    const keys = rows.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  }
});

it("keeps one workspace member visible and searches the full list", () => {
  const actions = Array.from({ length: 386 }, (_, i) => ({
    ...config("member-" + i, "mcpp"),
    params: { mcppWorkspace: "/ws", mcppRoot: "/ws/" + i, mcppAction: "test" },
  }));
  const shown = buildRows(actions, "", null, [], [], [], false, [], "/ws/385");
  expect(shown.filter((r) => r.type === "config").map((r) => r.config.id)).toEqual(["member-385"]);
  expect(shown.some((r) => r.type === "all")).toBe(true);
  expect(names(buildRows(actions, "member-312"))).toContain("member-312");
});
