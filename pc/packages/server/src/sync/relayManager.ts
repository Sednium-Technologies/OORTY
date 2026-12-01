import { randomBytes } from "node:crypto";
import type { WebSocket } from "ws";
import {
  normalizeRelayInfo,
  type OortyRelayPairingInfo,
} from "./protocol.js";
import { createOortyRelayClient, type OortyRelayClient } from "./relayClient.js";
import { syncLogger as logger } from "./logger.js";

export class SyncRelayManager {
  private client: OortyRelayClient | null = null;
  private info: OortyRelayPairingInfo | null = null;
  private connected = false;
  private error: string | undefined;

  constructor(private readonly onConnected: (info: OortyRelayPairingInfo) => void) {}

  getInfo(): {
    configured: boolean;
    connected: boolean;
    url: string | null;
    roomId: string | null;
    error?: string;
  } {
    return {
      configured: this.info !== null,
      connected: this.connected,
      url: this.info?.url ?? null,
      roomId: this.info?.roomId ?? null,
      ...(this.error ? { error: this.error } : {}),
    };
  }

  start(
    relayUrl: string | undefined,
    identity: OortyRelayPairingInfo | undefined,
    attachSocket: (socket: WebSocket) => void,
  ): void {
    this.stop();
    const trimmed = relayUrl?.trim();
    if (!trimmed) return;
    try {
      const info = normalizeRelayInfo(
        identity ?? {
          url: trimmed,
          roomId: randomBytes(18).toString("base64url"),
          token: randomBytes(32).toString("base64url"),
        },
      );
      this.info = info;
      this.connected = false;
      this.error = undefined;
      let client: OortyRelayClient;
      client = createOortyRelayClient({
        info,
        onSocket: (socket) => {
          if (this.client === client) attachSocket(socket);
        },
        onStatus: ({ connected, error }) => {
          if (this.client !== client) return;
          this.connected = connected;
          this.error = error;
          if (connected) this.onConnected(info);
        },
        logger: {
          info: (message) => logger.info(message),
          warn: (message) => logger.warn(message),
        },
      });
      this.client = client;
      client.start();
      logger.info(`[OortySync] Internet relay configured at ${info.url}`);
    } catch (error) {
      this.error = error instanceof Error ? error.message : "invalid relay configuration";
      logger.warn(`[OortySync] Internet relay disabled: ${this.error}`);
    }
  }

  stop(): void {
    this.client?.stop();
    this.client = null;
    this.info = null;
    this.connected = false;
    this.error = undefined;
  }
}
