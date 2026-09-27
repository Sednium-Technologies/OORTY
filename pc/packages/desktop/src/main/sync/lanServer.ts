import { createServer, type Server as HttpServer } from "node:http";
import { networkInterfaces } from "node:os";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { WebSocketServer, WebSocket, type RawData } from "ws";
import { logger } from "../logger.js";
import {
  createOortyPairingCode,
  createOortyPairingPayload,
  OORTY_SYNC_PATH,
  type OortyPairingPayload,
} from "./oortyMigrationTransport.js";

const MAX_WS_PAYLOAD = 2 * 1024 * 1024;
const MAX_PAIRING_ATTEMPTS = 3;

export interface SyncSessionInfo {
  active: boolean;
  port: number;
  localIp: string;
  qrPayload: string;
  connectedClients: number;
  expiresAt: number | null;
  pairingCode: string | null;
}

export interface OortySyncRoute {
  workspacePath: string;
  workspaceIdentity?: string;
  windowId?: number;
}

export interface SyncClient {
  readonly connectionId: string;
  readonly route: OortySyncRoute | null;
  send(message: unknown): void;
  close(code?: number, reason?: string): void;
}

export type SyncMessageHandler = (
  message: Record<string, unknown>,
  client: SyncClient,
) => void | Promise<void>;

interface PairedClient {
  connectionId: string;
  socket: WebSocket;
  secret: string;
  direction: "pc-to-android" | "android-to-pc";
  route: OortySyncRoute | null;
}

interface PendingPairing {
  socket: WebSocket;
  clientNonce: string;
  serverNonce: string;
  secret: string;
  direction: "pc-to-android" | "android-to-pc";
  attempts: number;
  route: OortySyncRoute | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: Record<string, unknown>, key: string): string | null {
  const candidate = value[key];
  return typeof candidate === "string" && candidate.length > 0 ? candidate : null;
}

function safeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, "utf8");
  const rightBytes = Buffer.from(right, "utf8");
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

function parseMessage(raw: RawData): Record<string, unknown> {
  const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : raw.toString();
  if (Buffer.byteLength(text, "utf8") > MAX_WS_PAYLOAD) {
    throw new Error("sync message exceeds the maximum size");
  }
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new Error("sync message must be an object");
  return parsed;
}

function isAllowedOrigin(origin: string | undefined, localIp: string): boolean {
  if (!origin || origin === "null") return true;
  try {
    const url = new URL(origin);
    return url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === localIp;
  } catch {
    return false;
  }
}

function normalizeSyncRoute(route: OortySyncRoute | undefined): OortySyncRoute | null {
  if (!route) return null;
  const workspacePath = route.workspacePath.trim();
  if (!workspacePath) throw new Error("Oorty sync route is missing a workspace path");
  const workspaceIdentity = route.workspaceIdentity?.trim();
  return {
    workspacePath,
    ...(workspaceIdentity ? { workspaceIdentity } : {}),
    ...(Number.isInteger(route.windowId) && (route.windowId ?? -1) >= 0
      ? { windowId: route.windowId }
      : {}),
  };
}

export class OortyLANSyncServer {
  private static instance: OortyLANSyncServer | null = null;
  private readonly configuredLocalIp?: string;
  private httpServer: HttpServer | null = null;
  private wss: WebSocketServer | null = null;
  private activePort = 3842;
  private invitation: OortyPairingPayload | null = null;
  private invitationRoute: OortySyncRoute | null = null;
  private lastPairingCode: string | null = null;
  private readonly clients = new Set<PairedClient>();
  private readonly pendingPairings = new Set<PendingPairing>();
  private readonly messageHandlers = new Set<SyncMessageHandler>();

  public constructor(options: { localIp?: string } = {}) {
    this.configuredLocalIp = options.localIp;
  }

  public static getInstance(): OortyLANSyncServer {
    OortyLANSyncServer.instance ??= new OortyLANSyncServer();
    return OortyLANSyncServer.instance;
  }

