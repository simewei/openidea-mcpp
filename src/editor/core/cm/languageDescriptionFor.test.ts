import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { highlightTree, tagHighlighter, tags as t } from "@lezer/highlight";
import { createMemoryBackend, type DocBackend, type LanguageInfo } from "../backend";
import { _resetLanguages, languageDescriptionFor, loadLanguageInfos, loadSupport } from "./languages";

const language = (id: string, uiMode: string | null, extensions: string[]) =>
  ({ id, name: id, extensions, uiMode, lineComment: null, blockComment: null, indent: null }) as LanguageInfo;

const LANGUAGES = [
  language("shellscript", "Shell", ["sh", "bash"]),
  language("python", "Python", ["py"]),
  language("cpp", "C++", ["cpp", "hpp"]),
];

/** A backend detecting like the IDE's: File Types patterns, then the extension, then hashbangs / first lines. */
function backend(): DocBackend & { asked: Array<[string, string | undefined]> } {
  const asked: Array<[string, string | undefined]> = [];
  return {
    asked,
    languages: async () => LANGUAGES,
    languageOf: async (path: string, firstLine?: string) => {
      asked.push([path, firstLine]);
      if (path.endsWith(".sh.orig")) return { language: "shellscript" };
      if (path.endsWith(".py")) return { language: "python" };
      if (firstLine?.startsWith("#!/usr/bin/env bash")) return { language: "shellscript" };
      if (firstLine?.startsWith("#!/usr/bin/env python")) return { language: "python" };
      if (
        firstLine === "// vector standard header" ||
        firstLine === "// <iostream> -*- C++ -*-" ||
        path === "/usr/include/c++/14/vector"
      )
        return { language: "cpp" };
      return { language: "plaintext" };
    },
  } as Partial<DocBackend> as DocBackend & { asked: Array<[string, string | undefined]> };
}

afterEach(() => _resetLanguages());

describe("languageDescriptionFor (#3799)", () => {
  it.each(["/p/main.cpp", "/p/math.cppm", "/p/math.ixx", "/p/math.mpp", "/p/build.mcpp"])(
    "uses the C++ mode for %s in the browser editor",
    async (path) => {
      const b = createMemoryBackend();
      await loadLanguageInfos(b);
      expect((await b.open(path)).language).toBe("cpp");
      expect((await languageDescriptionFor(path, undefined, b))?.name).toBe("C++");
    },
  );

  it("highlights build program imports and namespace calls before the servers start", async () => {
    const b = createMemoryBackend();
    await loadLanguageInfos(b);
    const desc = await languageDescriptionFor("/p/build.mcpp", undefined, b);
    const mode = await loadSupport(desc!);
    const text = "import mcpp;\nimport protogen;\nint main() { return protogen::generate_all() ? 0 : 1; }";
    const spans: string[] = [];
    highlightTree(
      mode!.language.parser.parse(text),
      tagHighlighter([
        { tag: t.keyword, class: "keyword" },
        { tag: t.namespace, class: "namespace" },
        { tag: t.function(t.variableName), class: "call" },
      ]),
      (from, to, cls) => spans.push(text.slice(from, to) + ":" + cls),
    );
    expect(spans).toContain("import:keyword");
    expect(spans).toContain("mcpp:namespace");
    expect(spans.filter((s) => s === "protogen:namespace")).toHaveLength(2);
    expect(spans).toContain("generate_all:call");
  });

  it("reserves the exact build.mcpp filename on open and Save As", async () => {
    const b = createMemoryBackend();
    expect((await b.languageOf!("other.mcpp")).language).toBe("plaintext");
    const file = await b.open("build.mcpp");
    expect(file.language).toBe("cpp");
    expect((await b.saveAs(file.id, "/p/notbuild.mcpp")).language).toBe("plaintext");
    expect((await b.saveAs(file.id, "/p/build.mcpp")).language).toBe("cpp");
  });

  it.each([
    ["/r/bin/deploy", "#!/usr/bin/env bash", "Shell"],
    ["/r/bin/tool", "#!/usr/bin/env python3", "Python"],
    ["/r/deploy.sh.orig", "echo hi", "Shell"],
    ["/r/main.py", "print(1)", "Python"],
    ["/copied/headers/vector", "// vector standard header", "C++"],
    ["/copied/headers/iostream", "// <iostream> -*- C++ -*-", "C++"],
    ["/usr/include/c++/14/vector", undefined, "C++"],
    ["/r/notes", "just text", null],
  ])("resolves %s (first line %j) as the editor does", async (path, firstLine, mode) => {
    const b = backend();
    await loadLanguageInfos(b);
    expect((await languageDescriptionFor(path, firstLine, b))?.name ?? null).toBe(mode);
    expect(b.asked).toEqual([[path, firstLine]]);
  });

  it("loads C++ highlighting for extensionless standard library headers and parses cpp.toml's first-line in JS", async () => {
    const b = backend();
    await loadLanguageInfos(b);
    const desc = await languageDescriptionFor("/usr/include/c++/14/vector", undefined, b);
    expect(desc?.name).toBe("C++");
    const support = await loadSupport(desc!);
    const source = "namespace std { template <class T> class vector { void clear() { this->sz = 0; } }; }";
    const found: Array<[string, string]> = [];
    highlightTree(
      support!.language.parser.parse(source),
      tagHighlighter([
        { tag: t.keyword, class: "keyword" },
        { tag: t.typeName, class: "type" },
      ]),
      (from, to, cls) => found.push([source.slice(from, to), cls]),
    );
    expect(found).toEqual([
      ["namespace", "keyword"],
      ["template", "keyword"],
      ["class", "keyword"],
      ["T", "type"],
      ["class", "keyword"],
      ["vector", "type"],
      ["void", "keyword"],
      ["this", "keyword"],
    ]);

    const toml = readFileSync(resolve(import.meta.dirname, "../../../../languages/cpp.toml"), "utf8");
    const raw = /^first-line\s*=\s*"(.*)"$/m.exec(toml)?.[1];
    expect(raw).toBeTruthy();
    const re = new RegExp(JSON.parse(`"${raw}"`) as string);
    expect(re.test("// <vector> -*- C++ -*-")).toBe(true);
    expect(re.test("// -*- C++ -*-")).toBe(true);
    expect(re.test("// vector standard header")).toBe(true);
    expect(re.test("// cstdint standard header (core)")).toBe(true);
    expect(re.test("// xstring internal header")).toBe(false);
    expect(re.test("// -*- C -*-")).toBe(false);
    expect(re.test("1.0.0")).toBe(false);
  });

  it("asks the backend that loaded the languages when none is given", async () => {
    const b = backend();
    await loadLanguageInfos(b);
    expect((await languageDescriptionFor("/r/bin/deploy", "#!/usr/bin/env bash"))?.name).toBe("Shell");
  });

  it("falls back to the extension without a backend", async () => {
    expect((await languageDescriptionFor("/r/a.py", undefined, null))?.name).toBe("Python");
  });

  it("falls back to the extension when the backend fails", async () => {
    const b = backend();
    await loadLanguageInfos(b);
    b.languageOf = async () => Promise.reject(new Error("no project"));
    expect((await languageDescriptionFor("/r/a.sh", undefined, b))?.name).toBe("Shell");
  });
});
