import { useId, useLayoutEffect, useRef, useState } from "react";
import ELK from "elkjs/lib/elk-api.js";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";
import { tx } from "@/platform/i18n";
import { ipcPath } from "@/platform/paths";
import { basename, relativePath } from "@/platform/project";
import { Icon, IconButton, SearchField, Toolbar } from "@/ui";
import { editorService, type EditorInput } from "@/workbench/contributions";
import { refresh, useMcpp, type DiagramInput } from ".";
import { buildGraph, type Graph, type GraphNode } from "./moduleGraph";
import { useRead } from "./useRead";
import s from "./Diagram.module.css";

const limit = 300;
const width = 188,
  height = 62;

// mcpp-ide graph/modules and graph/packages, laid out by the workspace's ELK.js (EPL-2.0).
export function layoutInput(data: Graph) {
  const nodes = data.nodes.slice(0, limit);
  const ids = new Map(nodes.map((n, i) => [n.id, "n" + i]));
  const edges = data.edges.flatMap(({ from, to }, i) => {
    const source = ids.get(from),
      target = ids.get(to);
    return source && target ? [{ id: "e" + i, sources: [source], targets: [target] }] : [];
  });
  return {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.spacing.nodeNode": "36",
      "elk.layered.spacing.nodeNodeBetweenLayers": "64",
      "elk.padding": "[top=24,left=24,bottom=24,right=24]",
    },
    children: nodes.map((n) => ({ id: ids.get(n.id)!, width, height })),
    edges,
  };
}

