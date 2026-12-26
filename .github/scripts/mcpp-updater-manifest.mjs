import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?$/;

export function buildUpdaterManifest({
  version,
  tag,
  repo = "simewei/openidea-mcpp",
  macSig,
  winSig,
  notes = "",
  pubDate = new Date().toISOString(),
}) {
  if (!SEMVER.test(version)) {
    throw Error(`Invalid updater version: ${version}`);
  }
  if (!tag) throw Error("Missing release tag");
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) throw Error(`Invalid GitHub repository: ${repo}`);

  const macSignature = macSig.trim();
  const winSignature = winSig.trim();
  if (!macSignature) throw Error("Empty macOS updater signature");
  if (!winSignature) throw Error("Empty Windows updater signature");

  const baseUrl = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}`;
  const macAsset = `OpenIDEA-MCPP-${version}-macos-aarch64.app.tar.gz`;
  const winAsset = `OpenIDEA-MCPP-${version}-windows-x64-setup.exe`;
  const macEntry = { signature: macSignature, url: `${baseUrl}/${encodeURIComponent(macAsset)}` };
  const winEntry = { signature: winSignature, url: `${baseUrl}/${encodeURIComponent(winAsset)}` };
  const body = notes.trim();

  return {
    version,
    ...(body ? { notes: body, "notes.zh-CN": body } : {}),
    pub_date: pubDate,
    platforms: {
      "darwin-aarch64": macEntry,
      "darwin-aarch64-app": macEntry,
      "windows-x86_64": winEntry,
      "windows-x86_64-nsis": winEntry,
    },
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!flag?.startsWith("--") || value === undefined) throw Error(`Expected --flag value, got ${flag}`);
    args[flag.slice(2)] = value;
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const version = args.version;
  const tag = args.tag ?? `mcpp-v${version}`;
  const repo = args.repo || "simewei/openidea-mcpp";
  const macSig = readFileSync(resolve(args["mac-sig"]), "utf8");
  const winSig = readFileSync(resolve(args["win-sig"]), "utf8");
  const notes = args["notes-file"] ? readFileSync(resolve(args["notes-file"]), "utf8") : "";
  const manifest = buildUpdaterManifest({
    version,
    tag,
    repo,
    macSig,
    winSig,
    notes,
    ...(args["pub-date"] ? { pubDate: args["pub-date"] } : {}),
  });
  const out = resolve(args.out);
  writeFileSync(out, JSON.stringify(manifest, null, 2) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
