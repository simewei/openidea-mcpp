import { describe, expect, it } from "vitest";
import { Text } from "@codemirror/state";
import { findLanguageDescription, loadSupport } from "@/editor/core/cm/languages";
import { semanticRanges } from "../index";
import { useProject } from "@/platform/project";

const doc = Text.of(["std"]);
const token = (type: string, modifiers: string[], language = "cpp") =>
  semanticRanges(
    doc,
    { tokenTypes: [type], tokenModifiers: modifiers, data: [0, 0, 3, 0, (1 << modifiers.length) - 1] },
    false,
    language,
  )[0]?.className.split(" ");

describe("C++ semantic tokens", () => {
  it("tracks template scope and macro definitions until the server identifies a symbol", async () => {
    const support = await loadSupport(findLanguageDescription("C++", "/p/math.cpp")!);
    const lines = [
      "#define LOG(x) x",
      "template<class T> T fun(T a) { LOG(a); return a; }",
      "#undef LOG",
      "T x; void use() { LOG(x); }",
    ];
    const doc = Text.of(lines);
    const tree = support!.language.parser.parse(doc.toString());
    const tokens = { tokenTypes: ["function"], tokenModifiers: [], data: [1, lines[1]!.indexOf("LOG"), 3, 0, 0] };
    const ranges = semanticRanges(doc, tokens, false, "cpp", tree);
    expect(ranges.map((r) => [doc.sliceString(r.from, r.to), r.className])).toEqual([
      ["x", "cm-sem-parameter"],
      ["T", "cm-sem-cpp-type-parameter"],
      ["T", "cm-sem-cpp-type-parameter"],
      ["LOG", "cm-sem-function"],
    ]);
    expect(semanticRanges(doc, { ...tokens, data: [] }, false, "cpp", tree).at(-1)?.className).toBe(
      "cm-sem-annotation",
    );
  });

  it("matches clangd and mcppls roles without colouring globals as locals", () => {
    expect(token("typeParameter", ["declaration", "classScope"])).toContain("cm-sem-cpp-type-parameter");
    expect(token("macro", ["globalScope"])).toContain("cm-sem-annotation");
    expect(token("variable", ["static", "classScope"])).toEqual(["cm-sem-static", "cm-sem-property"]);
    expect(token("variable", ["globalScope"])).toEqual(["cm-sem-global"]);
    expect(token("variable", ["functionScope"])).toEqual(["cm-sem-variable"]);
    expect(token("variable", ["static", "readonly", "classScope"])).toContain("cm-sem-constant");
    expect(token("method", ["definition", "classScope"])).toContain("cm-sem-declaration");
    expect(token("method", ["classScope"])).toEqual(["cm-sem-function"]);
    expect(token("typeParameter", [], "c")).toEqual(["cm-sem-typeParameter"]);
  });
  it.each(["cpp", "CPP"])("keeps standard-library namespaces in the namespace colour (%s)", (language) => {
    expect(token("namespace", ["defaultLibrary", "globalScope"], language)).toEqual(["cm-sem-namespace"]);
    expect(token("namespace", ["defaultLibrary"], language)).toEqual(token("namespace", [], language));
  });

  it("preserves namespace declaration and deprecation styles", () => {
    expect(token("namespace", ["defaultLibrary", "declaration", "deprecated"])).toEqual([
      "cm-sem-namespace",
      "cm-sem-declaration",
      "cm-sem-deprecated",
    ]);
  });

  it.each(["class", "function", "variable"])("preserves builtin colouring for %s tokens", (type) => {
    expect(token(type, ["defaultLibrary"])).toContain("cm-sem-builtin");
  });

  it.each(["cpp", "c", "objective-c", "objective-cpp"])("greys out clangd's inactive code (%s)", (language) => {
    expect(token("comment", [], language)).toEqual(["cm-sem-inactive"]);
  });

  it("leaves inactive code uncoloured when Dim inactive preprocessor code is off", () => {
    useProject.setState({ settings: { editor: { dimInactiveCode: false } } } as never);
    try {
      expect(token("comment", [], "c")).toBeUndefined();
    } finally {
      useProject.setState({ settings: undefined } as never);
    }
  });

  it("leaves comment tokens of other languages alone", () => {
    expect(token("comment", [], "rust")).toBeUndefined();
  });

  it("leaves other languages' namespace colouring unchanged", () => {
    expect(token("namespace", ["defaultLibrary"], "lua")).toEqual(["cm-sem-namespace", "cm-sem-builtin"]);
  });
});
