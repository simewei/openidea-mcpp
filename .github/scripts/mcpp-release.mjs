import { execFileSync } from "node:child_process";
import { copyFileSync, readdirSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const mac = process.platform === "darwin" && process.arch === "arm64";
const linux = process.platform === "linux" && ["x64", "arm64"].includes(process.arch);
if (!linux && !mac && !(process.platform === "win32" && ["arm64", "x64"].includes(process.arch))) throw Error("Unsupported release platform");
const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
const target = linux ? arch + "-unknown-linux-gnu" : mac ? "aarch64-apple-darwin" : arch + "-pc-windows-msvc";
const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const { version, bundle } = read("src-tauri/tauri.conf.json");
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
const runner = payload.platforms[linux ? "linux-" + process.arch : mac ? "darwin-arm64" : "win32-x64"].runner;
if (mac || linux) {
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
    [mac || linux ? "bin/mcpp-ide" : "backend/bin/mcpp-ide.exe", "mcpp-ide 1.6.0"],
    [mac || linux ? "bin/mcppls" : "bin/mcppls.exe", "0.25.0"],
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
    createUpdaterArtifacts: false,
    icon: bundle.icon,
    shortDescription: bundle.shortDescription,
    resources: { "../target/mcpp-desktop/": "mcpp/" },
    ...(!linux && !mac && { windows: { nsis: { template: null } } }),
  },
  plugins: { updater: { endpoints: [] } },
};
const configFile = resolve("target/mcpp-release.json");
writeFileSync(configFile, JSON.stringify(config));
run(process.execPath, [
  "scripts/tauri.ts",
  "build",
  "--target",
  target,
  ...(linux ? ["--no-bundle"] : ["--bundles", mac ? "app" : "nsis"]),
  "--no-sign",
  "--config",
  configFile,
]);
const output = "target/" + target + "/release/bundle";
const dir = "release-assets";
mkdirSync(dir, { recursive: true });
const base = dir + "/OpenIDEA-MCPP-" + version;
if (linux) {
  const root = "target/openidea-mcpp";
  mkdirSync(root, { recursive: true });
  run("cp", ["-a", stage, root + "/mcpp"]);
  run("install", ["-m755", "target/" + target + "/release/openidea", root + "/openidea"]);
  checkServices(root + "/mcpp");
  run("tar", ["-czf", base + "-linux-" + arch + ".tar.gz", "-C", "target", "openidea-mcpp"]);
  process.exit(0);
}
const prefix = base + (mac ? "-macos-aarch64" : "-windows-" + process.arch);
if (mac) {
  const name = productName + ".app";
  const app = output + "/macos/" + name;
  run("lipo", [app + "/Contents/MacOS/openidea", "-verify_arch", "arm64"]);
  checkServices(app + "/Contents/Resources/mcpp");
  run("codesign", ["--force", "--deep", "--sign", "-", app]);
  run("codesign", ["--verify", "--deep", "--strict", app]);
  const image = "target/mcpp-dmg";
  mkdirSync(image, { recursive: true });
  run("ditto", [app, image + "/" + name]);
  run("ln", ["-s", "/Applications", image + "/Applications"]);
  run("hdiutil", ["create", "-volname", productName, "-srcfolder", image, "-format", "UDZO", prefix + ".dmg"]);
  run("hdiutil", ["verify", prefix + ".dmg"]);
} else {
  const installers = readdirSync(output + "/nsis").filter((n) => n.endsWith("-setup.exe"));
  if (installers.length !== 1) throw Error("Expected one NSIS installer");
  const binary = readFileSync("target/" + target + "/release/openidea.exe");
  if (binary.readUInt16LE(binary.readUInt32LE(60) + 4) !== (arch === "aarch64" ? 0xaa64 : 0x8664)) {
    throw Error("Unexpected Windows architecture for " + target);
  }
  const installer = output + "/nsis/" + installers[0];
  copyFileSync(installer, prefix + "-setup.exe");
}
