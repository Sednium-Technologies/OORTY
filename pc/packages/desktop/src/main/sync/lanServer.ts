import { createServer, type Server as HttpServer } from "node:http";
import { randomBytes } from "node:crypto";
import { WebSocketServer, WebSocket, type RawData } from "ws";
import { logger } from "../logger.js";
import {
  createOortyPairingCode,
  createOortyPairingPayload,
  normalizeRelayInfo,
  OORTY_SYNC_PATH,
  type OortyPairingPayload,
  type OortyRelayPairingInfo,
} from "./oortyMigrationTransport.js";
import { createOortyRelayClient, type OortyRelayClient } from "./relayClient.js";
import {
  MAX_PAIRING_ATTEMPTS,
  type SyncSessionInfo,
  type OortySyncRoute,
  type SyncClient,
  type SyncMessageHandler,
  type PairedClient,
  type PairedDeviceRecord,
  type PendingPairing,
  readString,
  safeEqual,
  parseMessage,
  isAllowedOrigin,
  normalizeSyncRoute,
  resolveLocalIpAddresses,
} from "./lanServerHelpers.js";

export type { SyncSessionInfo, OortySyncRoute, SyncClient, SyncMessageHandler, PairedDeviceRecord };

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
  private readonly pairedDevices = new Map<string, PairedDeviceRecord>();
  private readonly messageHandlers = new Set<SyncMessageHandler>();
  private relayClient: OortyRelayClient | null = null;
  private relayInfo: OortyRelayPairingInfo | null = null;
  private relayConnected = false;
  private relayError: string | undefined;

  public constructor(options: { localIp?: string } = {}) {
    this.configuredLocalIp = options.localIp;
  }

  public static getInstance(): OortyLANSyncServer {
    OortyLANSyncServer.instance ??= new OortyLANSyncServer();
    return OortyLANSyncServer.instance;
  }

  public getAllLocalIpAddresses(): string[] {
    return resolveLocalIpAddresses(this.configuredLocalIp);
  }

  public getLocalIpAddress(): string {
    return this.getAllLocalIpAddresses()[0] ?? "127.0.0.1";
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
      relay: {
        configured: this.relayInfo !== null,
        connected: this.relayConnected,
        url: this.relayInfo?.url ?? null,
        roomId: this.relayInfo?.roomId ?? null,
        ...(this.relayError ? { error: this.relayError } : {}),
      },
    };
  }

  public async start(
    port = 3842,
    route?: OortySyncRoute,
    relayUrl?: string,
  ): Promise<SyncSessionInfo> {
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
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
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
    const allHosts = this.getAllLocalIpAddresses();
    const created = createOortyPairingPayload({
      host: allHosts[0] ?? "127.0.0.1",
      hosts: allHosts,
      port: this.activePort,
      ttlMs: 300_000,
    });
    this.invitation = created.payload;
    this.invitationRoute = normalizeSyncRoute(route);
    logger.info(
      `[OortySync] Secure LAN pairing listening on ${this.activePort} (hosts: ${allHosts.join(", ")})`,
    );
    this.startRelay(relayUrl);
    return this.getSessionInfo();
  }

  private startRelay(relayUrl: string | undefined): void {
    this.stopRelay();
    const trimmed = relayUrl?.trim();
    if (!trimmed) return;
    try {
      const relayInfo = normalizeRelayInfo({
        url: trimmed,
        roomId: randomBytes(18).toString("base64url"),
        token: randomBytes(32).toString("base64url"),
      });
      this.relayInfo = relayInfo;
      this.relayConnected = false;
      this.relayError = undefined;
      let relayClient: OortyRelayClient;
      relayClient = createOortyRelayClient({
        info: relayInfo,
        onSocket: (socket) => {
          if (this.relayClient === relayClient) this.attachRelaySocket(socket);
        },
        onStatus: ({ connected, error }) => {
          if (this.relayClient !== relayClient) return;
          this.relayConnected = connected;
          this.relayError = error;
          if (connected && this.invitation) {
            this.invitation = { ...this.invitation, relay: relayInfo };
          }
        },
        logger: {
          info: (message) => logger.info(message),
          warn: (message) => logger.warn(message),
        },
      });
      this.relayClient = relayClient;
      relayClient.start();
      logger.info(`[OortySync] Internet relay configured at ${relayInfo.url}`);
    } catch (error) {
      this.relayError = error instanceof Error ? error.message : "invalid relay configuration";
      logger.warn(`[OortySync] Internet relay disabled: ${this.relayError}`);
    }
  }

  private stopRelay(): void {
    this.relayClient?.stop();
    this.relayClient = null;
    this.relayInfo = null;
    this.relayConnected = false;
    this.relayError = undefined;
  }

  public attachRelaySocket(socket: WebSocket): void {
    this.handleConnection(socket);
  }

  public configureRelay(relayUrl: string | undefined): SyncSessionInfo {
    if (this.invitation) {
      const { relay: _relay, ...invitation } = this.invitation;
      this.invitation = invitation;
    }
    this.startRelay(relayUrl);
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
    if (message.type === "reconnect") {
      const deviceId = readString(message, "deviceId");
      const deviceTicket = readString(message, "deviceTicket");
      if (!deviceId || !deviceTicket) {
        throw new Error("missing reconnect credentials");
      }
      const record = this.pairedDevices.get(deviceId);
      if (!record || !safeEqual(record.ticket, deviceTicket)) {
        pending.socket.close(1008, "Invalid or revoked device ticket");
        return;
      }
      record.lastSeen = Date.now();
      const connectionId = randomBytes(16).toString("base64url");
      this.clients.add({
        connectionId,
        socket: pending.socket,
        secret: record.ticket,
        direction: "android-to-pc",
        route: record.route ?? this.invitationRoute,
      });
      this.pendingPairings.delete(pending);
      pending.socket.send(
        JSON.stringify({
          type: "reconnected",
          connectionId,
          deviceId,
          capabilities: ["migration", "replayable-chat", "orts", "reminders"],
        }),
      );
      logger.info(`[OortySync] Device ${deviceId} reconnected successfully without QR rescan.`);
      return;
    }

    if (message.type === "pair") {
      const invitation = this.invitation;
      const type = readString(message, "type");
      const invitationId = readString(message, "invitationId");
      const secret = readString(message, "secret");
      const direction = readString(message, "direction");
      const clientNonce = readString(message, "clientNonce");
      const deviceId = readString(message, "deviceId") ?? clientNonce;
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
      pending.deviceId = deviceId ?? clientNonce;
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
      const deviceTicket = randomBytes(32).toString("base64url");
      const deviceId = pending.deviceId ?? pending.clientNonce;

      this.pairedDevices.set(deviceId, {
        deviceId,
        ticket: deviceTicket,
        pairedAt: Date.now(),
        lastSeen: Date.now(),
        route: pending.route,
      });

      this.clients.add({
        connectionId,
        socket: pending.socket,
        secret: pending.secret,
        direction: pending.direction,
        route: pending.route,
      });
      this.lastPairingCode = null;
      this.pendingPairings.delete(pending);
      pending.socket.send(
        JSON.stringify({
          type: "paired",
          connectionId,
          deviceId,
          deviceTicket,
          direction: pending.direction,
          capabilities: ["migration", "replayable-chat", "orts", "reminders"],
        }),
      );
      return;
    }
    throw new Error("unexpected pre-auth message");
  }

  public broadcastToPairedClients(payload: unknown): void {
    const json = JSON.stringify(payload);
    for (const client of this.clients) {
      if (client.socket.readyState === WebSocket.OPEN) {
        client.socket.send(json);
      }
    }
  }

  public getPairedDevices(): PairedDeviceRecord[] {
    return Array.from(this.pairedDevices.values());
  }

  public revokeDevice(deviceId: string): boolean {
    const removed = this.pairedDevices.delete(deviceId);
    if (removed) {
      for (const client of this.clients) {
        client.socket.close(1008, "Device authorization revoked");
      }
    }
    return removed;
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
    this.stopRelay();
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
