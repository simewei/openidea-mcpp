import { activeEditor } from "@/editor/api";
import { call, commands, isCancelled, type Pos } from "@/platform/ipc";
import { ipcPath, isSameOrInside } from "@/platform/paths";
import { relativePath } from "@/platform/project";
import { owner } from ".";

type Location = { name: string; role: string; path: string; pos?: Pos };
export type GraphNode = { id: string; kind: string; source?: string; set?: string; units?: number };
export type Graph = { manifestOnly?: boolean; nodes: GraphNode[]; edges: { from: string; to: string }[] };
export type Link = { name: string; path?: string; role: string; pos?: Pos };
export type Group = { name: string; links: Link[] };

export type GraphKind = "modules" | "packages";
export async function buildGraph(root: string, kind: GraphKind, request: number): Promise<Graph> {
  return JSON.parse(await call(commands.mcppView(root, kind, request)));
}

export async function moduleLocations(request: number, doc: number): Promise<Location[]> {
  return JSON.parse(await call(commands.mcppModuleGraph(request, doc)));
}

export type ModuleGraphResult = { groups: Group[]; live: boolean };

// mcppls provides editor positions. mcpp-ide also knows the last build without an open document.
export async function moduleGraph(
  root: string,
  request: number,
  ctx = activeEditor()?.ctx,
): Promise<ModuleGraphResult> {
  if (ctx?.language === "cpp" && owner(ctx.path) === root) {
    const rows = await moduleLocations(request, ctx.doc).catch((e) => {
      if (isCancelled(e)) throw e;
      return null;
    });
    if (rows) {
      const groups = new Map<string, Group>();
      for (const { name, path, role, pos } of rows) {
        const group = groups.get(name) ?? { name, links: [] as Link[] };
        group.links.push({ name: relativePath(root, path), role, path, pos });
        groups.set(name, group);
      }
      if (groups.size) {
        return { groups: Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name)), live: true };
      }
    }
  }
  return { groups: await graph(root, "modules", request, undefined), live: false };
}

export async function graph(root: string, kind: GraphKind, request: number, ctx = activeEditor()?.ctx) {
  if (kind === "modules" && ctx?.language === "cpp" && owner(ctx.path) === root) {
    const rows = await moduleLocations(request, ctx.doc).catch((e) => {
      if (isCancelled(e)) throw e;
      return null;
    });
    if (rows) {
      const groups = new Map<string, Group>();
      for (const { name, path, role, pos } of rows) {
        const group = groups.get(name) ?? { name, links: [] as Link[] };
        group.links.push({ name: relativePath(root, path), role, path, pos });
        groups.set(name, group);
      }
      if (groups.size) return Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name));
    }
  }
  const data = await buildGraph(root, kind, request);
  const groups = new Map<string, Group>();
  const nodes = new Map(data.nodes.map((n) => [n.id, n]));
  for (const node of data.nodes) {
    if (kind === "modules" && node.kind === "unit") continue;
    const path = node.source && ipcPath(node.source);
    groups.set(node.id, {
      name: node.id,
      links: path ? [{ path, name: relativePath(root, path), role: "source" }] : [],
    });
  }
  for (const edge of data.edges) {
    const from = nodes.get(edge.from);
    const path = from?.source && ipcPath(from.source);
    groups.get(edge.to)?.links.push({
      name: path ? relativePath(root, path) : edge.from,
      path,
      role: kind === "packages" ? "dependent" : "import",
    });
    if (kind === "packages") groups.get(edge.from)?.links.push({ name: edge.to, role: "dependency" });
  }
  return [...groups.values()];
}

// mcpp-ide also emits translation units for import locations. Only named modules own diagram edges.
export function moduleDependencies(graph: Graph, root: string, includeExternal: boolean, query: string): Graph {
  const modules = graph.nodes.filter(
    (n) => n.kind === "module" && (includeExternal || !n.source || isSameOrInside(ipcPath(n.source), root)),
  );
  return directDependencies({ nodes: modules, edges: graph.edges }, query);
}

export function directDependencies(graph: Graph, query: string): Graph {
  const named = new Set(graph.nodes.map((n) => n.id));
  const matches = new Set(graph.nodes.filter((n) => !query || n.id.toLowerCase().includes(query)).map((n) => n.id));
  const visible = new Set(matches);
  const edges = graph.edges.filter(({ from, to }) => {
    if (!named.has(from) || !named.has(to) || from === to || (!matches.has(from) && !matches.has(to))) return false;
    visible.add(from);
    visible.add(to);
    return true;
  });
  return { nodes: graph.nodes.filter((n) => visible.has(n.id)), edges };
}