  public getLocalIpAddress(): string {
    if (this.configuredLocalIp?.trim()) return this.configuredLocalIp.trim();
    const configured = process.env.OORTY_LAN_IP?.trim();
    if (configured) return configured;
    const interfaces = networkInterfaces();
    const preferredNames = ["wlan0", "wifi", "en0", "eth0"];
    const candidates = Object.entries(interfaces)
      .flatMap(([name, entries]) => (entries ?? []).map((entry) => ({ name, entry })))
      .filter(({ entry }) => entry.family === "IPv4" && !entry.internal)
      .sort((left, right) => {
        const leftIndex = preferredNames.indexOf(left.name);
        const rightIndex = preferredNames.indexOf(right.name);
        return (leftIndex < 0 ? 99 : leftIndex) - (rightIndex < 0 ? 99 : rightIndex);
      });
    return candidates[0]?.entry.address ?? "127.0.0.1";
  }

  public getSessionInfo(): SyncSessionInfo {
    const invitation = this.invitation;
    return {
      active: this.httpServer?.listening === true,
      port: this.activePort,
      localIp: this.getLocalIpAddress(),
      qrPayload: invitation ? JSON.stringify(invitation) : "",
      connectedClients: this.clients.size,
      expiresAt: invitation?.expiresAt ?? null,
      pairingCode: this.lastPairingCode,
    };
  }

