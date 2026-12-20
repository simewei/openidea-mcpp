/** Local Apple Silicon preview with the two official service directories. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { dogfoodTauriConfig } from "./dogfood.ts";

const [backend, payload] = process.argv.slice(2);
if (!backend || !payload || process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error("Usage on macOS arm64: node scripts/mcpp-macos.ts <mcpp-ide bundle> <mcppls payload>");
}

const root = resolve(import.meta.dirname, "..");
const desktop = join(root, "src-tauri");
const manifest = JSON.parse(readFileSync(join(payload, "payload.json"), "utf8"));
const runner = manifest.platforms["darwin-arm64"].runner;
const image = manifest.server.path;
const version = (file: string, args: string[]) =>
  execFileSync(file, [...args, "--version"], { encoding: "utf8" }).trim();
const backendVersion = version(resolve(backend, "bin/mcpp-ide"), []);
const serverVersion = version(resolve(payload, runner), [resolve(payload, image)]);
if (!backendVersion.startsWith("mcpp-ide 1.6.") || serverVersion !== "0.25.0") {
  throw new Error("Expected mcpp-ide 1.6.x and mcppls 0.25.0");
}

const { bundle } = JSON.parse(readFileSync(join(desktop, "tauri.conf.json"), "utf8"));
const config = dogfoodTauriConfig("OpenIDEA MCPP Edition", bundle.icon);
const target = join(root, "target");
mkdirSync(target, { recursive: true });
const launchers = mkdtempSync(join(target, "mcpp-bin-"));
try {
  const service = (name: string, args: string[]) => {
    const paths = args.map((file) => {
      if (!/^[a-zA-Z0-9._/-]+$/.test(file) || file.split("/").includes("..")) throw new Error(file);
      return '"$base/' + file + '"';
    });
    writeFileSync(
      join(launchers, name),
      [
        "#!/bin/sh",
        'base="$(CDPATH= cd "$(dirname "$0")/.." && pwd -P)" || exit 1',
        "exec " + paths.join(" ") + ' "$@"',
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
  };
  service("mcpp-ide", ["backend/bin/mcpp-ide"]);
  service("mcppls", ["payload/" + runner, "payload/" + image]);
  const resources = {
    [relative(desktop, resolve(backend))]: "mcpp/backend/",
    [relative(desktop, resolve(payload))]: "mcpp/payload/",
    [relative(desktop, launchers)]: "mcpp/bin/",
  };
  const preview = { ...config, identifier: "ai.l0ng.openidea.mcpp.preview", bundle: { ...config.bundle, resources } };
  execFileSync(
    process.execPath,
    [
      join(root, "scripts/tauri.ts"),
      "build",
      "--debug",
      "--bundles",
      "app",
      "--no-sign",
      "--config",
      JSON.stringify(preview),
    ],
    {
      cwd: root,
      stdio: "inherit",
    },
  );
} finally {
  rmSync(launchers, { recursive: true, force: true });
}
