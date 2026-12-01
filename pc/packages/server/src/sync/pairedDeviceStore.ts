import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getAppConfigDir } from "@oorty/services/node";
import type { PairedDeviceRecord } from "./lanServerHelpers.js";
import { syncLogger as logger } from "./logger.js";

function storePath(): string {
  return join(getAppConfigDir(), "sync-paired-devices.json");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRecord(value: unknown): PairedDeviceRecord | null {
  if (!isRecord(value)) return null;
  const { deviceId, ticket, pairedAt, lastSeen, route } = value;
  if (
    typeof deviceId !== "string" ||
    !deviceId ||
    typeof ticket !== "string" ||
    !ticket ||
    typeof pairedAt !== "number" ||
    typeof lastSeen !== "number"
  ) {
    return null;
  }
  return {
    deviceId,
    ticket,
    pairedAt,
    lastSeen,
    ...(typeof value.deviceName === "string" ? { deviceName: value.deviceName } : {}),
    ...(isRecord(route) && typeof route.workspacePath === "string"
      ? {
          route: {
            workspacePath: route.workspacePath,
            ...(typeof route.workspaceIdentity === "string"
              ? { workspaceIdentity: route.workspaceIdentity }
              : {}),
            ...(typeof route.windowId === "number" ? { windowId: route.windowId } : {}),
          },
        }
      : { route: null }),
  };
}

export function loadPairedDevices(): PairedDeviceRecord[] {
  try {
    const parsed = JSON.parse(readFileSync(storePath(), "utf8")) as unknown;
    return Array.isArray(parsed) ? parsed.flatMap((value) => readRecord(value) ?? []) : [];
  } catch {
    return [];
  }
}

export function savePairedDevices(devices: Iterable<PairedDeviceRecord>): void {
  try {
    const path = storePath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify([...devices], null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch (error) {
    logger.warn(
      `[OortySync] Failed to persist paired devices: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}
