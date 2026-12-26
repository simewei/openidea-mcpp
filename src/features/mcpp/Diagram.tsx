import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import ELK from "elkjs/lib/elk-api.js";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";
import { tx } from "@/platform/i18n";
import { ipcPath } from "@/platform/paths";
import { basename } from "@/platform/project";
import { Checkbox, Icon, IconButton, SearchField, Select, Toolbar } from "@/ui";
import { editorService, type EditorInput } from "@/workbench/contributions";
import { refresh, useMcpp, type DiagramInput } from ".";
import { buildGraph, moduleDependencies, directDependencies, type Graph } from "./moduleGraph";
import { useMemberOptions } from "./shared";
import { useRead } from "./useRead";
import s from "./Diagram.module.css";

const limit = 300;
function packageLabel(id: string) {
  const at = id.lastIndexOf("@");
  return at > 0 ? ([id.slice(0, at), id.slice(at + 1)] as const) : ([id, ""] as const);
}
const nodeWidth = (id: string) => Math.min(340, Math.max(124, Math.ceil(id.length * 7.7) + 50));

// Module imports and package requests share the workspace's ELK.js layout (EPL-2.0).
export function layoutInput(data: Graph) {
  const nodes = data.nodes;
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
    children: nodes.map((n) => {
      const [name, version] = n.kind === "module" ? [n.id, ""] : packageLabel(n.id);
      return { id: ids.get(n.id)!, width: nodeWidth(name), height: version ? 58 : 42 };
    }),
    edges,
  };
}

// Keep both ends of a dependency together when a graph is too large for one layout.
export function boundedGraph(data: Graph): Graph {
  if (data.nodes.length <= limit) return data;
  const byId = new Set(data.nodes.map((n) => n.id));
  const ids = new Set<string>();
  for (const { from, to } of data.edges) {
    if (!byId.has(from) || !byId.has(to)) continue;
    if (ids.size === limit - 1 && !ids.has(from) && !ids.has(to)) continue;
    ids.add(from);
    ids.add(to);
    if (ids.size === limit) break;
  }
  for (const node of data.nodes) {
    if (ids.size === limit) break;
    ids.add(node.id);
  }
  return {
    nodes: data.nodes.filter((n) => ids.has(n.id)),
    edges: data.edges.filter((e) => ids.has(e.from) && ids.has(e.to)),
  };
}

async function arrange(graph: Graph, signal: AbortSignal) {
  const data = boundedGraph(graph);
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
    const nodes = layout.children!.map(({ id, x, y, width, height }) => ({
      id,
      x,
      y,
      width,
      height,
      node: data.nodes[Number(id.slice(1))]!,
    }));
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
    return { nodes, edges, width: layout.width!, height: layout.height!, cut: graph.nodes.length > limit };
  } finally {
    engine.terminateWorker();
  }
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
  const roots = useMcpp((state) => state.roots);
  const memberOptions = useMemberOptions();
  const { data: raw, notice: loadNotice } = useRead(kind, (id) => buildGraph(root, kind, id), 0, [root, kind]);
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number | "fit" | null>(null);
  const [fit, setFit] = useState(1);
  const [query, setQuery] = useState("");
  const [includeExternal, setExternal] = useState(false);
  const match = query.trim().toLowerCase();
  const graph = useMemo(
    () =>
      raw &&
      (kind === "modules" ? moduleDependencies(raw, root, includeExternal, match) : directDependencies(raw, match)),
    [raw, root, includeExternal, match, kind],
  );
  const { data, notice } = useRead(
    graph ?? "empty",
    (_, signal) => (graph ? arrange(graph, signal) : Promise.resolve(null)),
    match ? 180 : 0,
  );
  const [active, setActive] = useState<string>();
  const marker = useId().replaceAll(":", "");
  const scale = zoom === "fit" ? fit : (zoom ?? Math.max(0.8, fit));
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
  const hits = new Set(data?.nodes.filter(({ node }) => node.id.toLowerCase().includes(match)).map((n) => n.id));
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
        {roots.length > 1 ? (
          <Select
            variant="ghost"
            aria-label={tx("Choose an MCPP project")}
            value={root}
            searchable
            searchPlaceholder={tx("Search members")}
            options={memberOptions}
            onChange={(next) =>
              void editorService().openInput(
                {
                  kind: "mcpp-diagram",
                  key: "mcpp-diagram:" + kind + ":" + next,
                  data: { root: next, kind } satisfies DiagramInput,
                },
                { focus: true },
              )
            }
          />
        ) : (
          <strong title={root}>{basename(root)}</strong>
        )}
        <SearchField
          className={s.search}
          aria-label={tx("Find a graph node")}
          placeholder={kind === "modules" ? tx("Find a module") : tx("Find a graph node")}
          value={query}
          onChange={(value) => {
            setQuery(value);
            setZoom(null);
            setActive(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") viewport.current?.querySelector<HTMLElement>("[data-match=true]")?.focus();
          }}
        />
        {kind === "modules" && (
          <Checkbox
            checked={includeExternal}
            onChange={(value) => {
              setExternal(value);
              setZoom(null);
              setActive(undefined);
            }}
            label={tx("Include external modules")}
          />
        )}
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
          <IconButton title={tx("Fit to window")} icon="maximize" disabled={!data} onClick={() => setZoom("fit")} />
          <IconButton title={tx("Refresh")} icon="refresh" onClick={refresh} />
        </Toolbar>
      </div>
      <div className={s.viewport} ref={viewport}>
        {loadNotice ?? notice}
        {raw && data === null && (
          <div className={s.message}>
            {match
              ? tx("No matches")
              : kind === "modules" && raw.nodes.length
                ? tx("No named modules in this view.")
                : tx("Build the project to load the graph.")}
          </div>
        )}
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
              {data.nodes.map(({ id, x, y, width, height, node }) => {
                const [name, version] = kind === "modules" ? [node.id, ""] : packageLabel(node.id);
                const path = node.source && ipcPath(node.source);
                return (
                  <button
                    type="button"
                    key={id}
                    className={s.node}
                    style={{ left: x, top: y, width, height }}
                    title={path ? node.id + " · " + path : node.id}
                    data-kind={node.kind}
                    data-match={!!match && hits.has(id)}
                    data-dim={!!focus && !visible.has(id)}
                    onPointerEnter={() => setActive(id)}
                    onPointerLeave={() => setActive(undefined)}
                    onFocus={() => setActive(id)}
                    onBlur={() => setActive(undefined)}
                    onClick={() => (path ? void editorService().openFile(path, { focus: true }) : setActive(id))}
                  >
                    <Icon name={kind === "modules" ? "module" : "package"} />
                    <span className={s.label}>
                      <strong>{name}</strong>
                      {version && <small>{version}</small>}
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
          <span>{kind === "modules" ? tx("Module → imported module") : tx("Package → dependency")}</span>
          <span>{tx`${count} nodes · ${links} edges`}</span>
          {kind === "packages" && (
            <span>{raw?.manifestOnly ? tx("Direct declarations from mcpp.toml") : tx("Last package resolution")}</span>
          )}
          {data.cut && <span role="status">{tx`Showing up to ${limit} nodes. Narrow your search.`}</span>}
        </div>
      )}
    </div>
  );
}
