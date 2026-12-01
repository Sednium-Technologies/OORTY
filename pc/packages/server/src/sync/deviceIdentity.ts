import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createUuid } from "@oorty/shared";
import { getAppConfigDir } from "@oorty/services/node";

let cachedDeviceId: string | undefined;

function readState(path: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function ensureSyncDeviceId(): string {
  if (cachedDeviceId) return cachedDeviceId;
  const configured = process.env.OORTY_DEVICE_MID?.trim();
  if (configured) {
    cachedDeviceId = configured;
    return configured;
  }

  const statePath = join(getAppConfigDir(), "telemetry-state.json");
  try {
    const state = readState(statePath);
    if (typeof state.deviceMid === "string" && state.deviceMid.trim()) {
      cachedDeviceId = state.deviceMid.trim();
      return cachedDeviceId;
    }
    const deviceMid = createUuid();
    state.deviceMid = deviceMid;
    mkdirSync(dirname(statePath), { recursive: true });
    const temporaryPath = `${statePath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(state, null, 2), "utf8");
    renameSync(temporaryPath, statePath);
    cachedDeviceId = deviceMid;
    return deviceMid;
  } catch {
    cachedDeviceId = createUuid();
    return cachedDeviceId;
  }
}
