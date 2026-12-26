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
  winX64Sig,
  winArm64Sig,
  linuxX64Sig,
  linuxArm64Sig,
  notes = "",
  pubDate = new Date().toISOString(),
}) {
  if (!SEMVER.test(version)) {
    throw Error(`Invalid updater version: ${version}`);
  }
  if (!tag) throw Error("Missing release tag");
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) throw Error(`Invalid GitHub repository: ${repo}`);

  const requireSig = (label, value) => {
    const trimmed = String(value ?? "").trim();
    if (!trimmed) throw Error(`Empty ${label} updater signature`);
    return trimmed;
  };

  const baseUrl = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}`;
  const entry = (asset, signature) => ({ signature, url: `${baseUrl}/${encodeURIComponent(asset)}` });

  const macEntry = entry(`OpenIDEA-MCPP-${version}-macos-aarch64.app.tar.gz`, requireSig("macOS", macSig));
  const winX64Entry = entry(`OpenIDEA-MCPP-${version}-windows-x64-setup.exe`, requireSig("Windows x64", winX64Sig));
  const winArm64Entry = entry(
    `OpenIDEA-MCPP-${version}-windows-arm64-setup.exe`,
    requireSig("Windows arm64", winArm64Sig),
  );
  const linuxX64Entry = entry(`OpenIDEA-MCPP-${version}-linux-x86_64.tar.gz`, requireSig("Linux x86_64", linuxX64Sig));
  const linuxArm64Entry = entry(
    `OpenIDEA-MCPP-${version}-linux-aarch64.tar.gz`,
    requireSig("Linux aarch64", linuxArm64Sig),
  );
  const body = notes.trim();

  return {
    version,
    ...(body ? { notes: body, "notes.zh-CN": body } : {}),
    pub_date: pubDate,
    platforms: {
      "darwin-aarch64": macEntry,
      "darwin-aarch64-app": macEntry,
      "windows-x86_64": winX64Entry,
      "windows-x86_64-nsis": winX64Entry,
      "windows-aarch64": winArm64Entry,
      "windows-aarch64-nsis": winArm64Entry,
      "linux-x86_64": linuxX64Entry,
      "linux-aarch64": linuxArm64Entry,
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
  const readSig = (flag) => readFileSync(resolve(args[flag]), "utf8");
  const notes = args["notes-file"] ? readFileSync(resolve(args["notes-file"]), "utf8") : "";
  const manifest = buildUpdaterManifest({
    version,
    tag,
    repo,
    macSig: readSig("mac-sig"),
    winX64Sig: readSig("win-x64-sig"),
    winArm64Sig: readSig("win-arm64-sig"),
    linuxX64Sig: readSig("linux-x64-sig"),
    linuxArm64Sig: readSig("linux-arm64-sig"),
    notes,
    ...(args["pub-date"] ? { pubDate: args["pub-date"] } : {}),
  });
  const out = resolve(args.out);
  writeFileSync(out, JSON.stringify(manifest, null, 2) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
