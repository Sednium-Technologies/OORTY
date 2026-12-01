import { app } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

interface SyncRelaySettingsFile {
  url?: unknown;
}

function settingsPath(): string {
  return join(app.getPath("userData"), "sync-relay.json");
}

export function readStoredRelayUrl(): string | undefined {
  try {
    const parsed = JSON.parse(readFileSync(settingsPath(), "utf8")) as SyncRelaySettingsFile;
    return typeof parsed.url === "string" && parsed.url.trim() ? parsed.url.trim() : undefined;
  } catch {
    return undefined;
  }
}

export function writeStoredRelayUrl(url: string | null): void {
  const path = settingsPath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ url: url?.trim() || null }, null, 2)}\n`, "utf8");
}
