import { setDiagnostics } from "@codemirror/lint";
import { CompletionContext, type CompletionSource } from "@codemirror/autocomplete";
import { useProject } from "@/platform/project";
import { useMcppMembers } from "@/platform/mcppWorkspace";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { contributedIntentionsAsync, contributedQuickFixes, editorContributions } from "@/editor/api";
import { findLanguageDescription, loadSupport } from "@/editor/core/cm/languages";
import { readManyFileLines } from "@/editor/lsp/files";
import { commands } from "@/platform/ipc";
import { activate, useMcpp } from ".";

vi.mock("@/editor/lsp/files", () => ({ readManyFileLines: vi.fn() }));

const path = "/app/src/score.cppm";
const main = "/app/src/main.cpp";
const declaration = "export module score;\nexport int bonus(int n) { return n * 2; }";
const support = await loadSupport(findLanguageDescription("C++", main)!);
let view: EditorView;
let dispose: () => void;

function open(doc: string, word = "bonus", message = "Use of undeclared identifier 'bonus'") {
  const from = doc.lastIndexOf(word);
  const ctx = { doc: 21, path: main, language: "cpp", uiMode: "C++", readOnly: false };
  const imports = editorContributions().find((c) => c.id === "mcpp.import")!;
  view = new EditorView({
    doc,
    selection: { anchor: from + 1 },
    parent: document.body,
    extensions: [support!, imports.extensions(ctx)],
  });
  view.dispatch(setDiagnostics(view.state, [{ from, to: from + word.length, severity: "error", message }]));
  return from;
}

function candidates(files: [string, string, string, string?][]) {
  const symbols = files.map(([path, , source]) => {
    const before = source.slice(0, source.lastIndexOf("bonus")).split("\n");
    const start = { line: before.length - 1, col: before.at(-1)!.length };
    return {
      name: "bonus",
      path,
      kind: "function" as const,
      container: null,
      relPath: path,
      definition: true,
      score: 0,
      indices: [],
      range: { start, end: { ...start, col: start.col + 5 } },
    };
  });
  vi.spyOn(commands, "findSymbolsNamed").mockResolvedValue({ status: "ok", data: symbols });
  vi.spyOn(commands, "mcppModuleGraph").mockResolvedValue({
    status: "ok",
    data: JSON.stringify(files.map(([path, name, , role = "module-interface"]) => ({ name, role, path }))),
  });
  vi.mocked(readManyFileLines).mockResolvedValue(new Map(files.map(([path, , source]) => [path, source.split("\n")])));
}

