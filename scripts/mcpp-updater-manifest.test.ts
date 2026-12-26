// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildUpdaterManifest } from "../.github/scripts/mcpp-updater-manifest.mjs";

describe("MCPP updater manifest", () => {
  it("builds latest.json for macOS, Windows x64/arm64, and Linux x86_64/aarch64", () => {
    const manifest = buildUpdaterManifest({
      version: "2026.12.26-2",
      tag: "mcpp-v2026.12.26-2",
      repo: "simewei/openidea-mcpp",
      macSig: "mac-signature-line\n",
      winX64Sig: "win-x64-sig\n",
      winArm64Sig: "win-arm64-sig\n",
      linuxX64Sig: "linux-x64-sig\n",
      linuxArm64Sig: "linux-arm64-sig\n",
      notes: "## 更新内容\n\n- 支持应用内升级\n",
      pubDate: "2026-12-26T08:00:00.000Z",
    });

    expect(manifest).toEqual({
      version: "2026.12.26-2",
      notes: "## 更新内容\n\n- 支持应用内升级",
      "notes.zh-CN": "## 更新内容\n\n- 支持应用内升级",
      pub_date: "2026-12-26T08:00:00.000Z",
      platforms: {
        "darwin-aarch64": {
          signature: "mac-signature-line",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-2/OpenIDEA-MCPP-2026.12.26-2-macos-aarch64.app.tar.gz",
        },
        "darwin-aarch64-app": {
          signature: "mac-signature-line",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-2/OpenIDEA-MCPP-2026.12.26-2-macos-aarch64.app.tar.gz",
        },
        "windows-x86_64": {
          signature: "win-x64-sig",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-2/OpenIDEA-MCPP-2026.12.26-2-windows-x64-setup.exe",
        },
        "windows-x86_64-nsis": {
          signature: "win-x64-sig",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-2/OpenIDEA-MCPP-2026.12.26-2-windows-x64-setup.exe",
        },
        "windows-aarch64": {
          signature: "win-arm64-sig",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-2/OpenIDEA-MCPP-2026.12.26-2-windows-arm64-setup.exe",
        },
        "windows-aarch64-nsis": {
          signature: "win-arm64-sig",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-2/OpenIDEA-MCPP-2026.12.26-2-windows-arm64-setup.exe",
        },
        "linux-x86_64": {
          signature: "linux-x64-sig",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-2/OpenIDEA-MCPP-2026.12.26-2-linux-x86_64.tar.gz",
        },
        "linux-aarch64": {
          signature: "linux-arm64-sig",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-2/OpenIDEA-MCPP-2026.12.26-2-linux-aarch64.tar.gz",
        },
      },
    });
  });

  it("rejects non-SemVer versions, leading zeros, and empty signatures", () => {
    const valid = {
      version: "2026.12.26-2",
      tag: "mcpp-v2026.12.26-2",
      macSig: "mac",
      winX64Sig: "win-x64",
      winArm64Sig: "win-arm64",
      linuxX64Sig: "linux-x64",
      linuxArm64Sig: "linux-arm64",
    };
    for (const bad of ["mcpp-v2026.12.26-1", "2026.12.26.1", "2026.01.05-1"]) {
      expect(() => buildUpdaterManifest({ ...valid, version: bad })).toThrow(/Invalid updater version/);
    }
    expect(() => buildUpdaterManifest({ ...valid, macSig: "  " })).toThrow(/Empty macOS updater signature/);
    expect(() => buildUpdaterManifest({ ...valid, winX64Sig: "" })).toThrow(/Empty Windows x64 updater signature/);
    expect(() => buildUpdaterManifest({ ...valid, winArm64Sig: "" })).toThrow(/Empty Windows arm64 updater signature/);
    expect(() => buildUpdaterManifest({ ...valid, linuxX64Sig: "" })).toThrow(/Empty Linux x86_64 updater signature/);
    expect(() => buildUpdaterManifest({ ...valid, linuxArm64Sig: "" })).toThrow(
      /Empty Linux aarch64 updater signature/,
    );
  });
});
