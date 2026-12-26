export interface UpdaterManifestInput {
  version: string;
  tag: string;
  repo?: string;
  macSig: string;
  winSig: string;
  notes?: string;
  pubDate?: string;
}

export interface UpdaterPlatformEntry {
  signature: string;
  url: string;
}

export interface UpdaterManifest {
  version: string;
  notes?: string;
  "notes.zh-CN"?: string;
  pub_date: string;
  platforms: {
    "darwin-aarch64": UpdaterPlatformEntry;
    "darwin-aarch64-app": UpdaterPlatformEntry;
    "windows-x86_64": UpdaterPlatformEntry;
    "windows-x86_64-nsis": UpdaterPlatformEntry;
  };
}

export function buildUpdaterManifest(input: UpdaterManifestInput): UpdaterManifest;
