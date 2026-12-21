import { ensureSyntaxTree, language } from "@codemirror/language";
import { forEachDiagnostic } from "@codemirror/lint";
import { Text, type Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { Parser, SyntaxNode } from "@lezer/common";
import {
  asyncIntentionProviders,
  quickFixProviders,
  whenSynced,
  type ContributedIntention,
  type EditorDocContext,
} from "@/editor/api";
import type { EditorDiagnostic } from "@/editor/lsp/diagnostics";
import { readManyFileLines } from "@/editor/lsp/files";
import { posToOffset } from "@/editor/lsp/positions";
import { tx } from "@/platform/i18n";
import { call, commands, nextRequestId, type SymbolMatch } from "@/platform/ipc";
import { owner } from ".";
import { graph } from "./moduleGraph";

const missingName = /^(?:use of undeclared identifier|unknown type name|no (?:type|member) named) '([^']+)'/i;
const unresolved =
  /^(?:undeclared_var_use|unknown_typename|no_member|no_type|undeclared_var_use_suggest|unknown_typename_suggest)$/;

function missingAt(view: EditorView, pos: number) {
  let found: EditorDiagnostic | undefined;
  forEachDiagnostic(view.state, (d: EditorDiagnostic, from, to) => {
    if (from > pos || to < pos || d.severity !== "error" || from !== d.from || to !== d.to) return;
    if (unresolved.test(d.problem?.code ?? "") || missingName.test(d.message)) found = d;
  });
  return found;
}

function moduleName(node: SyntaxNode, doc: Text) {
  const name = node.getChild("ModuleName");
  if (!name) return "";
  const base = name
    .getChildren("Identifier")
    .map((part) => doc.sliceString(part.from, part.to))
    .join(".");
  const partition = name.getChild("PartitionName");
  return partition ? base + ":" + doc.sliceString(partition.from, partition.to) : base;
}

