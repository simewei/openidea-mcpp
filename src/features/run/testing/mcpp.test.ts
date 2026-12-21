import { expect, it } from "vitest";
import { mcppParser } from "./mcpp";
import { TestResults } from "./results";
import { failedTestPaths, rerunFailedConfigs } from "./rerun";
import { TestStdout } from "./types";

it("reads split MCPP records and reruns only the failed case in its own program", async () => {
  const results = new TestResults();
  const parser = mcppParser();
  const stdout = new TestStdout(
    (line) => results.apply(parser.feed(line)),
    () => parser.display,
  );
  const record = JSON.stringify({
    test: "network",
    status: "run_fail",
    cases: [
      { id: "network connect", status: "pass", duration_ms: 1 },
      {
        id: "network connect slow",
        status: "fail",
        duration_ms: 2,
        failures: [{ file: "tests/network.cpp", line: 4, message: "2 == 3", expected: "3", actual: "2" }],
      },
      { id: "offline", status: "skip" },
    ],
  });
  stdout.feed('{"case":{"event":"begin","test":"network","id":"network connect"}}\n' + record.slice(0, 10));
  stdout.feed(record.slice(10));
  expect(stdout.end()[0]?.text).toContain("2 == 3");
  expect(results.roots[0]?.children).toMatchObject([
    { own: "passed", durationMs: 1 },
    {
      own: "failed",
      durationMs: 2,
      location: { path: "tests/network.cpp", line: 4 },
      comparison: { expected: "3", actual: "2" },
    },
    { own: "skipped" },
  ]);
  const failed = await rerunFailedConfigs(
    {
      id: "group",
      kind: "mcpp",
      name: "tests",
      args: ["test"],
      command: "mcpp",
      env: {},
      cwd: "/app",
      params: { mcppRoot: "/app", mcppAction: "test" },
      isTest: true,
      detected: true,
      debugAdapter: null,
    },
    failedTestPaths(results),
  );
  expect(failed).toMatchObject([
    { args: ["test", "network"], params: { mcppCase: "network connect slow", mcppRoot: "/app" } },
  ]);
});
