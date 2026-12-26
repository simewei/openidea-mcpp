import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useMcpp } from ".";
import { Panel } from "./Panel";
import { compileTimes, readCompileTimes } from "./compileTimes";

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
const pointer = (result: string, kindVersion = 1) =>
  JSON.stringify({ kind: "mcpp.last-result", kindVersion, schemaVersion: 1, data: { result, status: "ok" } });
beforeEach(() => {
  vi.spyOn(commands, "fsCanonicalize").mockImplementation(async (path) => ({ status: "ok", data: path }));
  vi.spyOn(commands, "fsReadText").mockResolvedValue({ status: "ok", data: pointer(directory + "/result.json") });
  vi.spyOn(commands, "fsReadTexts").mockResolvedValue({ status: "ok", data: [steps, log] });
});
afterEach(() => {
  cleanup();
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
it.each([
  "{}",
  pointer("/app/target-old/result.json"),
  pointer("/app/target/../../other/result.json"),
  pointer("/app/target/p/log.json"),
  pointer(directory + "/result.json", 2),
])("does not read a foreign or invalid result directory %s", async (data) => {
  vi.mocked(commands.fsReadText).mockResolvedValue({ status: "ok", data });
  expect(await readCompileTimes(root, new AbortController().signal)).toEqual([]);
  expect(commands.fsReadTexts).not.toHaveBeenCalled();
});
it("does not follow a redirected build log", async () => {
  vi.mocked(commands.fsCanonicalize).mockImplementation(async (path) => ({
    status: "ok",
    data: path.endsWith(".ninja_log") ? "/outside/file" : path,
  }));
  expect(await readCompileTimes(root, new AbortController().signal)).toEqual([]);
  expect(commands.fsReadTexts).not.toHaveBeenCalled();
});
it("reads only the two files on expansion, opens source and refreshes when records disappear", async () => {
  vi.spyOn(commands, "mcppView").mockResolvedValue({ status: "ok", data: '{"targets":[{"name":"score_app"}]}' });
  vi.spyOn(commands, "mcppDependencies").mockResolvedValue({ status: "ok", data: [] });
  useProject.setState({ project: { root, trusted: true } as never });
  useMcpp.setState({ root, roots: [root] });
  render(<Panel />);
  await screen.findByText("score_app");
  expect(commands.fsReadText).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Compile times"));
  await screen.findByText("134 ms");
  expect(commands.fsReadText).toHaveBeenCalledWith("/app/target/.last-result.json");
  expect(commands.fsReadTexts).toHaveBeenCalledWith([directory + "/steps.tsv", directory + "/.ninja_log"]);
  expect(screen.getByText("53 ms")).toBeTruthy();
  fireEvent.click(screen.getByText("src/score.cppm"));
  await waitFor(() => expect(openFile).toHaveBeenCalledWith("/app/src/score.cppm", { focus: true }));
  vi.mocked(commands.fsReadTexts).mockResolvedValue({ status: "ok", data: [steps, null] });
  fireEvent.click(screen.getByLabelText("Refresh"));
  await screen.findByText("No compile times available. Build the project and refresh.");
  expect(screen.queryByText("134 ms")).toBeNull();
});