async function arrange(data: Graph, signal: AbortSignal) {
  signal.throwIfAborted();
  const input = layoutInput(data);
  if (!input.children.length) return null;
  const worker = new Worker(workerUrl);
  const engine = new ELK({ workerFactory: () => worker });
  try {
    const layout = await Promise.race([
      engine.layout(input),
      new Promise<never>((_, reject) => {
        worker.onerror = () => reject(new Error(tx("Could not lay out the dependency graph.")));
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
    ]);
    const nodes = layout.children!.map(({ id, x, y }) => ({ id, x, y, node: data.nodes[Number(id.slice(1))]! }));
    const edges = (layout.edges ?? []).flatMap((edge) =>
      (edge.sections ?? []).map((section) => ({
        id: section.id,
        from: edge.sources[0]!,
        to: edge.targets[0]!,
        points: [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]
          .map((p) => p.x + "," + p.y)
          .join(" "),
      })),
    );
    return { nodes, edges, width: layout.width!, height: layout.height!, cut: data.nodes.length > limit };
  } finally {
    engine.terminateWorker();
  }
}

function describe(node: GraphNode, root: string) {
  const path = node.source && ipcPath(node.source);
  const name = node.kind === "unit" && path ? basename(path) : node.id;
  const detail = path
    ? relativePath(root, path)
    : node.kind === "external"
      ? tx("External module")
      : node.kind || tx("Package");
  return { name, path, detail };
}

export function Diagram({ input }: { input: EditorInput }) {
  const { root, kind } = input.data as DiagramInput;
  const available = useMcpp((state) => state.roots.includes(root));
  return available ? (
    <GraphPage key={input.key} root={root} kind={kind} />
  ) : (
    <div className={s.message}>{tx("This MCPP project is unavailable.")}</div>
  );
}

function GraphPage({ root, kind }: DiagramInput) {
  const { data, notice } = useRead(kind, async (id, signal) => arrange(await buildGraph(root, kind, id), signal));
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [fit, setFit] = useState(1);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string>();
  const marker = useId().replaceAll(":", "");
  const scale = zoom ?? fit;
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || !data) return;
    const measure = () => {
      if (el.clientWidth && el.clientHeight)
        setFit(Math.min(1, el.clientWidth / data.width, el.clientHeight / data.height));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [data]);
  const match = query.trim().toLowerCase();
  const hits = new Set(
    data?.nodes
      .filter(({ node }) => [node.id, node.source, node.set].some((t) => t?.toLowerCase().includes(match)))
      .map((n) => n.id),
  );
  const focus = active && data?.nodes.some((n) => n.id === active) ? new Set([active]) : match ? hits : null;
  const visible = new Set(focus);
  for (const e of data?.edges ?? [])
    if (focus?.has(e.from) || focus?.has(e.to)) {
      visible.add(e.from);
      visible.add(e.to);
    }
  const count = data?.nodes.length ?? 0,
    links = data?.edges.length ?? 0;
  return (
    <div className={s.page} data-mcpp-graph={kind}>
      <div className={s.header}>
        <strong title={root}>{basename(root)}</strong>
        <SearchField
          className={s.search}
          aria-label={tx("Find a graph node")}
          placeholder={tx("Find a graph node")}
          value={query}
          onChange={setQuery}
          onKeyDown={(e) => {
            if (e.key === "Enter") viewport.current?.querySelector<HTMLElement>("[data-match=true]")?.focus();
          }}
        />
        <Toolbar className={s.actions} aria-label={tx("Dependency graph")}>
          <IconButton
            title={tx("Zoom out")}
            icon="zoom-out"
            disabled={!data || scale <= 0.1}
            onClick={() => setZoom(Math.max(0.1, scale / 1.25))}
          />
          <span>{Math.round(scale * 100)}%</span>
          <IconButton
            title={tx("Zoom in")}
            icon="zoom-in"
            disabled={!data || scale >= 3}
            onClick={() => setZoom(Math.min(3, Math.max(0.1, scale * 1.25)))}
          />
          <IconButton title={tx("Fit to window")} icon="maximize" disabled={!data} onClick={() => setZoom(null)} />
          <IconButton title={tx("Refresh")} icon="refresh" onClick={refresh} />
        </Toolbar>
      </div>
      <div className={s.viewport} ref={viewport}>
        {notice}
        {data === null && <div className={s.message}>{tx("Build the project and refresh to load the graph.")}</div>}
        {data && (
          <div className={s.sheet} style={{ width: data.width * scale, height: data.height * scale }}>
            <div
              className={s.canvas}
              style={{ width: data.width, height: data.height, transform: "scale(" + scale + ")" }}
            >
              <svg width={data.width} height={data.height} aria-hidden="true">
                <defs>
                  <marker
                    id={marker}
                    viewBox="0 0 10 10"
                    refX="10"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto"
                  >
                    <path d="M0 0 L10 5 L0 10 Z" fill="var(--link)" />
                  </marker>
                </defs>
                {data.edges.map((e) => (
                  <polyline
                    key={e.id}
                    points={e.points}
                    className={s.edge}
                    data-dim={!!focus && !focus.has(e.from) && !focus.has(e.to)}
                    markerEnd={"url(#" + marker + ")"}
                  />
                ))}
              </svg>
              {data.nodes.map(({ id, x, y, node }) => {
                const { path, name, detail } = describe(node, root);
                return (
                  <button
                    type="button"
                    key={id}
                    className={s.node}
                    style={{ left: x, top: y, width, height }}
                    title={path || node.id}
                    data-kind={node.kind}
                    data-match={!!match && hits.has(id)}
                    data-dim={!!focus && !visible.has(id)}
                    onPointerEnter={() => setActive(id)}
                    onPointerLeave={() => setActive(undefined)}
                    onFocus={() => setActive(id)}
                    onBlur={() => setActive(undefined)}
                    onClick={() => (path ? void editorService().openFile(path, { focus: true }) : setActive(id))}
                  >
                    <Icon
                      name={
                        path
                          ? node.kind === "unit"
                            ? "file-cpp"
                            : "module"
                          : node.kind === "external"
                            ? "library"
                            : "package"
                      }
                    />
                    <span>
                      <strong>{name}</strong>
                      <small>{detail}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {data && (
        <div className={s.footer}>
          <span>{kind === "modules" ? tx("Importer → imported module") : tx("Package → dependency")}</span>
          <span>{tx`${count} nodes · ${links} edges`}</span>
          {match && !hits.size && <span role="status">{tx("No matches")}</span>}
          {data.cut && <span role="status">{tx`Showing the first ${limit} nodes.`}</span>}
        </div>
      )}
    </div>
  );
}