  public async start(port = 3842, route?: OortySyncRoute): Promise<SyncSessionInfo> {
    if (this.httpServer?.listening) return this.getSessionInfo();
    if (!Number.isInteger(port) || port < 0 || port > 65_535) {
      throw new Error("sync port must be a valid TCP port");
    }
    this.activePort = port;
    this.httpServer = createServer((request, response) => {
      const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
      if (
        request.method === "GET" &&
        (url.pathname === "/health" || url.pathname === `${OORTY_SYNC_PATH}/health`)
      ) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ status: "ok", service: "oorty-pc-sync", version: 1 }));
        return;
      }
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "Not Found" }));
    });
    this.wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD });
    this.httpServer.on("upgrade", (request, socket, head) => {
      const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
      if (
        request.method !== "GET" ||
        url.pathname !== OORTY_SYNC_PATH ||
        !isAllowedOrigin(request.headers.origin, this.getLocalIpAddress())
      ) {
        socket.destroy();
        return;
      }
      this.wss?.handleUpgrade(request, socket, head, (websocket) => {
        this.wss?.emit("connection", websocket, request);
      });
    });
    this.wss.on("connection", (socket) => this.handleConnection(socket));

    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        this.httpServer?.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        this.httpServer?.off("error", onError);
        resolve();
      };
      this.httpServer?.once("error", onError);
      this.httpServer?.once("listening", onListening);
      this.httpServer?.listen(this.activePort, "0.0.0.0");
    });
    const address = this.httpServer.address();
    if (address && typeof address === "object") this.activePort = address.port;
    const created = createOortyPairingPayload({
      host: this.getLocalIpAddress(),
      port: this.activePort,
    });
    this.invitation = created.payload;
    this.invitationRoute = normalizeSyncRoute(route);
    logger.info(`[OortySync] Secure LAN pairing listening on ${this.activePort}`);
    return this.getSessionInfo();
  }

  private handleConnection(socket: WebSocket): void {
    const pending: PendingPairing = {
      socket,
      clientNonce: "",
      serverNonce: "",
      secret: "",
      direction: "android-to-pc",
      attempts: 0,
      route: null,
    };
    const onMessage = async (raw: RawData) => {
      try {
        const message = parseMessage(raw);
        if (!this.pendingPairings.has(pending)) {
          await this.handlePairedMessage(message, socket);
          return;
        }
        await this.handlePairingMessage(message, pending);
      } catch (error) {
        logger.warn(
          `[OortySync] Rejected malformed client message: ${error instanceof Error ? error.message : "invalid"}`,
        );
        socket.close(1008, "Invalid sync message");
      }
    };
    socket.on("message", (raw) => void onMessage(raw));
    socket.on("close", () => {
      this.pendingPairings.delete(pending);
      for (const client of this.clients) {
        if (client.socket === socket) this.clients.delete(client);
      }
    });
    socket.on("error", () => {
      this.pendingPairings.delete(pending);
    });
    this.pendingPairings.add(pending);
  }

  private async handlePairingMessage(
    message: Record<string, unknown>,
    pending: PendingPairing,
  ): Promise<void> {
    if (message.type === "pair") {
      const invitation = this.invitation;
      const type = readString(message, "type");
      const invitationId = readString(message, "invitationId");
      const secret = readString(message, "secret");
      const direction = readString(message, "direction");
      const clientNonce = readString(message, "clientNonce");
      if (
        !invitation ||
        type !== "pair" ||
        !invitationId ||
        !secret ||
        !clientNonce ||
        (direction !== "pc-to-android" && direction !== "android-to-pc")
      ) {
        throw new Error("invalid pairing frame");
      }
      if (
        invitation.expiresAt <= Date.now() ||
        !safeEqual(invitation.invitationId, invitationId) ||
        !safeEqual(invitation.secret, secret)
      ) {
        throw new Error("invalid pairing invitation");
      }
      pending.clientNonce = clientNonce;
      pending.serverNonce = randomBytes(16).toString("base64url");
      pending.secret = secret;
      pending.direction = direction;
      pending.route = this.invitationRoute;
      const pairingCode = createOortyPairingCode({
        secret,
        sourceNonce: pending.serverNonce,
        targetNonce: clientNonce,
      });
      this.lastPairingCode = pairingCode;
      pending.socket.send(
        JSON.stringify({
          type: "pairing-challenge",
          pairingCode,
          serverNonce: pending.serverNonce,
        }),
      );
      return;
    }
    if (message.type === "pair-confirm") {
      const code = readString(message, "pairingCode");
      if (!code || !pending.clientNonce || !pending.serverNonce)
        throw new Error("pairing confirmation is missing");
      const expected = createOortyPairingCode({
        secret: this.invitation?.secret ?? "",
        sourceNonce: pending.serverNonce,
        targetNonce: pending.clientNonce,
      });
      pending.attempts += 1;
      if (!safeEqual(code, expected) || pending.attempts > MAX_PAIRING_ATTEMPTS) {
        pending.socket.close(1008, "Pairing confirmation failed");
        return;
      }
      const invitation = this.invitation;
      if (!invitation) throw new Error("pairing invitation expired");
      if (invitation.expiresAt <= Date.now()) throw new Error("pairing invitation expired");
      const connectionId = randomBytes(16).toString("base64url");
      this.clients.add({
        connectionId,
        socket: pending.socket,
        secret: pending.secret,
        direction: pending.direction,
        route: pending.route,
      });
      this.invitation = null;
      this.invitationRoute = null;
      this.lastPairingCode = null;
      this.pendingPairings.delete(pending);
      pending.socket.send(
        JSON.stringify({
          type: "paired",
          connectionId,
          direction: pending.direction,
          capabilities: ["migration", "replayable-chat"],
        }),
      );
      return;
    }
    throw new Error("unexpected pre-auth message");
  }

  private async handlePairedMessage(
    message: Record<string, unknown>,
    socket: WebSocket,
  ): Promise<void> {
    const client = [...this.clients].find((entry) => entry.socket === socket);
    if (!client) throw new Error("unpaired client");
    for (const handler of this.messageHandlers) {
      await handler(message, {
        connectionId: client.connectionId,
        route: client.route,
        send: (payload) => {
          if (client.socket.readyState === WebSocket.OPEN)
            client.socket.send(JSON.stringify(payload));
        },
        close: (code, reason) => client.socket.close(code, reason),
      });
    }
  }

  public getConnectionSecurity(connectionId: string): {
    secret: string;
    direction: "pc-to-android" | "android-to-pc";
  } | null {
    const client = [...this.clients].find((entry) => entry.connectionId === connectionId);
    return client ? { secret: client.secret, direction: client.direction } : null;
  }

  public onMessage(handler: SyncMessageHandler): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  /** Broadcast is intentionally disabled: migration/remote messages require a paired client and an allowlisted handler. */
  public broadcast(_message: unknown): void {
    throw new Error("Oorty sync broadcast is disabled");
  }

  public async stop(): Promise<void> {
    for (const client of this.clients) client.socket.close(1000, "Server stopping");
    this.clients.clear();
    for (const pending of this.pendingPairings) pending.socket.close(1000, "Server stopping");
    this.pendingPairings.clear();
    this.invitation = null;
    this.invitationRoute = null;
    this.lastPairingCode = null;
    if (this.wss) {
      const wss = this.wss;
      this.wss = null;
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }
    if (this.httpServer) {
      const httpServer = this.httpServer;
      this.httpServer = null;
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
    logger.info("[OortySync] Secure LAN pairing stopped");
  }
}

export function createOortyLANSyncServer(options: { localIp?: string } = {}): OortyLANSyncServer {
  return new OortyLANSyncServer(options);
}
