/**
 * Prepares the release commit: `pnpm release:prepare [2026.12.27-1]` sets the app version in
 * Cargo.toml, package.json and src-tauri/tauri.conf.json (defaulting to today's next
 * `YYYY.M.D-x` release number when omitted), refreshes Cargo.lock, and,
 * when wit/ carries a newer plugin API than the released snapshot, copies wit/*.wit
 * over sdk/rust/openidea-plugin/tests/api/released/ (the release workflow refuses a
 * tag whose wit/ and snapshot versions differ).
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SNAPSHOT = "sdk/rust/openidea-plugin/tests/api/released";

const CALVER = /^([1-9]\d{3})\.([1-9]|1[0-2])\.([1-9]|[12]\d|3[01])-([1-9]\d*)$/;
const SEMVER_THREE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * Parses `2026.12.26-1` (or legacy `0.1.38`) with an optional `mcpp-v` or `v` prefix.
 * Enforces SemVer-safe numeric segments (no leading zeros) and valid calendar dates.
 */
export function parseVersion(arg: string | undefined): string {
  const version = arg?.replace(/^(?:mcpp-)?v/, "");
  if (!version) throw new Error(`expected a version like 2026.12.26-1, got ${arg}`);
  const cal = CALVER.exec(version);
  if (cal) {
    if (!isValidCalendarDate(Number(cal[1]), Number(cal[2]), Number(cal[3]))) {
      throw new Error(`invalid calendar date in version ${arg}`);
    }
    return version;
  }
  if (SEMVER_THREE.test(version)) return version;
  throw new Error(`expected a version like 2026.12.26-1, got ${arg}`);
}

/** SemVer 2.0 comparison matching Cargo and tauri-plugin-updater. */
export function compare(a: string, b: string): number {
  const split = (v: string) => {
    const dash = v.indexOf("-");
    const core = (dash >= 0 ? v.slice(0, dash) : v).split(".").map(Number);
    const pre = dash >= 0 ? v.slice(dash + 1).split(".") : [];
    return { core, pre };
  };
  const x = split(a);
  const y = split(b);
  for (let i = 0; i < 3; i++) {
    if (x.core[i] !== y.core[i]) return x.core[i]! - y.core[i]!;
  }
  if (x.pre.length === 0 && y.pre.length === 0) return 0;
  if (x.pre.length === 0) return 1;
  if (y.pre.length === 0) return -1;
  const len = Math.min(x.pre.length, y.pre.length);
  for (let i = 0; i < len; i++) {
    const p = x.pre[i]!;
    const q = y.pre[i]!;
    if (p === q) continue;
    const pNum = /^\d+$/.test(p);
    const qNum = /^\d+$/.test(q);
    if (pNum && qNum) return Number(p) - Number(q);
    if (pNum !== qNum) return pNum ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return x.pre.length - y.pre.length;
}

/** The line index and value of `version` in `[workspace.package]`. */
function workspaceVersionLine(lines: string[]): { index: number; version: string } {
  const start = lines.findIndex((line) => line.trim() === "[workspace.package]");
  for (let i = start + 1; start >= 0 && i < lines.length && !lines[i]!.startsWith("["); i++) {
    const match = /^version = "([^"]+)"$/.exec(lines[i]!.trim());
    if (match) return { index: i, version: match[1]! };
  }
  throw new Error("Cargo.toml: no version in [workspace.package]");
}

export function cargoVersion(toml: string): string {
  return workspaceVersionLine(toml.split("\n")).version;
}

export function setCargoVersion(toml: string, version: string): string {
  const lines = toml.split("\n");
  const { index } = workspaceVersionLine(lines);
  lines[index] = `version = "${version}"`;
  return lines.join("\n");
}

/** Replaces the top-level `"version"` of a JSON file, keeping its formatting. */
export function setJsonVersion(json: string, version: string): string {
  const current = (JSON.parse(json) as { version?: unknown }).version;
  if (typeof current !== "string") throw new Error("no top-level version");
  return json.replace(`"version": "${current}"`, `"version": "${version}"`);
}

