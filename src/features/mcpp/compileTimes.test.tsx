import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useBuilds } from "./builds";
import { refresh, useMcpp } from ".";
import { CompileTimesView } from "./CompileTimesView";
import { compileTimes, readCompileTimes } from "./compileTimes";
import { BuildHeaderTabs, BuildView } from "@/features/build/BuildView";
import { registerBuildViewTab } from "@/workbench/contributions";

const openFile = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  editorService: () => ({ openFile }),
}));

const root = "/app";
const directory = "/app/target/aarch64-macos/build";
const steps = [
  "# mcpp steps v2\t8\tdev",
  "P\tapp\t1\t0\t7\tapp\tv0.1.0 (.)\tproject",
  "S\t1\tsrc/score.cppm",
  "S\t5\tsrc/score.cppm",
  "S\t6\tsrc/main.cpp",
  "O\t0\t1\tobj/score.cppm.ddi",
  "O\t0\t5\tobj/score.m.o",
  "O\t0\t5\tpcm.cache/score.pcm",
  "O\t0\t5\t" + directory + "/pcm.cache/score.pcm",
  "O\t0\t6\tobj/main.o",
  "O\t0\t7\tbin/app",
].join("\n");
const log = [
  "# ninja log v7",
  "1\t502\t100\tobj/main.o\tabc",
  "0\t134\t101\tobj/score.m.o\tdef",
  "0\t134\t101\tpcm.cache/score.pcm\tdef",
  "0\t134\t101\t" + directory + "/pcm.cache/score.pcm\tdef",
  "134\t187\t102\tobj/main.o\ta23",
  "187\t900\t103\tbin/app\tabc",
  "2\t32\t104\tobj/score.cppm.ddi\teff",
  "1\t2\t105\tobj/missing.o\tabc",
  "15\t2\t106\tobj/main.o\ta23",
].join("\n");
const record = {
  origin: root,
  revision: "1",
  status: "ok",
  output: directory,
  directory: directory + "/plans/1",
  packages: [root],
  profile: "dev",
  finishedAt: 42,
};
beforeEach(() => {
  vi.spyOn(commands, "fsCanonicalize").mockImplementation(async (path) => ({ status: "ok", data: path }));
  useBuilds.setState({ members: new Map([[root, record]]) });
  vi.spyOn(commands, "fsReadTexts").mockResolvedValue({ status: "ok", data: [steps, log] });
});
afterEach(() => {
  cleanup();
  useBuilds.setState(useBuilds.getInitialState());
  useMcpp.setState(useMcpp.getInitialState());
  useProject.setState({ project: null });
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("uses the last compile interval per source, skipping scans, links and duplicate PCM outputs", () => {
  expect(compileTimes(root, directory, steps, log)).toEqual([
    { path: "/app/src/score.cppm", module: "score", ms: 134 },
    { path: "/app/src/main.cpp", ms: 53 },
  ]);
});
it.each(["5", "6", "7"])("reads Ninja v%s and Windows paths with spaces", (v) => {
  const windows = "C:/My App";
  const dir = windows + "/target/build";
  expect(
    compileTimes(
      windows,
      dir,
      "# mcpp steps v2\r\nS\t1\tsrc\\main.cpp\r\nO\t0\t1\tobj\\main.obj",
      "# ninja log v" + v + "\r\n0\t100\t17\tC:\\My App\\target\\build\\obj\\main.obj\tcmd\r\n",
    ),
  ).toEqual([{ path: windows + "/src/main.cpp", ms: 100 }]);
});
it("skips unknown formats and paths outside the project", () => {
  expect(compileTimes(root, directory, steps.replace("steps v2", "steps v42"), log)).toEqual([]);
  expect(compileTimes(root, directory, steps, log.replace("log v7", "log v42"))).toEqual([]);
  expect(
    compileTimes(
      root,
      directory,
      steps.replaceAll("src/score.cppm", "../other/score.cppm").replace("src/main.cpp", "/application/main.cpp"),
      log,
    ),
  ).toEqual([]);
});
it("maps duplicate relative sources to their output owner in a shared plan", () => {
  const shared = steps + "\nS\t8\tsrc/main.cpp\nO\t1\t8\tobj/second.o";
  const output = log + "\n0\t99\t1\tobj/second.o\tc";
  const members = ["/app/a", "/app/b"];
  expect(compileTimes("/app/b", directory, shared, output, members)).toEqual([{ path: "/app/b/src/main.cpp", ms: 99 }]);
  expect(compileTimes("/app/a", directory, shared, output, members).map((t) => t.ms)).toEqual([134, 53]);
});
it.each(["running", "failed", "cancelled"])("does not read times for a %s build", async (status) => {
  expect(await readCompileTimes(root, new AbortController().signal, { ...record, status })).toEqual([]);
  expect(commands.fsReadTexts).not.toHaveBeenCalled();
});
it("does not follow a redirected build log", async () => {
  vi.mocked(commands.fsCanonicalize).mockImplementation(async (path) => ({
    status: "ok",
    data: path.endsWith(".ninja_log") ? "/outside/file" : path,
  }));
  expect(await readCompileTimes(root, new AbortController().signal, record)).toEqual([]);
  expect(commands.fsReadTexts).not.toHaveBeenCalled();
});
it("reads only the two files on view load, opens source and refreshes when records disappear", async () => {
  useProject.setState({ project: { root, trusted: true } as never });
  useMcpp.setState({ root, roots: [root] });
  render(<CompileTimesView />);
  await screen.findByText("134 ms");
  expect(commands.fsReadTexts).toHaveBeenCalledWith([
    record.directory + "/steps.tsv",
    record.directory + "/.ninja_log",
  ]);
  expect(screen.getByText("53 ms")).toBeTruthy();
  fireEvent.click(screen.getByText("src/score.cppm"));
  await waitFor(() => expect(openFile).toHaveBeenCalledWith("/app/src/score.cppm", { focus: true }));
  vi.mocked(commands.fsReadTexts).mockResolvedValue({ status: "ok", data: [steps, null] });
  refresh();
  await screen.findByText("Compile times appear after a successful build.");
  expect(screen.queryByText("134 ms")).toBeNull();
});

it("integrates compile times into the Build tool window tabs", async () => {
  useProject.setState({ project: { root, trusted: true } as never });
  useMcpp.setState({ root, roots: [root] });
  const off = registerBuildViewTab({
    id: "mcpp-compile-times",
    label: "Compile times",
    order: 10,
    component: CompileTimesView,
  });
  try {
    render(
      <>
        <BuildHeaderTabs />
        <BuildView />
      </>,
    );
    expect(screen.getByText("Build Output")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Compile times" }));
    await screen.findByText("134 ms");
  } finally {
    off();
  }
});
