import { ensureSyntaxTree, language } from "@codemirror/language";
import { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { editorsFor, type UsageQuery, type ContributedRename } from "@/editor/api";
import { docOf } from "@/editor/lsp/lsp";
import { readManyFileLines, withDocument } from "@/editor/lsp/files";
import { comparePos, offsetToPos, offsetsToRange, posToOffset } from "@/editor/lsp/positions";
import { tx } from "@/platform/i18n";
import { call, commands, type FileEdit, type Location, type Pos, type RequestId } from "@/platform/ipc";
import { mcppConsumers, useMcppMembers } from "@/platform/mcppWorkspace";
import { useProject } from "@/platform/project";
import { streamSearch } from "@/platform/textSearch";
import { owner } from ".";
import { moduleUnit } from "./moduleSyntax";

export const cppSources = ["*.cpp,*.cc,*.cxx,*.c++,*.cppm,*.ixx,*.mpp,*.h,*.hpp,*.hh,*.hxx,*.ipp,*.inl,*.tpp"];
export const incomplete = () =>
  new Error(tx("The module graph and project sources do not match. Refresh the project and retry."));

export async function prepareEdits(
  files: Extract<FileEdit, { kind: "edit" }>[],
  sources: Map<string, string[] | null>,
  current: () => boolean,
) {
  if (!files.length || !current()) throw incomplete();
  const paths = files.map((f) => f.path);
  const canonical = await Promise.all(paths.map((path) => call(commands.fsCanonicalize(path))));
  if (canonical.some((p, i) => p !== paths[i]) || !current()) throw incomplete();
  const edit = await call(commands.prepareWorkspaceEdit({ files }));
  const latest = await readManyFileLines(paths);
  if (
    !current() ||
    paths.some((path) => !latest.get(path) || latest.get(path)!.join("\n") !== sources.get(path)?.join("\n"))
  )
    throw incomplete();
  return edit;
}

function identifier(node: SyntaxNode) {
  return node.name === "Identifier" || node.name === "TypeIdentifier";
}

function exportedDeclaration(node: SyntaxNode) {
  if (
    !identifier(node) ||
    !["FunctionDeclarator", "ClassSpecifier", "StructSpecifier", "EnumSpecifier", "UnionSpecifier"].includes(
      node.parent?.name ?? "",
    )
  )
    return false;
  for (let n = node.parent; n; n = n.parent) {
    if (n.name === "ExportDeclaration") return true;
    if (
      n.name === "FieldDeclarationList" ||
      n.name === "ParameterList" ||
      (n.name === "CompoundStatement" && n.parent?.name === "FunctionDefinition")
    )
      return false;
  }
  return false;
}

async function resolveSymbol(doc: number, pos: Pos) {
  // A declaration follows the import even when clangd indexes a different
  // definition with the same spelling in another translation unit.
  const declarations = await call(commands.lspGoto(doc, pos, "declaration", true)).catch(() => []);
  return declarations.length ? declarations : call(commands.lspGoto(doc, pos, "definition", true));
}

// mcppls may index only the active translation unit. Resolve the identity before
// widening: a name match by itself never becomes a reference or an edit.
async function symbolAt(view: EditorView, offset: number) {
  const ctx = docOf(view),
    project = useProject.getState().project;
  if (!ctx || !project?.trusted || ctx.language !== "cpp" || ctx.virtual || ctx.large || !owner(ctx.path)) return;
  const parser = view.state.facet(language)?.parser;
  const { doc } = view.state;
  const tree = ensureSyntaxTree(view.state, doc.lineAt(offset).to, 25);
  if (!parser || !tree) return;
  let token = tree.resolveInner(offset, 1);
  if (!identifier(token)) token = tree.resolveInner(offset, -1);
  if (!identifier(token) || token.parent?.name === "ModuleName") return;
  const name = doc.sliceString(token.from, token.to);
  const catalog = useMcppMembers.getState();
  const current = () =>
    useProject.getState().project === project &&
    view.state.doc === doc &&
    docOf(view) === ctx &&
    catalog === useMcppMembers.getState();
  let path = ctx.path,
    pos = offsetToPos(doc, token.from);
  if (!exportedDeclaration(token)) {
    const locs = await resolveSymbol(ctx.doc, pos);
    if (locs.length !== 1 || !current()) return;
    path = locs[0]!.path;
    pos = locs[0]!.range.start;
  }
  const root = owner(path);
  if (!root || !/\.(?:cppm|mpp|ixx|cpp|cc|cxx|c\+\+)$/i.test(path)) return;
  const lines = path === ctx.path ? doc.toJSON() : (await readManyFileLines([path])).get(path);
  if (!lines || !current()) return;
  const source = moduleUnit(parser, lines);
  const def = source.top.resolveInner(posToOffset(source.doc, pos), 1);
  if (!source.unit?.exported || !exportedDeclaration(def) || source.doc.sliceString(def.from, def.to) !== name) return;
  const definition: Location = { path, range: offsetsToRange(source.doc, def.from, def.to), uri: null };
  const { workspace, roots } = mcppConsumers(root);
  if (!roots.has(owner(ctx.path)!)) return;
  return { definition, name, current, parser, workspace, roots, ctx, token, lines };
}
type SymbolAt = NonNullable<Awaited<ReturnType<typeof symbolAt>>>;

async function references(target: SymbolAt, request: RequestId, replacement?: string) {
  const { name, definition, ctx, workspace, roots, parser, current } = target;
  if (!current()) throw incomplete();
  const paths = new Set([definition.path, ctx.path]);
  const summary = await streamSearch(
    request,
    {
      pattern: name,
      isRegex: false,
      caseSensitive: true,
      wholeWord: true,
      include: cppSources,
      exclude: ["**/target/**", "**/.mcpp/**"],
      scope: { kind: "directory", path: workspace },
      maxMatches: 0,
    },
    ({ path }) => {
      if (roots.has(owner(path) ?? "")) paths.add(path);
    },
  );
  if (!summary || summary.cancelled || !current()) throw incomplete();
  let partial = summary.limitHit;
  const reloading = new Map<string, Promise<null>>();

  const found: Location[] = [];
  const sources = new Map<string, string[] | null>();
  const queue = [...paths];
  let cursor = 0;
  // Bound background document opens, and avoid starting a language service
  // for every package in an unusually large workspace.
  const activeRoots = new Set([owner(ctx.path)]);
  const servers = await call(commands.lspServers()).catch(() => []);
  for (const server of servers) if (server.name === "mcppls" && server.status === "ready") activeRoots.add(server.root);
  let coldRoots = 0;
  const verify = async (id: number, loc: Location, dir: string, lines: string[]) => {
    const wrongToken = (hit: Location) => {
      if (hit.path !== loc.path) return false;
      const { line, col } = hit.range.start;
      return lines[line]?.slice(col, col + name.length) !== name;
    };
    let targets = await resolveSymbol(id, loc.range.start);
    // A stale type lookup can point at the variable beside it after an interface edit.
    if (targets.length === 1 && wrongToken(targets[0]!) && current()) {
      const server = servers.find((s) => s.name === "mcppls" && s.root === dir);
      if (!server) {
        partial = true;
        return;
      }
      let ready = reloading.get(dir);
      if (!ready) {
        ready = call(commands.lspRestart(server.id));
        reloading.set(dir, ready);
      }
      await ready;
      if (!current()) throw incomplete();
      targets = await resolveSymbol(id, loc.range.start);
    }
    if (targets.length !== 1 || wrongToken(targets[0]!)) {
      partial = true;
      return;
    }
    const hit = targets[0]!;
    if (hit.path === definition.path && !comparePos(hit.range.start, definition.range.start)) found.push(loc);
  };
  const worker = async () => {
    while (cursor < queue.length) {
      const path = queue[cursor++]!;
      if (!current()) throw incomplete();
      const dir = owner(path);
      if (!dir || !roots.has(dir)) {
        partial = true;
        continue;
      }
      const lines = sources.get(path);
      if (!lines) {
        partial = true;
        continue;
      }
      const doc = Text.of(lines);
      const text = doc.toString();
      const candidates: Location[] = [];
      const tree = parser.parse(text);
      tree.iterate({
        enter(node) {
          if (!identifier(node.node)) return;
          const word = text.slice(node.from, node.to);
          if (replacement && word === replacement) throw new Error(tx`The name '${replacement}' is already in use.`);
          if (word !== name || node.node.parent?.name === "ModuleName") return;
          const range = offsetsToRange(doc, node.from, node.to);
          if (path === definition.path && !comparePos(range.start, definition.range.start)) return;
          candidates.push({ path, range, uri: null });
        },
      });
      if (!candidates.length) continue;
      if (!activeRoots.has(dir)) {
        if (!editorsFor(path).length && ++coldRoots > 6) {
          partial = true;
          continue;
        }
        activeRoots.add(dir);
      }
      try {
        // oxlint-disable-next-line no-await-in-loop -- at most two open documents and one outstanding lookup per document
        await withDocument(path, async (id) => {
          for (const loc of candidates) {
            if (!current()) throw incomplete();
            // oxlint-disable-next-line no-await-in-loop -- avoid flooding clangd with lookups in a single translation unit
            await verify(id, loc, dir, lines);
          }
        });
      } catch {
        partial = true;
      }
    }
  };
  for (let i = 0; i < queue.length; i += 64) {
    if (!current()) throw incomplete();
    // oxlint-disable-next-line no-await-in-loop -- keep the IPC payload bounded
    const lines = await readManyFileLines(queue.slice(i, i + 64));
    for (const [p, text] of lines) sources.set(p, text);
  }
  if (sources.get(definition.path)?.join("\n") !== target.lines.join("\n")) throw incomplete();
  await Promise.all([worker(), worker()]);
  if (!current()) throw incomplete();
  found.sort((a, b) => a.path.localeCompare(b.path) || comparePos(a.range.start, b.range.start));
  return { found, sources, partial };
}

export async function symbolUsages(query: UsageQuery, request: RequestId) {
  if (!owner(query.path)) return null;
  const editor = editorsFor(query.path).find((e) => e.ctx.doc === query.doc);
  if (!editor) return null;
  const symbol = await symbolAt(editor.view, posToOffset(editor.view.state.doc, query.pos));
  if (!symbol) return null;
  const { found, partial } = await references(symbol, request).catch(() => ({ found: [], partial: true }));
  return {
    locations: found,
    note: partial ? tx("Some C++ references could not be verified. Results may be incomplete.") : null,
  };
}

export async function symbolRename(view: EditorView, offset: number): Promise<ContributedRename | null> {
  if (view.state.readOnly || docOf(view)?.readOnly) return null;
  const symbol = await symbolAt(view, offset);
  if (!symbol) return null;
  return {
    from: symbol.token.from,
    to: symbol.token.to,
    async edit(newName, request) {
      if (
        !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(newName) ||
        symbol.parser.parse("int " + newName + ";").topNode.resolveInner(4, 1).name !== "Identifier"
      )
        throw new Error(tx("Enter a valid C++ identifier."));
      const { found, sources, partial } = await references(symbol, request, newName);
      if (partial) throw new Error(tx("Some C++ references could not be verified. Results may be incomplete."));
      const edits = new Map<string, Extract<FileEdit, { kind: "edit" }>>();
      for (const { path, range } of [symbol.definition, ...found]) {
        const file: Extract<FileEdit, { kind: "edit" }> = edits.get(path) ?? { kind: "edit" as const, path, edits: [] };
        file.edits.push({ range, new_text: newName });
        edits.set(path, file);
      }
      return { edit: await prepareEdits([...edits.values()], sources, symbol.current) };
    },
  };
}