/** `1.2.0` from a `package openidea:plugin@1.2.0;` line. */
export function apiVersion(wit: string): string {
  const match = /^package openidea:plugin@([^;]+);$/m.exec(wit);
  if (!match) throw new Error("no `package openidea:plugin@…;` line");
  return match[1]!;
}

/**
 * Copies `wit/*.wit` over the snapshot when wit/ declares another API version, and
 * returns the versions; leaves the snapshot alone otherwise (no API change to release).
 */
export function syncApiSnapshot(root: string): { from: string; to: string; copied: boolean } {
  const wit = join(root, "wit");
  const snapshot = join(root, SNAPSHOT);
  const to = apiVersion(readFileSync(join(wit, "plugin.wit"), "utf8"));
  const from = apiVersion(readFileSync(join(snapshot, "plugin.wit"), "utf8"));
  if (from === to) return { from, to, copied: false };
  for (const file of readdirSync(snapshot)) if (file.endsWith(".wit")) rmSync(join(snapshot, file));
  for (const file of readdirSync(wit)) if (file.endsWith(".wit")) copyFileSync(join(wit, file), join(snapshot, file));
  return { from, to, copied: true };
}

export function edit(path: string, change: (text: string) => string) {
  const before = readFileSync(path, "utf8");
  const after = change(before);
  if (after === before) throw new Error(`${path}: nothing changed`);
  writeFileSync(path, after);
}

/**
 * Computes today's next `YYYY.M.D-x` version given existing versions/tags (`mcpp-v` or bare).
 */
export function nextDateVersion(existing: readonly string[], now = new Date()): string {
  const prefix = `${now.getFullYear()}.${now.getMonth() + 1}.${now.getDate()}-`;
  let max = 0;
  for (const raw of existing) {
    const clean = raw.trim().replace(/^(?:mcpp-)?v/, "");
    if (!clean.startsWith(prefix)) continue;
    const seq = clean.slice(prefix.length);
    if (/^[1-9]\d*$/.test(seq)) max = Math.max(max, Number(seq));
  }
  return `${prefix}${max + 1}`;
}

function existingReleaseTags(root: string): string[] {
  const git = spawnSync("git", ["tag", "-l", "mcpp-v*"], { cwd: root, encoding: "utf8" });
  if (git.status !== 0) return [];
  return git.stdout.split(/\r?\n/).filter(Boolean);
}

function main() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const current = cargoVersion(readFileSync(join(root, "Cargo.toml"), "utf8"));
  const arg = process.argv[2];
  const version =
    !arg || arg === "--auto" ? nextDateVersion([current, ...existingReleaseTags(root)]) : parseVersion(arg);
  if (compare(version, current) <= 0) throw new Error(`${version} is not newer than the current ${current}`);

  edit(join(root, "Cargo.toml"), (text) => setCargoVersion(text, version));
  edit(join(root, "package.json"), (text) => setJsonVersion(text, version));
  edit(join(root, "src-tauri/tauri.conf.json"), (text) => setJsonVersion(text, version));
  const cargo = spawnSync("cargo", ["update", "--workspace"], { cwd: root, stdio: "inherit" });
  if (cargo.status !== 0) throw new Error("cargo update --workspace failed");
  console.log(`version ${current} -> ${version} (Cargo.toml, Cargo.lock, package.json, tauri.conf.json)`);

  const api = syncApiSnapshot(root);
  console.log(
    api.copied
      ? `plugin API ${api.from} -> ${api.to}: copied wit/*.wit to ${SNAPSHOT}/`
      : `plugin API ${api.to}: unchanged since the last release`,
  );
  console.log(`next: commit as "chore: 发布 OpenIDEA MCPP Edition ${version}", then publish tag mcpp-v${version}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main();
  } catch (error) {
    console.error(`release:prepare: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
