// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildUpdaterManifest } from "../.github/scripts/mcpp-updater-manifest.mjs";

describe("MCPP updater manifest", () => {
  it("builds latest.json for macOS Apple Silicon and Windows x64 with bilingual notes", () => {
    const manifest = buildUpdaterManifest({
      version: "2026.12.26-1",
      tag: "mcpp-v2026.12.26-1",
      repo: "simewei/openidea-mcpp",
      macSig: "mac-signature-line\n",
      winSig: "win-signature-line\n",
      notes: "## 更新内容\n\n- 支持应用内升级\n",
      pubDate: "2026-12-26T08:00:00.000Z",
    });

    expect(manifest).toEqual({
      version: "2026.12.26-1",
      notes: "## 更新内容\n\n- 支持应用内升级",
      "notes.zh-CN": "## 更新内容\n\n- 支持应用内升级",
      pub_date: "2026-12-26T08:00:00.000Z",
      platforms: {
        "darwin-aarch64": {
          signature: "mac-signature-line",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-1/OpenIDEA-MCPP-2026.12.26-1-macos-aarch64.app.tar.gz",
        },
        "darwin-aarch64-app": {
          signature: "mac-signature-line",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-1/OpenIDEA-MCPP-2026.12.26-1-macos-aarch64.app.tar.gz",
        },
        "windows-x86_64": {
          signature: "win-signature-line",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-1/OpenIDEA-MCPP-2026.12.26-1-windows-x64-setup.exe",
        },
        "windows-x86_64-nsis": {
          signature: "win-signature-line",
          url: "https://github.com/simewei/openidea-mcpp/releases/download/mcpp-v2026.12.26-1/OpenIDEA-MCPP-2026.12.26-1-windows-x64-setup.exe",
        },
      },
    });
  });

  it("rejects non-SemVer versions, leading zeros, and empty signatures", () => {
    for (const bad of ["mcpp-v2026.12.26-1", "2026.12.26.1", "2026.01.05-1"]) {
      expect(() =>
        buildUpdaterManifest({
          version: bad,
          tag: "mcpp-v2026.12.26-1",
          macSig: "mac",
          winSig: "win",
        }),
      ).toThrow(/Invalid updater version/);
    }
    expect(() =>
      buildUpdaterManifest({
        version: "0.1.67",
        tag: "mcpp-v0.1.67",
        macSig: "  ",
        winSig: "win",
      }),
    ).toThrow(/Empty macOS updater signature/);
    expect(() =>
      buildUpdaterManifest({
        version: "0.1.67",
        tag: "mcpp-v0.1.67",
        macSig: "mac",
        winSig: "",
      }),
    ).toThrow(/Empty Windows updater signature/);
  });
});
