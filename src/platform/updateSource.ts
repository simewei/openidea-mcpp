import type { UpdateSource } from "@/platform/ipc";

/** OpenIDEA MCPP Edition publishes updates on GitHub Releases only. */
export function updateSource(): UpdateSource {
  return "github";
}
