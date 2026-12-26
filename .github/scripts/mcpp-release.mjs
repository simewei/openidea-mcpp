import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const mac = process.platform === "darwin" && process.arch === "arm64";
if (!mac && !(process.platform === "win32" && process.arch === "x64")) throw Error("Unsupported release platform");
const target = mac ? "aarch64-apple-darwin" : "x86_64-pc-windows-msvc";
const run = (cmd, args, options = {}) => execFileSync(cmd, args, { stdio: "inherit", ...options });
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const { version, bundle, plugins } = read("src-tauri/tauri.conf.json");
const updaterConfig = plugins?.updater;
if (!updaterConfig?.pubkey || !updaterConfig?.endpoints?.length) {
  throw Error("Missing plugins.updater pubkey or endpoints in src-tauri/tauri.conf.json");
}
const hasSigningKey = Boolean(
  process.env.TAURI_SIGNING_PRIVATE_KEY?.trim() || process.env.TAURI_SIGNING_PRIVATE_KEY_PATH?.trim(),
);
if (process.env.MCPP_REQUIRE_UPDATER_SIGNATURE === "1" && !hasSigningKey) {
  throw Error("TAURI_SIGNING_PRIVATE_KEY is required when publishing updater artifacts");
}
const signEnv = {
  ...process.env,
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? "",
};
function signUpdaterAsset(file) {
  run(process.execPath, ["scripts/tauri.ts", "signer", "sign", "--app-version", version, resolve(file)], {
    env: signEnv,
  });
  const sig = readFileSync(file + ".sig", "utf8").trim();
  if (!sig) throw Error("Empty updater signature: " + file + ".sig");
}
const productName = "OpenIDEA MCPP Edition";
const stage = "target/mcpp-desktop";
const service = (path) => join(stage, path);
mkdirSync(service("bin"), { recursive: true });
for (const [folder, url] of [
  [
    "backend",
    "https://github.com/mcpp-community/mcpp-ide/releases/download/v1.6.0/mcpp-ide-1.6.0-openkal-bundle-all.tar.gz",
  ],
  [
    "payload",
    "https://github.com/Sunrisepeak/mcpp-language-server/releases/download/v0.25.0/mcppls-payload-0.25.0.tar.gz",
  ],
]) {
  mkdirSync(service(folder), { recursive: true });
  const archive = "target/" + folder + ".tar.gz";
  run("curl", ["-fLsS", "--retry", "4", "-o", archive, url]);
  run("tar", ["-xzf", archive, "--strip-components", "1", "-C", service(folder)]);
}
for (const file of ["LICENSE", "NOTICE", "THIRD_PARTY_LICENSES.md"]) copyFileSync(file, service(file));
const payload = read(service("payload/payload.json"));
const runner = payload.platforms[mac ? "darwin-arm64" : "win32-x64"].runner;
if (mac) {
  for (const [name, command] of [
    ["mcpp-ide", '"$base/backend/bin/mcpp-ide"'],
    ["mcppls", '"$base/payload/' + runner + '" "$base/payload/' + payload.server.path + '"'],
  ]) {
    writeFileSync(
      service("bin/" + name),
      '#!/bin/sh\nbase="$(CDPATH= cd "$(dirname "$0")/.." && pwd -P)"\nexec ' + command + ' "$@"\n',
      { mode: 0o755 },
    );
  }
} else {
  run("rustc", ["--edition=2024", "-O", ".github/scripts/mcppls-windows.rs", "-o", service("bin/mcppls.exe")]);
}
function checkServices(base) {
  for (const [tool, expected] of [
    [mac ? "bin/mcpp-ide" : "backend/bin/mcpp-ide.exe", "mcpp-ide 1.6.0"],
    [mac ? "bin/mcppls" : "bin/mcppls.exe", "0.25.0"],
  ]) {
    const result = execFileSync(resolve(base, tool), ["--version"], { encoding: "utf8", timeout: 30000 }).trim();
    if (!result.startsWith(expected)) throw Error(tool + ": " + result);
    console.log(tool, result);
  }
}
checkServices(stage);
const config = {
  productName,
  identifier: "io.github.simewei.openidea-mcpp",
  bundle: {
    // Windows enables Tauri's updater artifact build when signing so the NSIS binary is patched and signed;
    // macOS packs and signs the .app.tar.gz after the deep ad-hoc codesign step below.
    createUpdaterArtifacts: !mac && hasSigningKey,
    icon: bundle.icon,
    shortDescription: bundle.shortDescription,
    resources: { "../target/mcpp-desktop/": "mcpp/" },
    ...(!mac && { windows: { nsis: { template: null } } }),
  },
};
const configFile = resolve("target/mcpp-release.json");
writeFileSync(configFile, JSON.stringify(config));
const buildEnv = mac ? { ...process.env } : signEnv;
if (mac) {
  delete buildEnv.TAURI_SIGNING_PRIVATE_KEY;
  delete buildEnv.TAURI_SIGNING_PRIVATE_KEY_PATH;
  delete buildEnv.TAURI_SIGNING_PRIVATE_KEY_PASSWORD;
}
run(
  process.execPath,
  [
    "scripts/tauri.ts",
    "build",
    "--target",
    target,
    "--bundles",
    mac ? "app" : "nsis",
    "--no-sign",
    "--config",
    configFile,
  ],
  { env: buildEnv },
);
const output = "target/" + target + "/release/bundle";
const dir = "release-assets";
mkdirSync(dir, { recursive: true });
const prefix = dir + "/OpenIDEA-MCPP-" + version + (mac ? "-macos-aarch64" : "-windows-x64");
if (mac) {
  const name = productName + ".app";
  const app = output + "/macos/" + name;
  run("lipo", [app + "/Contents/MacOS/openidea", "-verify_arch", "arm64"]);
  checkServices(app + "/Contents/Resources/mcpp");
  run("codesign", ["--force", "--deep", "--sign", "-", app]);
  run("codesign", ["--verify", "--deep", "--strict", app]);
  const tarball = prefix + ".app.tar.gz";
  run("tar", ["-czf", resolve(tarball), "-C", resolve(output, "macos"), name], {
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });
  const firstEntry = execFileSync("tar", ["-tzf", resolve(tarball)], { encoding: "utf8" }).split(/\r?\n/)[0];
  if (!firstEntry?.startsWith(name + "/")) throw Error("Unexpected updater tarball root: " + firstEntry);
  if (hasSigningKey) signUpdaterAsset(tarball);
  const image = "target/mcpp-dmg";
  rmSync(image, { recursive: true, force: true });
  mkdirSync(image, { recursive: true });
  run("ditto", [app, image + "/" + name]);
  run("ln", ["-s", "/Applications", image + "/Applications"]);
  run("hdiutil", ["create", "-volname", productName, "-srcfolder", image, "-format", "UDZO", "-ov", prefix + ".dmg"]);
  run("hdiutil", ["verify", prefix + ".dmg"]);
} else {
  const installers = readdirSync(output + "/nsis").filter((n) => n.endsWith("-setup.exe"));
  if (installers.length !== 1) throw Error("Expected one NSIS installer");
  const binary = readFileSync("target/" + target + "/release/openidea.exe");
  if (binary.readUInt16LE(binary.readUInt32LE(60) + 4) !== 0x8664) throw Error("Expected x64 executable");
  const installer = output + "/nsis/" + installers[0];
  const dest = prefix + "-setup.exe";
  copyFileSync(installer, dest);
  if (hasSigningKey) {
    if (existsSync(installer + ".sig")) {
      copyFileSync(installer + ".sig", dest + ".sig");
      if (!readFileSync(dest + ".sig", "utf8").trim()) throw Error("Empty updater signature: " + dest + ".sig");
    } else {
      signUpdaterAsset(dest);
    }
  }
}
