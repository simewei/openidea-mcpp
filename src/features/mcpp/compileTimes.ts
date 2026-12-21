import { call, commands } from "@/platform/ipc";
import { ipcPath, isAbsolutePath, isSameOrInside } from "@/platform/paths";
import { basename, dirname, relativePath, samePath } from "@/platform/project";

type CompileTime = { path: string; module?: string; ms: number };

function inside(root: string, raw: string) {
  const path = ipcPath(raw).replaceAll("\\", "/").replace(/^\.\//, "");
  const full = isAbsolutePath(path) ? path : root + "/" + path;
  if (!isSameOrInside(full, root) || full === root) return;
  if (
    relativePath(root, full)
      .split("/")
      .some((part) => !part || part === "." || part === ".." || part.includes(":"))
  )
    return;
  return full;
}

// steps.tsv v2 maps S(step, source) and O(package, step, output). Scan and link steps are separate.
export function compileTimes(root: string, directory: string, steps: string, log: string): CompileTime[] {
  if (!/^# mcpp steps v2(?:\t|\r?\n)/.test(steps) || !/^# ninja log v[567]\r?\n/.test(log)) return [];
  const sources = new Map<string, string>();
  const outputs = new Map<string, string>();
  const modules = new Map<string, string>();
  for (const line of steps.split(/\r?\n/)) {
    const [kind, id, value, output] = line.split("\t");
    if (!id || !value) continue;
    if (kind === "S") {
      const path = inside(root, value);
      if (path && !isSameOrInside(path, root + "/target")) sources.set(id, path);
    } else if (kind === "O" && output && /\.(?:o|obj|pcm)$/i.test(output)) {
      const path = inside(directory, output);
      if (!path) continue;
      outputs.set(path, value);
      if (path.endsWith(".pcm")) modules.set(value, basename(path).slice(0, -4));
    }
  }

  // Ninja appends to this log across incremental builds. A module's .o and .pcm share one interval.
  const latest = new Map<string, CompileTime>();
  for (const line of log.split(/\r?\n/)) {
    const [start, end, , output, command] = line.split("\t");
    if (!output || !command || !start || !end || !/^\d+$/.test(start) || !/^\d+$/.test(end)) continue;
    const key = inside(directory, output);
    const step = key && outputs.get(key);
    const path = step && sources.get(step);
    const ms = Number(end) - Number(start);
    if (path && step && Number.isSafeInteger(ms) && ms >= 0) latest.set(path, { path, module: modules.get(step), ms });
  }
  return [...latest.values()].sort((a, b) => b.ms - a.ms || a.path.localeCompare(b.path));
}

export async function localFile(path: string) {
  const canonical = await call(commands.fsCanonicalize(path)).catch(() => null);
  return !!canonical && samePath(canonical, path);
}

export async function readCompileTimes(root: string, signal: AbortSignal): Promise<CompileTime[]> {
  const target = root + "/target";
  const pointer = target + "/.last-result.json";
  if (!(await localFile(pointer)) || signal.aborted) return [];
  let last;
  try {
    last = JSON.parse(await call(commands.fsReadText(pointer)));
  } catch {
    return [];
  }
  const result = last?.data?.result;
  if (
    last?.kind !== "mcpp.last-result" ||
    last.schemaVersion !== 1 ||
    last.kindVersion !== 1 ||
    typeof result !== "string" ||
    signal.aborted
  )
    return [];
  const record = inside(root, result);
  if (!record || !isSameOrInside(record, target) || basename(record) !== "result.json") return [];
  const directory = dirname(record);
  const files = [directory + "/steps.tsv", directory + "/.ninja_log"];
  if (!(await Promise.all(files.map(localFile))).every(Boolean) || signal.aborted) return [];
  const [steps, log] = await call(commands.fsReadTexts(files));
  return steps && log && !signal.aborted ? compileTimes(root, directory, steps, log) : [];
}
