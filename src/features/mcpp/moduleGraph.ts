import { activeEditor } from "@/editor/api";
import { call, commands, isCancelled, type Pos } from "@/platform/ipc";
import { ipcPath } from "@/platform/paths";
import { relativePath } from "@/platform/project";
import { owner } from ".";

type Location = { name: string; role: string; path: string; pos?: Pos };
export type GraphNode = { id: string; kind: string; source?: string; set?: string; units?: number };
export type Graph = { nodes: GraphNode[]; edges: { from: string; to: string }[] };
export type Link = { name: string; path?: string; role: string; pos?: Pos };
export type Group = { name: string; links: Link[] };

export type GraphKind = "modules" | "packages";
export async function buildGraph(root: string, kind: GraphKind, request: number): Promise<Graph> {
  return JSON.parse(await call(commands.mcppView(root, kind, request)));
}

// mcppls provides editor positions. mcpp-ide also knows the last build without an open document.
export async function graph(root: string, kind: GraphKind, request: number) {
  const ctx = activeEditor()?.ctx;
  if (kind === "modules" && ctx?.language === "cpp" && owner(ctx.path) === root) {
    const live = await call(commands.mcppModuleGraph(request, ctx.doc)).catch((e) => {
      if (isCancelled(e)) throw e;
      return null;
    });
    if (live) {
      const rows: Location[] = JSON.parse(live);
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
    groups.get(edge.to)?.links.push({ name: path ? relativePath(root, path) : edge.from, path, role: "import" });
    if (kind === "packages") groups.get(edge.from)?.links.push({ name: edge.to, role: "dependency" });
  }
  return [...groups.values()];
}
