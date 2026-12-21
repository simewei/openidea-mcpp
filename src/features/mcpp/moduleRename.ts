import { ensureSyntaxTree, language } from "@codemirror/language";
import { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import type { ContributedRename } from "@/editor/api";
import { readManyFileLines } from "@/editor/lsp/files";
import { docOf } from "@/editor/lsp/lsp";
import { comparePos, offsetsToRange } from "@/editor/lsp/positions";
import { tx } from "@/platform/i18n";
import { call, commands, type FileEdit } from "@/platform/ipc";
import { isSameOrInside } from "@/platform/paths";
import { dirname, useProject } from "@/platform/project";
import { streamSearch } from "@/platform/textSearch";
import { owner } from ".";
import { moduleLocations } from "./moduleGraph";

function* declarations(top: SyntaxNode, doc: Text) {
  for (let node = top.firstChild; node; node = node.nextSibling) {
    const exported = node.name === "ExportDeclaration";
    const item = exported ? node.lastChild! : node;
    const role = item.name === "ImportDeclaration" ? "import" : exported ? "module-interface" : "module-implementation";
    if (item.name !== "ModuleDeclaration" && item.name !== "ImportDeclaration") continue;
    const span = item.getChild("ModuleName");
    if (!span) continue;
    const { from, to } = span;
    const name = span
      .getChildren("Identifier")
      .map((id) => doc.sliceString(id.from, id.to))
      .join(".");
    const plain = !!name && !span.getChild("PartitionName") && doc.sliceString(from, to).replace(/\s/g, "") === name;
    yield { name, role, from, to, plain };
  }
}

const incomplete = () =>
  new Error(tx("The module graph and project sources do not match. Refresh the project and retry."));
const partition = () => tx("Rename is unavailable for modules with partitions or comments inside the name.");

export async function moduleRename(view: EditorView, offset: number): Promise<ContributedRename | null> {
  const ctx = docOf(view);
  if (!ctx || ctx.language !== "cpp" || ctx.virtual || ctx.readOnly || ctx.large || view.state.readOnly) return null;
  const root = owner(ctx.path);
  const project = useProject.getState().project;
  if (!root || !project?.trusted) return null;
  const { doc } = view.state;
  const parser = view.state.facet(language)?.parser;
  const top = ensureSyntaxTree(view.state, doc.lineAt(offset).to, 30)?.topNode;
  if (!top || !parser) return null;
  const target = [...declarations(top, doc)].find(({ from, to }) => from <= offset && offset <= to);
  if (!target) return null;
  const { name, from, to } = target;
  const current = () =>
    useProject.getState().project === project &&
    owner(ctx.path) === root &&
    docOf(view) === ctx &&
    view.state.doc === doc;
  return {
    from,
    to,
    refused: target.plain ? undefined : partition(),
    async edit(newName, request) {
      if (!current()) throw incomplete();
      const sample = Text.of([`export module ${newName};`]);
      const parsed = [...declarations(parser.parse(sample.toString()).topNode, sample)];
      if (!/^[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{N}_]*)*$/u.test(newName) || parsed[0]?.name !== newName)
        throw new Error(tx("Enter a valid C++ module name."));
      const rows = await moduleLocations(request, ctx.doc);
      if (!current()) throw incomplete();
      const clash = () => new Error(tx`The module name '${newName}' is already in use.`);
      if (rows.some((r) => r.name.split(":")[0] === newName)) throw clash();
      if (rows.some((r) => r.name.startsWith(name + ":"))) throw new Error(partition());
      const refs = rows.filter((r) => r.name === name);
      const interfaces = new Set(refs.filter((r) => r.role === "module-interface").map((r) => r.path));
      if (interfaces.size !== 1 || refs.some((r) => owner(r.path) !== root || r.path.split("/").includes("..")))
        throw new Error(tx("Rename requires one module interface and all its references in this MCPP project."));

      // mcppls S3 can omit implementation units. Include editor buffers via Find in Files.
      const nested = (
        await Promise.all(["mcpp.toml", "CMakeLists.txt"].map((file) => call(commands.findFilesNamed(file))))
      )
        .flat()
        .map(dirname)
        .filter((dir) => dir !== root && isSameOrInside(dir, root));
      const local = (path: string) => owner(path) === root && !nested.some((dir) => isSameOrInside(path, dir));
      const paths = new Set([ctx.path, ...refs.map((r) => r.path)]);
      if (![...paths].every(local) || !current()) throw incomplete();
      const summary = await streamSearch(
        request,
        {
          pattern: "\\b(?:import|module)\\b",
          isRegex: true,
          caseSensitive: true,
          wholeWord: false,
          include: ["*.cpp,*.cc,*.cxx,*.c++,*.cppm,*.ixx,*.mpp,*.h,*.hpp,*.hh,*.hxx,*.h++,*.ipp,*.inl,*.tpp"],
          exclude: ["**/target/**", "**/.mcpp/**"],
          scope: { kind: "directory", path: root },
          maxMatches: 0,
        },
        ({ path }) => {
          if (local(path)) paths.add(path);
        },
      );
      if (!summary || summary.cancelled || summary.limitHit || !current()) throw incomplete();
      const sources = await readManyFileLines([...paths]);
      const files: Extract<FileEdit, { kind: "edit" }>[] = [];
      let definitions = 0;
      for (const path of paths) {
        const lines = sources.get(path);
        if (!lines) throw incomplete();
        const text = Text.of(lines);
        const items = [...declarations(parser.parse(text.toString()).topNode, text)];
        if (items.some((item) => item.name === newName)) throw clash();
        const hits = items.filter((item) => item.name === name);
        if (
          hits.some((item) => !item.plain) ||
          (hits.some((item) => item.role !== "import") && items.some((item) => !item.name))
        )
          throw new Error(partition());
        const matches = hits.map((item) => ({ role: item.role, range: offsetsToRange(text, item.from, item.to) }));
        for (const ref of refs) {
          if (ref.path !== path) continue;
          if (
            !matches.some(
              ({ role, range }) =>
                role === ref.role && (role !== "import" || (ref.pos && !comparePos(range.start, ref.pos))),
            )
          )
            throw incomplete();
        }
        if (path === ctx.path && !hits.some((item) => item.from === from && item.to === to)) throw incomplete();
        definitions += hits.filter((item) => item.role === "module-interface").length;
        if (matches.length)
          files.push({ kind: "edit", path, edits: matches.map(({ range }) => ({ range, new_text: newName })) });
      }
      if (definitions !== 1 || !current()) throw incomplete();
      const changed = files.map((f) => f.path);
      const canonical = await Promise.all(changed.map((path) => call(commands.fsCanonicalize(path))));
      if (canonical.some((path, i) => path !== changed[i])) throw incomplete();
      const edit = await call(commands.prepareWorkspaceEdit({ files }));
      const latest = await readManyFileLines(changed);
      if (!current() || changed.some((path) => latest.get(path)?.join("\n") !== sources.get(path)?.join("\n")))
        throw incomplete();
      return { edit };
    },
  };
}
