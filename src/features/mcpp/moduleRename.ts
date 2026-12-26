import { ensureSyntaxTree, language } from "@codemirror/language";
import { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { ContributedRename } from "@/editor/api";
import { readManyFileLines } from "@/editor/lsp/files";
import { docOf } from "@/editor/lsp/lsp";
import { comparePos, offsetsToRange } from "@/editor/lsp/positions";
import { tx } from "@/platform/i18n";
import { call, commands, type FileEdit } from "@/platform/ipc";
import { isSameOrInside } from "@/platform/paths";
import { dirname, useProject } from "@/platform/project";
import { mcppConsumers, useMcppMembers } from "@/platform/mcppWorkspace";
import { streamSearch } from "@/platform/textSearch";
import { owner } from ".";
import { moduleLocations } from "./moduleGraph";
import { declarations, moduleUnit } from "./moduleSyntax";
import { cppSources, incomplete, prepareEdits } from "./symbols";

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
  const primary = target.name.split(":")[0]!;
  const part = target.part && (target.relative || offset >= target.part.from) ? target.part : null;
  const from = part?.from ?? target.from,
    to = part?.to ?? target.baseEnd;
  const catalog = useMcppMembers.getState();
  const current = () =>
    useProject.getState().project === project &&
    useMcppMembers.getState() === catalog &&
    owner(ctx.path) === root &&
    docOf(view) === ctx &&
    view.state.doc === doc;
  return {
    from,
    to,
    refused:
      target.plain && !(part && target.role === "module-implementation")
        ? undefined
        : tx("This module name cannot be renamed safely."),
    async edit(newName, request) {
      if (!current()) throw incomplete();
      const next = part ? primary + ":" + newName : newName;
      const sample = Text.of([`export module ${next};`]);
      const parsed = [...declarations(parser.parse(sample.toString()).topNode, sample)];
      if (!/^[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{N}_]*)*$/u.test(newName) || parsed[0]?.name !== next)
        throw new Error(tx("Enter a valid C++ module name."));
      const rows = await moduleLocations(request, ctx.doc);
      if (!current()) throw incomplete();
      const clash = () => new Error(tx`The module name '${newName}' is already in use.`);
      const collision = (name: string) => (part ? name === next : name.split(":")[0] === newName);
      if (rows.some((r) => collision(r.name))) throw clash();
      const refs = rows.filter((r) => r.name.split(":")[0] === primary);
      const interfaces = new Set(refs.filter((r) => r.role === "module-interface").map((r) => r.path));
      const api = interfaces.size === 1 ? [...interfaces][0] : undefined;
      const provider = api && owner(api);
      if (!provider || refs.some((r) => r.path.split("/").includes("..")))
        throw new Error(tx("Rename requires one module interface and all its references in this MCPP project."));
      const { workspace, roots } = mcppConsumers(provider);
      if (!roots.has(root)) throw incomplete();

      // S3 can omit implementation units and unopened consumers. Check editor buffers as well.
      const nested = (
        await Promise.all(["mcpp.toml", "CMakeLists.txt"].map((file) => call(commands.findFilesNamed(file))))
      )
        .flat()
        .map(dirname)
        .filter((dir) => !roots.has(dir) && isSameOrInside(dir, workspace));
      const local = (path: string) => {
        const dir = owner(path);
        return (
          dir && roots.has(dir) && !nested.some((other) => isSameOrInside(other, dir) && isSameOrInside(path, other))
        );
      };
      const paths = new Set([ctx.path, ...refs.map((r) => r.path)]);
      if (![...paths].every(local) || !current()) throw incomplete();
      const summary = await streamSearch(
        request,
        {
          pattern: "\\b(?:import|module)\\b",
          isRegex: true,
          caseSensitive: true,
          wholeWord: false,
          include: cppSources,
          exclude: ["**/target/**", "**/.mcpp/**"],
          scope: { kind: "directory", path: workspace },
          maxMatches: 0,
        },
        ({ path }) => {
          if (local(path)) paths.add(path);
        },
      );
      if (!summary || summary.cancelled || summary.limitHit || !current()) throw incomplete();
      const sources = await readManyFileLines([...paths]);
      const files: Extract<FileEdit, { kind: "edit" }>[] = [];
      const definitions = new Set<string>();
      const required = new Set([primary, target.name]);
      for (const path of paths) {
        const lines = sources.get(path);
        if (!lines) throw incomplete();
        const { doc: text, items } = moduleUnit(parser, lines);
        if (items.some((item) => collision(item.name))) throw clash();
        const hits = items.filter((i) => i.name.split(":")[0] === primary);
        for (const hit of hits) {
          if (!hit.plain || ((hit.part || hit.role !== "import") && owner(path) !== provider)) throw incomplete();
          if (hit.part) required.add(hit.name);
          if (hit.role === "module-interface" || hit.role === "module-partition-interface") {
            if (definitions.has(hit.name)) throw incomplete();
            definitions.add(hit.name);
          }
        }
        for (const ref of refs) {
          if (ref.path !== path) continue;
          if (
            !hits.some(
              (hit) =>
                hit.name === ref.name &&
                hit.role === ref.role &&
                (hit.role !== "import" ||
                  (ref.pos && !comparePos(offsetsToRange(text, hit.from, hit.to).start, ref.pos))),
            )
          )
            throw incomplete();
        }
        const edits = hits.flatMap((hit) => {
          if (part)
            return hit.name === target.name && hit.part
              ? [{ range: offsetsToRange(text, hit.part.from, hit.part.to), new_text: newName }]
              : [];
          return hit.relative ? [] : [{ range: offsetsToRange(text, hit.from, hit.baseEnd), new_text: newName }];
        });
        if (
          path === ctx.path &&
          !edits.some((edit) => !comparePos(edit.range.start, offsetsToRange(doc, from, to).start))
        )
          throw incomplete();
        if (edits.length) files.push({ kind: "edit", path, edits });
      }
      if ([...required].some((name) => !definitions.has(name))) throw incomplete();
      return { edit: await prepareEdits(files, sources, current) };
    },
  };
}
