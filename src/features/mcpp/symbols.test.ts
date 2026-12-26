import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { findLanguageDescription, loadSupport } from "@/editor/core/cm/languages";
import { lspDoc } from "@/editor/lsp/lsp";
import { commands, type FileMatches } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useMcppMembers } from "@/platform/mcppWorkspace";
import { streamSearch } from "@/platform/textSearch";
import { readManyFileLines, withDocument } from "@/editor/lsp/files";
import { symbolRename, symbolUsages } from "./symbols";

const api = "/ws/lib/src/score.cppm",
  first = "/ws/a/src/main.cpp",
  second = "/ws/b/src/main.cpp",
  other = "/ws/a/src/other.cpp";
const support = await loadSupport(findLanguageDescription("C++", first)!);
const registry = vi.hoisted(() => new Map<string, unknown[]>());
vi.mock("@/editor/api", async (original) => ({
  ...(await original<typeof import("@/editor/api")>()),
  editorsFor: (path: string) => registry.get(path) ?? [],
}));
vi.mock("@/editor/lsp/files", () => ({ readManyFileLines: vi.fn(), withDocument: vi.fn() }));
vi.mock("@/platform/textSearch", () => ({ streamSearch: vi.fn() }));
const files = new Map<string, string[]>();
const ctx = { path: api, doc: 1, language: "cpp", uiMode: "C++", readOnly: false };
const query = { doc: 1, path: api, pos: { line: 1, col: 13 } };
let view: EditorView;
beforeEach(() => {
  files.set(api, ["export module score;", "export int bonus(int n) {return n+1;}"]);
  files.set(first, ["import score;", "int main(){return bonus(3);} // bonus(1)"]);
  files.set(second, ["import score;", "int main(){return bonus(4);}"]);
  files.set(other, ["int bonus(int n){return n;}", "int f(){return bonus(1);}"]);
  files.set("/ws/unused/main.cpp", ["int bonus(int n){return n;}"]);
  useProject.setState({ project: { root: "/ws", trusted: true } as never });
  useMcppMembers.setState({
    project: "/ws",
    members: ["lib", "a", "b", "unused"].map((name) => ({
      root: "/ws/" + name,
      workspaceRoot: "/ws",
      name,
      state: "ready",
      dependencies: ["a", "b"].includes(name) ? ["/ws/lib"] : [],
    })),
  });
  view = new EditorView({ doc: files.get(api)!.join("\n"), extensions: [support!, lspDoc.of(ctx)] });
  registry.set(api, [{ ctx, view }]);
  vi.spyOn(commands, "lspServers").mockResolvedValue({ status: "ok", data: [] });
  vi.spyOn(commands, "lspGoto").mockImplementation(async (id) => ({
    status: "ok",
    data: [
      {
        path: id === 4 ? other : api,
        uri: null,
        range:
          id === 4
            ? { start: { line: 0, col: 4 }, end: { line: 0, col: 9 } }
            : { start: { line: 1, col: 11 }, end: { line: 1, col: 16 } },
      },
    ],
  }));
  vi.spyOn(commands, "fsCanonicalize").mockImplementation(async (path) => ({ status: "ok", data: path }));
  vi.spyOn(commands, "prepareWorkspaceEdit").mockImplementation(async (edit) => ({ status: "ok", data: edit }));
  vi.mocked(readManyFileLines).mockImplementation(
    async (paths) => new Map(paths.map((p) => [p, files.get(p) ?? null])),
  );
  vi.mocked(withDocument).mockImplementation(async (path, read) => read([api, first, second, other].indexOf(path) + 1));
  vi.mocked(streamSearch).mockImplementation(async (_, __, emit) => {
    for (const path of files.keys()) emit({ path } as FileMatches);
    return { files: 5, matches: 7, limitHit: false, cancelled: false, elapsedMs: 1 };
  });
});
afterEach(() => {
  view.destroy();
  files.clear();
  registry.clear();
  useMcppMembers.setState(useMcppMembers.getInitialState());
  useProject.setState({ project: null });
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
it("verifies closed callers against the import's declaration and omits unrelated names and comments", async () => {
  const answer = await symbolUsages(query, 14);
  expect(answer?.locations.map((r) => r.path).sort()).toEqual([first, second]);
  expect(answer?.note).toBeNull();
  expect(commands.lspGoto).toHaveBeenCalledWith(2, { line: 1, col: 18 }, "declaration", true);
  const rename = await symbolRename(view, view.state.doc.line(2).from + 12);
  const result = await rename!.edit("grant", 15);
  expect(result.edit.files.map((f) => f.kind === "edit" && f.path).sort()).toEqual([first, second, api].sort());
});
it("marks unresolved candidates incomplete and refuses a partial edit", async () => {
  vi.mocked(commands.lspGoto).mockResolvedValue({ status: "ok", data: [] });
  const answer = await symbolUsages(query, 14);
  expect(answer?.note).toMatch(/incomplete/);
  const rename = await symbolRename(view, view.state.doc.line(2).from + 12);
  await expect(rename!.edit("grant", 15)).rejects.toThrow();
  expect(commands.prepareWorkspaceEdit).not.toHaveBeenCalled();
});
it("does not prepare an edit after losing trust", async () => {
  const rename = await symbolRename(view, view.state.doc.line(2).from + 12);
  useProject.setState({ project: null });
  await expect(rename!.edit("grant", 15)).rejects.toThrow();
  expect(commands.prepareWorkspaceEdit).not.toHaveBeenCalled();
});

it("never treats an adjacent variable as proof that a class reference belongs elsewhere", async () => {
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: "export module score;\nexport struct Item {int id;};" },
  });
  files.clear();
  files.set(api, view.state.doc.toJSON());
  files.set(first, ["import score;", "Item card;"]);
  vi.mocked(commands.lspGoto).mockResolvedValue({
    status: "ok",
    data: [{ path: first, uri: null, range: { start: { line: 1, col: 5 }, end: { line: 1, col: 9 } } }],
  });
  const answer = await symbolUsages({ ...query, pos: { line: 1, col: 15 } }, 2);
  expect(answer?.note).toMatch(/incomplete/);
  const rename = await symbolRename(view, view.state.doc.line(2).from + 15);
  await expect(rename!.edit("Order", 21)).rejects.toThrow(/incomplete/);
  expect(commands.prepareWorkspaceEdit).not.toHaveBeenCalled();
});
