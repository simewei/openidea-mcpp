import { ensureSyntaxTree, language } from "@codemirror/language";
import { forEachDiagnostic } from "@codemirror/lint";
import { EditorState, Text, type Extension } from "@codemirror/state";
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
import type { CompletionSource } from "@codemirror/autocomplete";
import { mcppScope, useMcppMembers } from "@/platform/mcppWorkspace";
import { moduleName, moduleUnit, publicInterface, type Unit } from "./moduleSyntax";
import { graph, moduleLocations, type Group } from "./moduleGraph";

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
function exported({ doc, top }: Unit, module: string, matches: SymbolMatch[], qualified: string) {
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

// A partition can supply a declaration, but importers outside its module need
// the primary interface. Check every export import against the actual source.
async function suggestions(
  parser: Parser,
  matches: SymbolMatch[],
  groups: Group[],
  excluded: Set<string>,
  qualified?: string,
) {
  const paths = new Map<string, string>();
  const primaries = new Set<string>();
  const hits = new Set(matches.map((m) => m.path));
  const owners = new Set(matches.map((m) => owner(m.path)));
  for (const group of groups) {
    const primary = group.name.split(":")[0]!;
    if (excluded.has(primary) || !/^[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{N}_]*)*$/u.test(primary)) continue;
    for (const link of group.links)
      if (
        link.path &&
        owners.has(owner(link.path)) &&
        ["module-interface", "module-partition-interface", "source"].includes(link.role)
      ) {
        paths.set(link.path, group.name);
        if (hits.has(link.path)) primaries.add(primary);
      }
  }
  const choices = new Map<string, Set<string>>();
  if (!primaries.size) return choices;
  const files = [...paths.keys()].filter((path) => primaries.has(paths.get(path)!.split(":")[0]!));
  const text = await readManyFileLines(files);
  const byMember = new Map<string, Map<string, Unit>>();
  const duplicate = new Set<string>();
  for (const path of files) {
    const lines = text.get(path),
      root = owner(path);
    if (!lines || !root) continue;
    const source = moduleUnit(parser, lines);
    const name = source.unit?.name;
    if (!name || name !== paths.get(path) || !source.unit?.exported) continue;
    const units = byMember.get(root) ?? new Map<string, Unit>();
    if (units.has(name)) duplicate.add(name.split(":")[0]!);
    units.set(name, source);
    byMember.set(root, units);
  }
  const seen = new Set<string>();
  for (const units of byMember.values())
    for (const key of units.keys()) {
      if (seen.has(key)) duplicate.add(key.split(":")[0]!);
      seen.add(key);
    }
  for (const match of matches) {
    const name = paths.get(match.path);
    const units = byMember.get(owner(match.path) ?? "");
    if (!name || !units) continue;
    const source = units.get(name);
    const primary = publicInterface(name, units);
    if (!primary || duplicate.has(primary) || !source || !exported(source, name, [match], qualified ?? match.name))
      continue;
    const list = choices.get(match.name) ?? new Set<string>();
    list.add(primary);
    choices.set(match.name, list);
  }
  return choices;
}

function importCompletion(ctx: EditorDocContext): CompletionSource {
  return async (input) => {
    const word = input.matchBefore(/[\p{L}_][\p{L}\p{N}_]*/u);
    const root = owner(ctx.path);
    if (!word || !root || (!input.explicit && word.text.length < 3) || !input.view || input.state.readOnly) return null;
    const { state } = input;
    const tree = ensureSyntaxTree(state, input.pos, 20),
      parser = state.facet(language)?.parser;
    if (!tree || !parser || !/^(?:Type)?Identifier$/.test(tree.resolveInner(input.pos, -1).name)) return null;
    const header = preamble(state.doc, tree.topNode);
    if (
      !header ||
      header.from > word.from ||
      /(?:\.|->|::)$/.test(state.sliceDoc(Math.max(0, word.from - 2), word.from))
    )
      return null;
    const catalog = useMcppMembers.getState();
    const stale = () =>
      input.aborted ||
      input.view?.state.doc !== state.doc ||
      owner(ctx.path) !== root ||
      catalog !== useMcppMembers.getState();
    const { visible } = mcppScope(root, ctx.path);
    const id = nextRequestId();
    input.addEventListener("abort", () => void commands.cancelRequest(id).catch(() => {}));
    try {
      const symbols = await call(commands.findSymbols(word.text, "all", 80));
      const matches = symbols.filter(
        (s) => s.name.startsWith(word.text) && s.path !== ctx.path && visible.has(owner(s.path) ?? ""),
      );
      if (stale() || !matches.length) return null;
      const rows = await moduleLocations(id, ctx.doc);
      const groups = rows
        .filter((r) => r.role === "module-interface" || r.role === "module-partition-interface")
        .map((r) => ({ name: r.name, links: [r] }));
      if (stale()) return null;
      const choices = await suggestions(parser, matches, groups, header.excluded);
      if (stale()) return null;
      const options = [...choices].flatMap(([label, modules]) =>
        [...modules].map((module) => ({
          label,
          detail: "import " + module + ";",
          boost: -5,
          apply(view: EditorView, _completion: unknown, from: number, to: number) {
            if (
              view.state.doc !== state.doc ||
              view.state.readOnly ||
              owner(ctx.path) !== root ||
              catalog !== useMcppMembers.getState()
            )
              return;
            const insert = (header.newline ? "\n" : "") + "import " + module + ";\n";
            view.dispatch({
              changes: [
                { from: header.from, insert },
                { from, to, insert: label },
              ],
              selection: { anchor: from + insert.length + label.length },
              userEvent: "input.complete",
            });
          },
        })),
      );
      return options.length ? { from: word.from, options } : null;
    } catch {
      return null;
    }
  };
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

  const completion = importCompletion(ctx);
  return [
    EditorState.languageData.of(() => [{ openideaCompletion: completion }]),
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
      const catalog = useMcppMembers.getState();
      const current = () =>
        catalog === useMcppMembers.getState() &&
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
        const { workspace, visible } = mcppScope(root, ctx.path);
        let symbols = await call(commands.findSymbolsNamed([name], workspace));
        // The project index limits exact-name queries to 50 symbols. A common
        // name in unrelated members must not crowd out the visible packages.
        if (symbols.length === 50 && !stale()) {
          for (const folder of visible) {
            if (folder === workspace) continue;
            if (stale()) return [];
            // oxlint-disable-next-line no-await-in-loop -- limit work when a newer intention replaces this query
            const local = await call(commands.findSymbolsNamed([name], folder));
            symbols = symbols
              .filter((s) => owner(s.path) !== folder)
              .concat(local.filter((s) => owner(s.path) === folder));
          }
        }
        const matches = symbols.filter(
          (s) => s.name === name && s.path !== ctx.path && visible.has(owner(s.path) ?? ""),
        );
        if (!matches.length || stale()) return [];
        const groups = await graph(root, "modules", request, ctx);
        if (stale()) return [];
        const choices = await suggestions(parser, matches, groups, header.excluded, qualified);
        if (stale()) return [];
        const fixes = new Map<string, ContributedIntention>();
        for (const module of [...(choices.get(name) ?? [])].sort()) {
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
