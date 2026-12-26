import { afterEach, beforeEach, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  runConfigs: vi.fn(),
  runTemplates: vi.fn(),
  mcppTestPrograms: vi.fn(),
  cancelRequest: vi.fn(async () => {}),
}));
vi.mock("@/platform/ipc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/ipc")>()),
  isTauri: () => true,
  commands: ipc,
}));

import type { RunConfig } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { loadConfigs, loadMcppTests, loadMcppTestsForFile, resetRuns, useRun, selectConfig } from "./store";

const cfg = (id: string): RunConfig => ({
  id,
  name: id,
  kind: "shell",
  command: "echo",
  args: [id],
  cwd: null,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
});

beforeEach(() => {
  resetRuns();
  localStorage.clear();
  useProject.setState({ project: { root: "/p", trusted: true } as never });
  ipc.mcppTestPrograms.mockReset();
  ipc.runTemplates.mockResolvedValue({ status: "ok", data: [] });
});

afterEach(() => {
  resetRuns();
  vi.clearAllMocks();
});

it("drops stale out-of-order loadConfigs responses", async () => {
  let resolveFirst!: (v: unknown) => void;
  ipc.runConfigs
    .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
    .mockResolvedValueOnce({ status: "ok", data: [cfg("newer")] });

  const first = loadConfigs();
  const second = loadConfigs();
  await second;
  expect(useRun.getState().configs.map((c) => c.id)).toEqual(["newer"]);

  resolveFirst({ status: "ok", data: [cfg("stale")] });
  await first;
  expect(useRun.getState().configs.map((c) => c.id)).toEqual(["newer"]);
});

const member = (name: string): RunConfig => ({
  ...cfg("mcpp:test:" + name),
  kind: "mcpp",
  command: "mcpp",
  args: ["test"],
  cwd: "/p/" + name,
  isTest: true,
  params: { mcppRoot: "/p/" + name, mcppAction: "test", mcppWorkspace: "/p" },
});
const program = (base: RunConfig): RunConfig => ({
  ...base,
  id: base.id + ":program:network",
  args: ["test", "network"],
  params: { ...base.params, mcppTest: "network", mcppFiles: JSON.stringify([base.cwd + "/tests/a.cpp"]) },
});

it("returns static MCPP actions before listing tests and coalesces requests per member", async () => {
  const a = member("a"),
    b = member("b");
  const saved = {
    ...program(b),
    id: "saved",
    detected: false,
    params: { ...program(b).params, mcppFiles: '["stale"]' },
  };
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [a, b, saved] });
  await loadConfigs();
  await loadMcppTestsForFile("/p/a/src/main.cpp");
  expect(ipc.mcppTestPrograms).not.toHaveBeenCalled();
  expect(useRun.getState().configs[2]?.params?.mcppFiles).toBeUndefined();
  let finish!: (v: unknown) => void;
  ipc.mcppTestPrograms
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          finish = r;
        }),
    )
    .mockResolvedValueOnce({ status: "ok", data: [program(b)] });
  const first = loadMcppTestsForFile("/p/a/tests/a.cpp");
  const same = loadMcppTests("/p/a");
  await loadMcppTestsForFile("/p/b/tests/a.cpp");
  expect(ipc.mcppTestPrograms.mock.calls.map(([c]) => c.cwd)).toEqual(["/p/a", "/p/b"]);
  expect(useRun.getState().configs.find((c) => c.id === "saved")?.params?.mcppFiles).toBe(program(b).params?.mcppFiles);
  finish({ status: "ok", data: [program(a)] });
  await Promise.all([first, same]);
  expect(useRun.getState().configs.filter((c) => c.detected && c.params?.mcppTest)).toHaveLength(2);
});

it("restores a previously selected MCPP program but never overwrites a newer selection", async () => {
  const a = member("a"),
    b = member("b");
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [a, b] });
  selectConfig(program(a).id);
  ipc.mcppTestPrograms.mockResolvedValueOnce({ status: "ok", data: [program(a)] });
  await loadConfigs();
  await vi.waitFor(() => expect(useRun.getState().selectedId).toBe(program(a).id));
  let finish!: (v: unknown) => void;
  ipc.mcppTestPrograms.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  await loadConfigs();
  selectConfig(b.id);
  finish({ status: "ok", data: [program(a)] });
  await loadMcppTests("/p/a");
  expect(useRun.getState().selectedId).toBe(b.id);
});

it("forgets cancelled listings, ignores stale results and retries a failed member", async () => {
  const a = member("a");
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [a] });
  await loadConfigs();
  let finish!: (v: unknown) => void;
  ipc.mcppTestPrograms.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  const late = loadMcppTests("/p/a");
  resetRuns();
  expect(ipc.cancelRequest).toHaveBeenCalledWith(ipc.mcppTestPrograms.mock.calls[0]![1]);
  await loadConfigs();
  finish({ status: "ok", data: [program(a)] });
  await late;
  expect(useRun.getState().configs).toEqual([a]);
  ipc.mcppTestPrograms.mockRejectedValueOnce(new Error("failed"));
  await expect(loadMcppTests("/p/a")).rejects.toThrow("failed");
  ipc.mcppTestPrograms.mockResolvedValueOnce({ status: "ok", data: [program(a)] });
  await loadMcppTests("/p/a");
  expect(useRun.getState().configs).toEqual([a, program(a)]);
});
