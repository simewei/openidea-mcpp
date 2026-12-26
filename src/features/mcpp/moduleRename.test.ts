import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { findLanguageDescription, loadSupport } from "@/editor/core/cm/languages";
import { readManyFileLines } from "@/editor/lsp/files";
import { lspDoc } from "@/editor/lsp/lsp";
import { closePopup, useLspPopup } from "@/editor/lsp/popupStore";
import { startRename } from "@/editor/lsp/rename";
import { contributedRename } from "@/editor/refactorProviders";
import { useMcppMembers } from "@/platform/mcppWorkspace";
import { commands, type FileMatches } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { streamSearch } from "@/platform/textSearch";
import { activate, useMcpp } from ".";

vi.mock("@/editor/lsp/files", () => ({ readManyFileLines: vi.fn() }));
vi.mock("@/platform/textSearch", () => ({ streamSearch: vi.fn() }));

const main = "/app/src/main.cpp";
const api = "/app/src/score.cppm";
const impl = "/app/src/impl.cpp";
const check = "/app/tests/check.cpp";
const name = "game.score";
const support = await loadSupport(findLanguageDescription("C++", main)!);
const files = new Map<string, string[]>();
const rows = [
  { path: api, name, role: "module-interface" },
  { path: main, name, role: "import", pos: { line: 0, col: 7 } },
  { path: check, name, role: "import", pos: { line: 0, col: 14 } },
];
let view: EditorView;
let dispose: () => void;

