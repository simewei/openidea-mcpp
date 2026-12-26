import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commands, emitLocalIdeEvent, type McppBuildRecord } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useMcppMembers } from "@/platform/mcppWorkspace";
import { useBuilds, watchBuilds } from "./builds";

const ws = "/ws",
  a = ws + "/a",
  b = ws + "/b";
const record = (status: string, packages: (string | null)[], time: number): McppBuildRecord => ({
  status,
  packages,
  finishedAt: status === "running" ? null : time,
  profile: "dev",
  revision: status + time,
  output: ws + "/target/native",
  directory: ws + "/target/native/plans/one",
});
const done = vi.fn();
const manifest = vi.fn();
let watch: ReturnType<typeof watchBuilds>;
const step = () => vi.advanceTimersByTimeAsync(160);
beforeEach(() => {
  vi.useFakeTimers();
  useProject.setState({ project: { root: ws, trusted: true } as never });
  useMcppMembers.setState({
    project: ws,
    members: [ws, a, b].map((root) => ({
      root,
      workspaceRoot: ws,
      name: root,
      state: root === ws ? "virtualRoot" : "ready",
    })),
  });
  vi.spyOn(commands, "mcppBuildResult").mockResolvedValue({ status: "ok", data: null });
  watch = watchBuilds(() => "", done, manifest);
});
afterEach(() => {
  watch.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  useProject.setState({ project: null });
  useMcppMembers.setState(useMcppMembers.getInitialState());
});
it("merges job, service and excluded-directory signals, preserving other members", async () => {
  const spy = vi.mocked(commands.mcppBuildResult);
  spy.mockResolvedValueOnce({ status: "ok", data: record("running", [a], 1) });
  await step();
  expect(spy).toHaveBeenCalledExactlyOnceWith(ws, "");
  expect(done).not.toHaveBeenCalled();
  expect(useBuilds.getState().members.get(a)?.status).toBe("running");
  const ok = record("ok", [a, null, "/other"], 2);
  spy.mockResolvedValue({ status: "ok", data: ok });
  watch.check();
  emitLocalIdeEvent({ type: "mcppChanged", root: ws, kind: "result" });
  emitLocalIdeEvent({ type: "excludedDirsChanged", dirs: [ws + "/target/native", ws + "/target"] });
  await step();
  expect(spy).toHaveBeenCalledTimes(2);
  expect(done).toHaveBeenCalledExactlyOnceWith([a], true);
  window.dispatchEvent(new Event("focus"));
  await step();
  expect(done).toHaveBeenCalledTimes(1);
  spy.mockResolvedValue({ status: "ok", data: record("failed", [b], 3) });
  await vi.advanceTimersByTimeAsync(3100);
  expect(done).toHaveBeenLastCalledWith([b], false);
  expect(useBuilds.getState().changes.get(a)?.modules).toBe(1);
  expect(useBuilds.getState().members.get(a)?.revision).toBe(ok.revision);
  spy.mockResolvedValue({ status: "ok", data: record("", [], 4) });
  emitLocalIdeEvent({ type: "fsChanged", created: [], modified: [], removed: [ws + "/target"] });
  await step();
  expect(useBuilds.getState().members.size).toBe(0);
});
it("keeps an unassigned result at workspace level and ignores unknown roots", async () => {
  vi.mocked(commands.mcppBuildResult).mockResolvedValue({ status: "ok", data: record("ok", [null], 2) });
  emitLocalIdeEvent({ type: "mcppChanged", root: "/other", kind: "result" });
  emitLocalIdeEvent({ type: "mcppChanged", root: a, kind: "manifest" });
  await step();
  expect(manifest).toHaveBeenCalledExactlyOnceWith(a);
  expect(commands.mcppBuildResult).toHaveBeenCalledTimes(1);
  expect(useBuilds.getState().latest.get(ws)?.status).toBe("ok");
  expect(done).not.toHaveBeenCalled();
});
it("drops late results after the project is closed", async () => {
  let resolve!: (v: { status: "ok"; data: McppBuildRecord }) => void;
  vi.mocked(commands.mcppBuildResult).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await step();
  watch.dispose();
  resolve({ status: "ok", data: record("ok", [b], 2) });
  await step();
  expect(done).not.toHaveBeenCalled();
  expect(useBuilds.getState().members.size).toBe(0);
});
it("does not read output from restricted projects", async () => {
  useProject.setState({ project: { root: ws, trusted: false } as never });
  await step();
  expect(commands.mcppBuildResult).not.toHaveBeenCalled();
});