beforeEach(() => {
  dispose = activate();
  useMcpp.setState({ roots: ["/app", "/app/lib"] });
  candidates([[path, "score", declaration]]);
});
afterEach(() => {
  view?.destroy();
  dispose();
  useProject.setState({ project: null });
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const fixes = (signal = new AbortController().signal) => contributedIntentionsAsync(view, signal);
const body = "int main() { return bonus(21); }";

it.each([
  "",
  "// import score;\n#include <cstdio>\n",
  "module;\n#include <cstdio>\nexport module game;\nexport import util; // keep\n",
  "module game;\nimport std;\n",
  "/* license */\n",
  "import std; // helpers\n",
])("inserts one import after the preamble %j", async (prefix) => {
  const from = open(prefix + body);
  const result = await fixes();
  expect(commands.findSymbolsNamed).toHaveBeenCalledWith(["bonus"], "/app");
  expect(commands.mcppModuleGraph).toHaveBeenCalledWith(expect.any(Number), 21);
  expect(result.map((f) => f.id)).toEqual(["mcpp.import:score"]);
  expect(contributedQuickFixes(view, from, from + 5)).toEqual(result);
  result[0]!.run();
  result[0]!.run();
  expect(view.state.doc.toString()).toBe(prefix + "import score;\n" + body);
  expect(view.state.selection.main.head).toBe(from + 1 + "import score;\n".length);
});

it.each(["import score;", "export import score;", "export module score;", "module score:impl;", "module;"])(
  "skips unavailable imports after %s",
  async (prefix) => {
    open(prefix + "\n" + body);
    expect(await fixes()).toEqual([]);
    expect(readManyFileLines).not.toHaveBeenCalled();
  },
);

it.each([
  "// bonus",
  "/* bonus */",
  'auto s = "bonus";',
  'auto s = R"(bonus)";',
  "import bonus;",
  "int m = obj.bonus();",
])("ignores nonreferences in %s", async (doc) => {
  open(doc);
  expect(await fixes()).toEqual([]);
  expect(commands.findSymbolsNamed).not.toHaveBeenCalled();
});

it("uses the qualified name when clang points at the namespace", async () => {
  candidates([[path, "score", "export module score;\nexport namespace game { int bonus(); }"]]);
  open("int main() { return game::bonus(); }", "game", "Use of undeclared identifier 'game'");
  expect((await fixes()).map((f) => f.id)).toEqual(["mcpp.import:score"]);
});
it("offers each exporting interface once and leaves an ambiguous quick fix to the chooser", async () => {
  candidates([
    [path, "score", declaration],
    [path, "score", declaration],
    ["/app/other.cppm", "game.other", declaration.replace("score", "game.other")],
    ["/app/src/private.cppm", "private_impl", "export module private_impl;\nint bonus();"],
    ["/app/src/ns.cppm", "ns", "export module ns;\nexport namespace other { int bonus(); }"],
    ["/app/src/impl.cpp", "impl", declaration, "module-implementation"],
    ["/app/lib/src/score.cppm", "lib", declaration.replace("score", "lib")],
  ]);
  const from = open(body);
  const options = await fixes();
  expect(options.map((f) => f.id)).toEqual(["mcpp.import:game.other", "mcpp.import:score"]);
  expect(contributedQuickFixes(view, from, from + 5)).toEqual([]);
  expect(readManyFileLines).toHaveBeenCalledWith(expect.arrayContaining([path]));
  expect(vi.mocked(readManyFileLines).mock.calls[0]![0]).toHaveLength(4);
  options[0]!.run();
  expect(view.state.doc.toString()).toBe("import game.other;\n" + body);
});
it("uses the member build graph while mcppls is unavailable", async () => {
  vi.mocked(commands.mcppModuleGraph).mockRejectedValueOnce(new Error("not ready"));
  vi.spyOn(commands, "mcppView").mockResolvedValue({
    status: "ok",
    data: JSON.stringify({ nodes: [{ id: "score", source: path, kind: "module" }], edges: [] }),
  });
  open(body);
  expect((await fixes()).map((f) => f.id)).toEqual(["mcpp.import:score"]);
});
it("drops results and old edits as soon as the document changes", async () => {
  open(body);
  const [fix] = await fixes();
  vi.mocked(readManyFileLines).mockImplementationOnce(async () => {
    view.dispatch({ changes: { from: 0, insert: "// changed\n" } });
    return new Map([[path, declaration.split("\n")]]);
  });
  expect(await fixes()).toEqual([]);
  fix!.run();
  expect(view.state.doc.toString()).toBe("// changed\n" + body);
});
it("checks project trust again when applying a fix", async () => {
  open(body);
  const [fix] = await fixes();
  useMcpp.setState({ roots: [] });
  fix!.run();
  expect(view.state.doc.toString()).toBe(body);
});
it("keeps an existing function comment with its declaration", async () => {
  const code = "import std; // helpers\n\n// Entry point\n" + body;
  open(code);
  const [fix] = await fixes();
  fix!.run();
  expect(view.state.doc.toString()).toBe(code.replace("\n\n", "\nimport score;\n\n"));
});
it("drops a cancelled lookup before reading module sources", async () => {
  open(body);
  const abort = new AbortController();
  vi.spyOn(commands, "cancelRequest").mockResolvedValue(undefined);
  vi.mocked(commands.mcppModuleGraph).mockImplementationOnce(async () => {
    abort.abort();
    return { status: "ok", data: JSON.stringify([{ name: "score", path, role: "module-interface" }]) };
  });
  expect(await fixes(abort.signal)).toEqual([]);
  expect(commands.cancelRequest).toHaveBeenCalledWith(vi.mocked(commands.mcppModuleGraph).mock.calls[0]![0]);
  expect(readManyFileLines).not.toHaveBeenCalled();
});
it("ignores unrelated errors", async () => {
  open(body, "bonus", "Too few arguments to function call");
  expect(await fixes()).toEqual([]);
  expect(commands.findSymbolsNamed).not.toHaveBeenCalled();
});

function dependency(reexport: string) {
  useProject.setState({ project: { root: "/app", trusted: true } as never });
  useMcppMembers.setState({
    project: "/app",
    members: [
      { root: "/app", workspaceRoot: "/app", state: "ready", name: "app", dependencies: ["/app/lib"] },
      { root: "/app/lib", workspaceRoot: "/app", state: "ready", name: "lib" },
      { root: "/app/other", workspaceRoot: "/app", state: "ready", name: "other" },
    ],
  });
  const part = "/app/lib/detail.cppm",
    primary = "/app/lib/api.cppm";
  const rows = [
    { name: "score", role: "module-interface", path: primary },
    { name: "score:detail", role: "module-partition-interface", path: part },
    { name: "other", role: "module-interface", path: "/app/other/api.cppm" },
  ];
  const symbols = [part, "/app/other/api.cppm"].map((path) => ({
    name: "bonus",
    path,
    kind: "function" as const,
    container: null,
    relPath: path,
    definition: true,
    score: 0,
    indices: [],
    range: { start: { line: 1, col: 11 }, end: { line: 1, col: 16 } },
  }));
  vi.mocked(commands.findSymbolsNamed).mockResolvedValue({ status: "ok", data: symbols });
  vi.spyOn(commands, "findSymbols").mockResolvedValue({ status: "ok", data: symbols });
  vi.mocked(commands.mcppModuleGraph).mockResolvedValue({ status: "ok", data: JSON.stringify(rows) });
  vi.mocked(readManyFileLines).mockResolvedValue(
    new Map([
      [primary, ["export module score;", reexport]],
      [part, ["export module score:detail;", "export int bonus(int n);"]],
      ["/app/other/api.cppm", ["export module other;", "export int bonus(int n);"]],
    ]),
  );
}
it("offers only the public primary module for an exported dependency partition", async () => {
  dependency("export import :detail;");
  open(body);
  const options = await fixes();
  expect(options.map((f) => f.id)).toEqual(["mcpp.import:score"]);
  options[0]!.run();
  expect(view.state.doc.toString()).toBe("import score;\n" + body);
});
it.each(["import :detail;", "// export import :detail;", "export import :different;"])(
  "does not expose a private partition through %s",
  async (line) => {
    dependency(line);
    open(body);
    expect(await fixes()).toEqual([]);
  },
);
it("inserts the primary import and completes the identifier in a single change", async () => {
  dependency("export import :detail;");
  const from = open("int main() { return bon; }", "bon");
  const pos = from + 3;
  const source = view.state.languageDataAt<CompletionSource>("openideaCompletion", pos)[0]!;
  const result = await source(new CompletionContext(view.state, pos, true, view));
  const option = result!.options[0]!;
  expect(option.detail).toBe("import score;");
  if (typeof option.apply !== "function") throw Error("missing completion edit");
  option.apply(view, option, from, pos);
  expect(view.state.doc.toString()).toBe("import score;\nint main() { return bonus; }");
});
