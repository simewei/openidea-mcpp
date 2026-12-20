import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setContext } from "@/platform/context";
import { executeAction, getAction } from "@/platform/actions";
import type { RunConfig } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import {
  menuGroupItems,
  notifications,
  provideRunConfigurationChecks,
  provideNotificationService,
} from "@/workbench/contributions";
import type { PickItemsOptions } from "@/workbench/inputDialogs";
import { activate } from ".";

const mocks = vi.hoisted(() => ({
  graph: vi.fn(),
  openFile: vi.fn(),
  search: vi.fn(),
  add: vi.fn(),
  cancel: vi.fn(),
  pick: vi.fn(),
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
      mcppModuleGraph: mocks.graph,
      mcppLibrarySearch: mocks.search,
      mcppLibraryAdd: mocks.add,
      cancelRequest: mocks.cancel,
    },
  };
});
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  editorService: () => ({ openFile: mocks.openFile }),
}));
vi.mock("@/workbench/inputDialogs", () => ({ pickItems: mocks.pick }));
vi.mock("@/workbench/messages", () => ({ confirm: mocks.confirm }));
vi.mock("@/editor/api", async (original) => ({
  ...(await original<typeof import("@/editor/api")>()),
  activeEditor: () => ({ ctx: { doc: 29, path: "/app/lib/src/main.cpp", language: "cpp" } }),
  openEditorPaths: () => ["/app/mcpp.toml"],
  attachDocument: () => Promise.resolve({ dirty: mocks.dirty, release: mocks.release }),
}));

const originalNotifications = notifications();
const id = "mcpp.addLibrary";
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
  provideNotificationService({ notify: mocks.notify });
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
    data: [{ identity: "mcpplibs.mtest", description: "Library", versions: ["2", "1"] }],
  });
  mocks.add.mockResolvedValue({ status: "ok", data: null });
  mocks.cancel.mockResolvedValue(undefined);
  mocks.confirm.mockResolvedValue(true);
  mocks.pick.mockImplementation(async (options: PickItemsOptions) => {
    const items = options.fetch ? await options.fetch(" mtest ", new AbortController().signal) : options.items;
    return [items.at(-1)?.key];
  });
  dispose = activate();
});
afterEach(() => {
  setContext("editorLangId", null);
  setContext("projectOpen", false);
  dispose();
  provideRunConfigurationChecks(undefined);
  provideNotificationService(originalNotifications);
  useProject.setState({ project: null });
});

it("only offers the action for trusted MCPP projects", () => {
  expect(getAction(id)).toBeDefined();
  project(false);
  expect(getAction(id)).toBeUndefined();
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

it("deduplicates roots and confirms the selected version and member manifest", async () => {
  configs = [config("/app"), config("/app"), config("/app/lib")];
  refresh();
  expect(menuGroupItems("projectView", { paths: ["/app/lib/mcpp.toml"] })).toContainEqual(
    expect.objectContaining({ action: id, arg: "/app/lib" }),
  );
  await executeAction(id);
  expect(mocks.pick.mock.calls[0]?.[0].items).toHaveLength(2);
  expect(mocks.search).toHaveBeenCalledWith("/app/lib", "mtest", expect.any(Number));
  expect(mocks.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ message: "Add mcpplibs.mtest 1 to /app/lib/mcpp.toml?" }),
  );
  expect(mocks.add).toHaveBeenCalledWith("/app/lib", "mcpplibs.mtest", "1", expect.any(Number));
  expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ level: "info" }));
});

it("does not change an unsaved manifest or an unconfirmed project", async () => {
  mocks.dirty.mockReturnValue(true);
  await executeAction(id);
  expect(mocks.release).toHaveBeenCalledOnce();
  expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ level: "warning" }));
  mocks.confirm.mockResolvedValue(false);
  await executeAction(id);
  expect(mocks.add).not.toHaveBeenCalled();
});

it("cancels superseded searches and never writes after a trust change", async () => {
  mocks.pick.mockImplementationOnce(async (options: PickItemsOptions) => {
    const controller = new AbortController();
    const results = options.fetch!("mtest", controller.signal);
    controller.abort();
    expect(await results).toEqual([]);
    project(false);
    return null;
  });
  await executeAction(id);
  expect(mocks.cancel).toHaveBeenCalledExactlyOnceWith(mocks.search.mock.calls[0]?.[2]);
  expect(mocks.add).not.toHaveBeenCalled();
});

it("reports add errors and leaves the action usable", async () => {
  mocks.add.mockRejectedValueOnce(new Error("read only"));
  await executeAction(id);
  expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ level: "error", body: "read only" }));
  await executeAction(id);
  expect(mocks.add).toHaveBeenCalledTimes(2);
});

it("navigates to a selected MCPP importer in the active member", async () => {
  setContext("editorLangId", "cpp");
  setContext("projectOpen", true);
  configs = [config("/app"), config("/app/lib")];
  refresh();
  const pos = { line: 5, col: 7 };
  const path = "/app/lib/tests/check.cpp";
  mocks.graph.mockResolvedValue({
    status: "ok",
    data: JSON.stringify([
      { name: "score", role: "module-interface", path: "/app/lib/src/score.cppm" },
      { name: "score", role: "import", path, pos },
    ]),
  });
  await executeAction("mcpp.moduleGraph");
  expect(mocks.graph).toHaveBeenCalledWith(expect.any(Number), 29);
  expect(mocks.pick.mock.calls[0]?.[0].items).toMatchObject([
    { label: "score · Module interface", description: "src/score.cppm" },
    { label: "score · Imported by", description: "tests/check.cpp:6" },
  ]);
  expect(mocks.openFile).toHaveBeenCalledWith(path, { selection: pos, focus: true });
});

it("cancels MCPP graph queries when the project loses trust", async () => {
  setContext("editorLangId", "cpp");
  setContext("projectOpen", true);
  mocks.graph.mockImplementation(async () => {
    project(false);
    return { status: "ok", data: "[]" };
  });
  await executeAction("mcpp.moduleGraph");
  expect(mocks.cancel).toHaveBeenCalledWith(mocks.graph.mock.calls[0]?.[0]);
  expect(mocks.pick).not.toHaveBeenCalled();
});
