import { editorPrefs } from "@/platform/editorSettings";
import { registerLanguageSemantics, type SemanticRange } from "../languages";
import { cppGenerateEntries } from "./generate";

/**
 * clangd sends the code an `#if` / `#ifdef` leaves out as `comment` tokens (its inactive regions,
 * for clients without the `textDocument/inactiveRegions` extension): it is greyed out, unless
 * Color Scheme › Language Defaults › Dim inactive preprocessor code is off.
 */
function inactiveCode({ type, classes }: { type: string; classes: string[] }) {
  if (type === "comment" && editorPrefs().dimInactiveCode) classes.push("cm-sem-inactive");
}

for (const language of ["c", "objective-c", "objective-cpp"])
  registerLanguageSemantics(language, { tokenClasses: inactiveCode });

registerLanguageSemantics("cpp", {
  // Only infer names declared in this file. Server tokens take precedence over these ranges.
  fallbackRanges(tree, doc) {
    const ranges: SemanticRange[] = [];
    const macros = new Set<string>();
    const templates: Set<string>[] = [];
    tree.iterate({
      enter(node) {
        if (node.name === "PreprocDirective") {
          const directive = node.node.firstChild;
          if (directive?.name === "#define") {
            const [name, ...args] = node.node.getChildren("Identifier");
            if (name) macros.add(doc.sliceString(name.from, name.to));
            for (const { from, to } of args)
              ranges.push({ from, to, className: "cm-sem-parameter", source: "fallback" });
          } else if (directive && doc.sliceString(directive.from, directive.to) === "#undef") {
            macros.delete(doc.sliceString(directive.to, node.to).trim());
          }
          return false;
        }
        if (node.name === "TemplateDeclaration") templates.push(new Set());
        if ((!macros.size && !templates.length) || (node.name !== "Identifier" && node.name !== "TypeIdentifier"))
          return;
        const { from, to } = node;
        const name = doc.sliceString(from, to);
        if (templates.length && node.node.parent?.parent?.name === "TemplateParameterList") {
          if (node.name === "Identifier" || node.node.parent.name.endsWith("TypeParameterDeclaration"))
            templates.at(-1)!.add(name);
          return;
        }
        const className = macros.has(name)
          ? "cm-sem-annotation"
          : templates.some((names) => names.has(name))
            ? "cm-sem-cpp-type-parameter"
            : undefined;
        if (className) ranges.push({ from, to, className, source: "fallback" });
      },
      leave(node) {
        if (node.name === "TemplateDeclaration") templates.pop();
      },
    });
    return ranges;
  },
  isLocal: ({ type, modifiers }) => type === "parameter" || (type === "variable" && !modifiers.includes("globalScope")),
  tokenClasses({ type, modifiers, classes }) {
    inactiveCode({ type, classes });
    if (type === "typeParameter") classes.push("cm-sem-cpp-type-parameter");
    if (type === "macro") classes.push("cm-sem-annotation");
    if (type === "variable" && !classes.includes("cm-sem-constant")) {
      // clangd and mcppls send static data members as class-scoped variables.
      if (modifiers.includes("classScope")) classes.push("cm-sem-property");
      else if (modifiers.includes("globalScope") || modifiers.includes("fileScope")) classes.push("cm-sem-global");
      else classes.push("cm-sem-variable");
    }
    // clangd marks std and other library namespaces as defaultLibrary; keep their namespace colour.
    if (type !== "namespace") return;
    const builtin = classes.indexOf("cm-sem-builtin");
    if (builtin >= 0) classes.splice(builtin, 1);
  },
});

// `.h` files open as C: their classes get the C++ entries too (`cppGenerateEntries` checks the code).
for (const language of ["cpp", "objective-cpp", "c"])
  registerLanguageSemantics(language, {
    generate: (view) => cppGenerateEntries(view, language),
    generateWithServer: true,
  });
