import { expect, it, vi } from "vitest";
import { confirm } from "@/workbench/messages";
import { confirmMcppClean } from "./mcpp";

vi.mock("@/workbench/messages", () => ({ confirm: vi.fn(async () => false) }));

it("identifies the directory to be cleaned before launching a workspace action", async () => {
  const clean = (dir: string, ...args: string[]) =>
    confirmMcppClean({
      id: "clean",
      name: "Clean",
      env: {},
      isTest: false,
      detected: true,
      debugAdapter: null,
      kind: "mcpp",
      command: "mcpp",
      args: ["clean", ...args],
      cwd: dir,
      params: { mcppWorkspace: "/app", mcppRoot: dir },
    });
  expect(await clean("/app/client")).toBe(false);
  expect(confirm).toHaveBeenLastCalledWith(
    expect.objectContaining({ message: expect.stringContaining("/app/client/target") }),
  );
  expect(await clean("/app")).toBe(false);
  expect(confirm).toHaveBeenLastCalledWith(
    expect.objectContaining({ message: expect.stringContaining("shared workspace directory /app/target") }),
  );
  expect(await clean("/app/client", "--stale")).toBe(false);
  expect(confirm).toHaveBeenLastCalledWith(
    expect.objectContaining({ message: expect.stringContaining("shared workspace directory /app/target") }),
  );
  expect(clean("/app", "--report")).toBeUndefined();
  expect(confirm).toHaveBeenCalledTimes(3);
});