function open(path = main, source = files.get(path)!.join("\n"), word = name) {
  const ctx = { doc: 31, language: "cpp", path, readOnly: false, uiMode: "C++" };
  const offset = source.indexOf(word) + 1;
  view = new EditorView({
    doc: source,
    selection: { anchor: offset },
    parent: document.body,
    extensions: [support!, lspDoc.of(ctx)],
  });
  return offset;
}
beforeEach(() => {
  useProject.setState({ project: { root: "/app", trusted: true } as never });
  dispose = activate();
  useMcpp.setState({ roots: ["/app", "/app/nested"] });
  files.clear();
  files.set(main, ["import game.score;", "int score;", 'auto text = "import game.score;";', "// import game.score;"]);
  files.set(api, ["export module game.score;", "export int score();"]);
  files.set(impl, ["module game.score;", "int score() {return 42;}"]);
  files.set(check, ["export import game.score;", "import game.scoreboard;"]);
  vi.spyOn(commands, "mcppModuleGraph").mockResolvedValue({ status: "ok", data: JSON.stringify(rows) });
  vi.spyOn(commands, "findFilesNamed").mockResolvedValue({ status: "ok", data: ["/app/cmake/CMakeLists.txt"] });
  vi.spyOn(commands, "fsCanonicalize").mockImplementation(async (path) => ({ status: "ok", data: path }));
  vi.spyOn(commands, "prepareWorkspaceEdit").mockImplementation(async (edit) => ({
    status: "ok",
    data: { ...edit, preconditions: [{ path: main, hash: "original" }] },
  }));
  vi.mocked(readManyFileLines).mockImplementation(async () => new Map(files));
  vi.mocked(streamSearch).mockImplementation(async (_, __, emit) => {
    for (const path of [...files.keys(), "/app/nested/main.cpp", "/app/cmake/main.cpp"]) emit({ path } as FileMatches);
    return { files: 6, matches: 6, limitHit: false, cancelled: false, elapsedMs: 5 };
  });
});
afterEach(() => {
  view?.destroy();
  closePopup();
  dispose();
  useProject.setState({ project: null });
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("uses Shift+F6 to preview every module unit and import, including an implementation missing from S3", async () => {
  open();
  await startRename(view);
  const popup = useLspPopup.getState().popup;
  if (popup?.kind !== "symbolRename") throw new Error("no module rename dialog");
  expect(popup.initial).toBe(name);
  popup.onSubmit("app.points");
  await vi.waitFor(() =>
    expect(useLspPopup.getState().popup).toMatchObject({ kind: "preview", summary: { files: 4, occurrences: 4 } }),
  );
  expect(commands.mcppModuleGraph).toHaveBeenCalledWith(expect.any(Number), 31);
  const planned = vi.mocked(commands.prepareWorkspaceEdit).mock.calls[0]![0].files;
  expect(planned).toEqual(
    expect.arrayContaining(
      [
        [api, 14],
        [impl, 7],
        [main, 7],
        [check, 14],
      ].map(([path, col]) => ({
        kind: "edit",
        path,
        edits: [
          {
            range: { start: { line: 0, col }, end: { line: 0, col: Number(col) + name.length } },
            new_text: "app.points",
          },
        ],
      })),
    ),
  );
});

it.each([api, impl, check])("renames from %s", async (path) => {
  const offset = open(path);
  const rename = await contributedRename(view, offset);
  const result = await rename!.edit("renamed", 4);
  expect(result.edit.files).toHaveLength(4);
  expect(result.edit.preconditions).toEqual([{ path: main, hash: "original" }]);
});

it.each(["int game;", "// import game.score;", 'auto s = R"(module game.score;)";', "/* module game.score; */"])(
  "ignores %s",
  async (source) => {
    const offset = open(main, source, "game");
    expect(await contributedRename(view, offset)).toBeNull();
  },
);

it.each(["module game.score:part;", "import :part;", "export module game./* keep */score;"])(
  "refuses %s",
  async (source) => {
    const offset = open(main, source, source.includes("part") ? "part" : "score");
    expect((await contributedRename(view, offset))?.refused).toBeTruthy();
  },
);

it.each(["1module", "app..score", "app.class", "app:score", "a b", "a; import b"])(
  "rejects invalid names %s",
  async (next) => {
    const offset = open();
    const rename = await contributedRename(view, offset);
    await expect(rename!.edit(next, 4)).rejects.toThrow();
    expect(commands.mcppModuleGraph).not.toHaveBeenCalled();
  },
);

it.each([
  { name, role: "module-interface", path: "/other/api.cppm" },
  { name, role: "import", path: "/app/nested/main.cpp" },
  { name, role: "import", path: "/app/../other/main.cpp" },
  { name, role: "import", path: check, pos: { line: 0, col: 7 } },
  { name: "renamed", role: "module-interface", path: "/app/other.cppm" },
  { name: "game.score:part", role: "module-partition-interface", path: "/app/part.cppm" },
])("blocks a partial rename for %j", async (extra) => {
  const offset = open();
  vi.mocked(commands.mcppModuleGraph).mockResolvedValueOnce({ status: "ok", data: JSON.stringify([...rows, extra]) });
  const rename = await contributedRename(view, offset);
  await expect(rename!.edit("renamed", 4)).rejects.toThrow();
  expect(commands.prepareWorkspaceEdit).not.toHaveBeenCalled();
});

it("rejects an implementation that is a symlink out of the project", async () => {
  const offset = open();
  vi.mocked(commands.fsCanonicalize).mockImplementation(async (path) => ({
    status: "ok",
    data: path === impl ? "/other/impl.cpp" : path,
  }));
  const rename = await contributedRename(view, offset);
  await expect(rename!.edit("renamed", 4)).rejects.toThrow();
  expect(commands.prepareWorkspaceEdit).not.toHaveBeenCalled();
});

it("stops if project trust changes or the file search is incomplete", async () => {
  const offset = open();
  const rename = await contributedRename(view, offset);
  vi.mocked(streamSearch).mockResolvedValueOnce(null);
  await expect(rename!.edit("renamed", 4)).rejects.toThrow();
  useMcpp.setState({ roots: [] });
  await expect(rename!.edit("renamed", 5)).rejects.toThrow();
  expect(commands.prepareWorkspaceEdit).not.toHaveBeenCalled();
});

it("preserves UTF-16 positions and handles more than one import in a file", async () => {
  const line = "/* 😀 */ import game.score;";
  files.set(main, [line, "export import game.score;"]);
  const offset = open();
  const row = { path: main, name, role: "import", pos: { line: 0, col: line.indexOf(name) } };
  vi.mocked(commands.mcppModuleGraph).mockResolvedValueOnce({ status: "ok", data: JSON.stringify([rows[0], row]) });
  const rename = await contributedRename(view, offset);
  const { edit } = await rename!.edit("renamed", 4);
  expect(edit.files.find((f) => f.kind === "edit" && f.path === main)).toMatchObject({
    edits: [{ range: { start: { line: 0, col: line.indexOf(name) } } }, { range: { start: { line: 1, col: 14 } } }],
  });
});

it("blocks a rename when a partition is visible only in the source", async () => {
  const offset = open();
  files.get(api)!.push("export import :part;");
  const rename = await contributedRename(view, offset);
  await expect(rename!.edit("renamed", 4)).rejects.toThrow();
  expect(commands.prepareWorkspaceEdit).not.toHaveBeenCalled();
});

it("drops edits when another file changes before preview", async () => {
  const offset = open();
  const rename = await contributedRename(view, offset);
  vi.mocked(commands.prepareWorkspaceEdit).mockImplementationOnce(async (edit) => {
    files.set(impl, ["module other;"]);
    return { status: "ok", data: edit };
  });
  await expect(rename!.edit("renamed", 4)).rejects.toThrow();
});

it("renames a primary module across consumers while preserving its partition suffix", async () => {
  const other = "/app/client/src/use.cpp";
  useMcppMembers.setState({
    project: "/app",
    members: [
      { root: "/app", workspaceRoot: "/app", name: "api", state: "ready" },
      { root: "/app/client", workspaceRoot: "/app", name: "client", state: "ready", dependencies: ["/app"] },
      { root: "/app/nested", workspaceRoot: "/app", name: "nested", state: "ready" },
    ],
  });
  files.set(other, ["import game.score;"]);
  files.set("/app/nested/main.cpp", ["import game.score;"]);
  files.set("/app/part.cppm", ["export module game.score:part;"]);
  files.get(api)!.push("export import :part;");
  const offset = open();
  const rename = await contributedRename(view, offset);
  const { edit } = await rename!.edit("math.score", 15);
  const edits = edit.files.filter((f) => f.kind === "edit");
  expect(edits.find((f) => f.path === other)?.edits).toHaveLength(1);
  expect(edits.some((f) => f.path === "/app/nested/main.cpp")).toBe(false);
  expect(edits.find((f) => f.path === "/app/part.cppm")?.edits[0]?.range.end.col).toBe(24);
  expect(edits.find((f) => f.path === api)?.edits).toHaveLength(1);
});
it("renames just a partition in its declaration and relative imports", async () => {
  const part = "/app/part.cppm";
  files.set(part, ["export module game.score:part;"]);
  files.get(api)!.push("export import :part;");
  const offset = open(part, files.get(part)![0], "part");
  const rename = await contributedRename(view, offset);
  const { edit } = await rename!.edit("data", 16);
  expect(edit.files).toHaveLength(2);
  for (const file of edit.files)
    if (file.kind === "edit") {
      expect(file.edits[0]?.new_text).toBe("data");
      expect(file.edits[0]!.range.end.col - file.edits[0]!.range.start.col).toBe(4);
    }
});
