import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { getAppConfigDir } from "@oorty/services/node";
import { IOortyTaskService, type ServiceCollection } from "@oorty/services";
import { IDeviceMigrationService } from "@oorty/services/node";
import {
  normalizeRelayInfo,
  type OortyRelayPairingInfo,
} from "./protocol.js";
import { OortyLANSyncServer, type SyncSessionInfo } from "./lanServer.js";
import { createOortyMigrationLanController } from "./migrationController.js";
import { ensureSyncDeviceId } from "./deviceIdentity.js";
import { syncLogger as logger } from "./logger.js";

interface RelaySettingsFile {
  url?: unknown;
  roomId?: unknown;
  token?: unknown;
}

export interface StartSyncInput {
  port?: number;
  workspacePath?: string;
  workspaceIdentity?: string;
  relayUrl?: string | null;
}

function relaySettingsPath(): string {
  return join(getAppConfigDir(), "sync-relay.json");
}

function readRelaySettings(): RelaySettingsFile {
  try {
    const parsed = JSON.parse(readFileSync(relaySettingsPath(), "utf8")) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as RelaySettingsFile)
      : {};
  } catch {
    return {};
  }
}

function writeRelaySettings(settings: RelaySettingsFile): void {
  try {
    const path = relaySettingsPath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(settings, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch (error) {
    logger.warn(
      `[OortySync] Failed to persist relay settings: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}

function readStoredRelayUrl(): string | undefined {
  const url = readRelaySettings().url;
  return typeof url === "string" && url.trim() ? url.trim() : undefined;
}

function readStoredRelayIdentity(url: string): OortyRelayPairingInfo | undefined {
  const settings = readRelaySettings();
  if (
    settings.url !== url ||
    typeof settings.roomId !== "string" ||
    typeof settings.token !== "string"
  ) {
    return undefined;
  }
  try {
    return normalizeRelayInfo({ url, roomId: settings.roomId, token: settings.token });
  } catch {
    return undefined;
  }
}

function resolveRelaySettings(input: StartSyncInput): {
  url?: string;
  identity?: OortyRelayPairingInfo;
} {
  if (input.relayUrl === null) {
    writeRelaySettings({ url: null });
    return {};
  }
  const url =
    (typeof input.relayUrl === "string" && input.relayUrl.trim()
      ? input.relayUrl.trim()
      : undefined) ??
    process.env.OORTY_SYNC_RELAY_URL?.trim() ??
    readStoredRelayUrl();
  if (!url) {
    writeRelaySettings({ url: null });
    return {};
  }
  const identity =
    readStoredRelayIdentity(url) ??
    normalizeRelayInfo({
      url,
      roomId: randomBytes(18).toString("base64url"),
      token: randomBytes(32).toString("base64url"),
    });
  writeRelaySettings({
    url: identity.url,
    roomId: identity.roomId,
    token: identity.token,
  });
  return { url: identity.url, identity };
}

function resolveWorkspacePath(input: StartSyncInput): string {
  return (
    input.workspacePath?.trim() ||
    process.env.OORTY_SERVER_WORKSPACE?.trim() ||
    process.cwd()
  );
}

class ServerSyncService {
  private readonly server = OortyLANSyncServer.getInstance();
  private controllerRegistered = false;

  constructor(private readonly services: ServiceCollection) {}

  getStatus(): SyncSessionInfo {
    return this.server.getSessionInfo();
  }

  async start(input: StartSyncInput = {}): Promise<SyncSessionInfo> {
    this.ensureController();
    const port = input.port ?? 3842;
    if (!Number.isInteger(port) || port < 0 || port > 65_535) {
      throw new Error("Oorty sync port is invalid");
    }
    const relay = resolveRelaySettings(input);
    if (this.server.getSessionInfo().active) {
      return this.server.configureRelay(relay.url, relay.identity);
    }
    const route = {
      workspacePath: resolveWorkspacePath(input),
      ...(input.workspaceIdentity?.trim()
        ? { workspaceIdentity: input.workspaceIdentity.trim() }
        : {}),
    };
    return this.server.start(port, route, relay.url, relay.identity);
  }

  async refresh(input: StartSyncInput = {}): Promise<SyncSessionInfo> {
    await this.server.stop();
    return await this.start(input);
  }

  async stop(): Promise<SyncSessionInfo> {
    await this.server.stop();
    return this.server.getSessionInfo();
  }

  setRelayUrl(url: string | null): SyncSessionInfo {
    const relay = resolveRelaySettings({ relayUrl: url });
    if (!this.server.getSessionInfo().active) return this.server.getSessionInfo();
    return this.server.configureRelay(relay.url, relay.identity);
  }

  private ensureController(): void {
    if (this.controllerRegistered) return;
    this.controllerRegistered = true;
    const controller = createOortyMigrationLanController({
      sourceDeviceId: ensureSyncDeviceId(),
      getMigrationService: () => this.services.getOptional(IDeviceMigrationService),
      getTaskService: () => this.services.getOptional(IOortyTaskService),
      getConnectionSecurity: (connectionId) =>
        this.server.getConnectionSecurity(connectionId),
      broadcastToPairedClients: (payload) => this.server.broadcastToPairedClients(payload),
    });
    this.server.onMessage(controller.handler);
  }
}

const services = new Map<ServiceCollection, ServerSyncService>();

export function getServerSyncService(serviceCollection: ServiceCollection): ServerSyncService {
  const existing = services.get(serviceCollection);
  if (existing) return existing;
  const created = new ServerSyncService(serviceCollection);
  services.set(serviceCollection, created);
  return created;
}

export type { ServerSyncService };