// Only place imports in the unconditional preamble, after the named module declaration.
function preamble(doc: Text, top: SyntaxNode) {
  const excluded = new Set<string>();
  let end = 0,
    globalFragment = false,
    prefix = true;
  for (let node = top.firstChild; node; node = node.nextSibling) {
    const item = node.name === "ExportDeclaration" ? node.lastChild! : node;
    if (item.name === "ImportDeclaration") {
      excluded.add(moduleName(item, doc));
    } else if (!prefix) continue;
    else if (item.name === "ModuleDeclaration") {
      if (item.getChild("Access")) {
        prefix = false;
        continue;
      }
      const name = moduleName(item, doc);
      globalFragment = !name;
      excluded.add(name.split(":")[0]!);
    } else if (item.name === "PreprocDirective") {
      if (/^#\s*(?:if|else|elif|endif)/.test(doc.sliceString(item.from, item.to))) return;
    } else if (item.name === "LineComment" || item.name === "BlockComment") {
      if (excluded.size && doc.lineAt(item.from).number !== doc.lineAt(end).number) continue;
    } else {
      prefix = false;
      continue;
    }
    if (prefix) end = node.to;
  }
  if (globalFragment) return;
  const line = doc.lineAt(end);
  const sameLine = !!doc.sliceString(end, line.to).trim();
  const from = sameLine || end === line.from ? end : Math.min(line.to + 1, doc.length);
  return { excluded, from, newline: sameLine && end > line.from };
}

// An index hit can also be a private declaration, a class member or an export in another namespace.
function exported(parser: Parser, lines: string[], module: string, matches: SymbolMatch[], qualified: string) {
  const doc = Text.of(lines);
  const top = parser.parse(doc.toString()).topNode;
  const declaration = top.getChildren("ExportDeclaration").find((n) => n.getChild("ModuleDeclaration"));
  if (!declaration || moduleName(declaration.getChild("ModuleDeclaration")!, doc) !== module) return false;
  const privateStart = top.getChildren("ModuleDeclaration").find((n) => n.getChild("Access"))?.from ?? doc.length;
  return matches.some(({ range, name }) => {
    const pos = posToOffset(doc, range.start);
    const symbol = top.resolveInner(pos, 1);
    if (
      symbol.from < declaration.to ||
      symbol.from >= privateStart ||
      !/^(?:Type)?Identifier$/.test(symbol.name) ||
      doc.sliceString(symbol.from, symbol.to) !== name
    )
      return false;
    let visible = false;
    let fullName = name;
    for (let n = symbol.parent; n; n = n.parent) {
      if (n.name === "ExportDeclaration") visible = true;
      if (
        n.name === "FieldDeclarationList" ||
        (n.name === "CompoundStatement" && n.parent?.name === "FunctionDefinition")
      )
        return false;
      if (n.name === "NamespaceDefinition") {
        const ns = n
          .getChildren("Identifier")
          .map((id) => doc.sliceString(id.from, id.to))
          .join("::");
        if (!ns) return false;
        fullName = ns + "::" + fullName;
      }
    }
    return visible && fullName === qualified;
  });
}

export function moduleImports(ctx: EditorDocContext): Extension {
  if (
    ctx.language !== "cpp" ||
    ctx.readOnly ||
    ctx.virtual ||
    ctx.large ||
    !/\.(?:cpp|cc|cxx|c\+\+|cppm|ixx|mpp)$/i.test(ctx.path)
  )
    return [];
  let cached: { current: () => boolean; from: number; to: number; fix: ContributedIntention } | undefined;

  return [
    asyncIntentionProviders.of(async (view, signal) => {
      cached = undefined;
      const { state } = view;
      const { doc, selection } = state;
      const root = owner(ctx.path);
      const problem = missingAt(view, selection.main.head);
      const parser = state.facet(language)?.parser;
      if (!root || !problem || !parser || state.readOnly || signal.aborted) return [];
      const { from, to } = problem;
      const tree = ensureSyntaxTree(state, doc.length, 20);
      if (!tree) return [];
      let token = tree.resolveInner(from, 1);
      if (!/^(?:Namespace|Type)?Identifier$/.test(token.name) || token.parent?.name === "ModuleName") return [];
      const reported = missingName.exec(problem.message);
      if (reported && reported[1] !== doc.sliceString(token.from, token.to)) return [];
      while (token.parent?.name.startsWith("Scoped")) token = token.parent;
      const qualified = doc.sliceString(token.from, token.to).replace(/\s/g, "").replace(/^::/, "");
      const name = qualified.split("::").at(-1)!;
      const header = preamble(doc, tree.topNode);
      if (!header || from < header.from || !name) return [];
      const current = () =>
        view.dom.isConnected &&
        view.state.doc === doc &&
        !view.state.readOnly &&
        owner(ctx.path) === root &&
        missingAt(view, from) === problem;
      const stale = () => signal.aborted || !current() || !view.state.selection.eq(selection);
      const request = nextRequestId();
      const cancel = () => void commands.cancelRequest(request).catch(() => {});
      signal.addEventListener("abort", cancel);
      try {
        await whenSynced(view);
        if (stale()) return [];
        const symbols = await call(commands.findSymbolsNamed([name], root));
        const matches = symbols.filter((s) => s.name === name && s.path !== ctx.path && owner(s.path) === root);
        if (!matches.length || stale()) return [];
        const groups = await graph(root, "modules", request, ctx);
        if (stale()) return [];
        const candidates = new Map<string, string>();
        for (const group of groups) {
          if (
            header.excluded.has(group.name) ||
            !/^[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{N}_]*)*$/u.test(group.name)
          )
            continue;
          for (const { path, role } of group.links) {
            if (path && (role === "module-interface" || role === "source") && matches.some((s) => s.path === path))
              candidates.set(path, group.name);
          }
        }
        if (!candidates.size) return [];
        const sources = await readManyFileLines([...candidates.keys()]);
        if (stale()) return [];
        const fixes = new Map<string, ContributedIntention>();
        for (const [path, module] of candidates) {
          const lines = sources.get(path);
          const declarations = matches.filter((s) => s.path === path);
          if (!lines || !exported(parser, lines, module, declarations, qualified)) continue;
          const statement = `import ${module};`;
          fixes.set(module, {
            id: "mcpp.import:" + module,
            label: tx`Import '${name}' from '${module}'`,
            quickFix: true,
            supersededBy: (a) => a.title.includes(statement),
            run() {
              if (!current()) return;
              view.dispatch({
                changes: { from: header.from, insert: (header.newline ? "\n" : "") + statement + "\n" },
                userEvent: "input.import",
              });
            },
          });
        }
        const result = [...fixes.values()];
        // Apply Quick Fix picks the first item. Ambiguous imports require a choice in Alt+Enter.
        cached = result.length === 1 ? { current, from, to, fix: result[0]! } : undefined;
        return result;
      } catch {
        return [];
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    }),
    quickFixProviders.of((_, from, to) =>
      cached && from >= cached.from && to <= cached.to && cached.current() ? [cached.fix] : [],
    ),
  ];
}
