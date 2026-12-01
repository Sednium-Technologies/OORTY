import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, WebSocket, type RawData } from "ws";

export const OORTY_RELAY_PATH = "/oorty-sync/v1/relay" as const;
const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{16,128}$/u;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,256}$/u;
const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_BUFFERED_FRAMES = 64;
export const MAX_BUFFERED_BYTES = 512 * 1024;
export const BUFFERED_HIGH_WATERMARK_BYTES = 384 * 1024;

type RelayRole = "host" | "client";

interface RelayFrame {
  data: Buffer;
}

interface RelayRoom {
  roomId: string;
  tokenHash: Buffer;
  host: WebSocket | null;
  client: WebSocket | null;
  hostBuffer: RelayFrame[];
  clientBuffer: RelayFrame[];
  hostBufferedBytes: number;
  clientBufferedBytes: number;
  bufferedBytes: number;
  pausedByBackpressure: Set<WebSocket>;
  createdAt: number;
  lastActivity: number;
}

export interface OortyRelayOptions {
  host?: string;
  port?: number;
  roomTtlMs?: number;
  idleTtlMs?: number;
  heartbeatMs?: number;
  maxRooms?: number;
  maxConnectionsPerIp?: number;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

export interface OortyRelayServer {
  readonly port: number;
  readonly url: string;
  close(): Promise<void>;
}

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

function tokensMatch(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && timingSafeEqual(left, right);
}

function readQuery(request: IncomingMessage): {
  role: RelayRole;
  roomId: string;
  token: string;
} | null {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  if (url.pathname !== OORTY_RELAY_PATH) return null;
  const role = url.searchParams.get("role");
  const roomId = url.searchParams.get("room") ?? "";
  const token = url.searchParams.get("token") ?? "";
  if ((role !== "host" && role !== "client") || !ROOM_ID_PATTERN.test(roomId)) return null;
  if (!TOKEN_PATTERN.test(token)) return null;
  return { role, roomId, token };
}

function rawDataToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return Buffer.from(data);
  if (Array.isArray(data)) return Buffer.concat(data.map((part) => Buffer.from(part)));
  return Buffer.from(data);
}

export async function startOortyRelay(options: OortyRelayOptions = {}): Promise<OortyRelayServer> {
  const logger = options.logger ?? console;
  const startedAt = Date.now();
  const roomTtlMs = options.roomTtlMs ?? 10 * 60_000;
  const idleTtlMs = options.idleTtlMs ?? 6 * 60 * 60_000;
  const heartbeatMs = options.heartbeatMs ?? 30_000;
  const maxRooms = options.maxRooms ?? 10_000;
  const maxConnectionsPerIp = options.maxConnectionsPerIp ?? 32;
  const rooms = new Map<string, RelayRoom>();
  const connectionsByIp = new Map<string, number>();

  const httpServer: HttpServer = createServer((request, response) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    if (request.method === "GET" && url.pathname === "/health") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          status: "ok",
          service: "oorty-sync-relay",
          version: 1,
          rooms: rooms.size,
          uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
        }),
      );
      return;
    }
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "Not Found" }));
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });

  const closeSocket = (socket: WebSocket | null, code: number, reason: string): void => {
    if (!socket) return;
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close(code, reason.slice(0, 120));
    }
  };

  const deleteRoom = (room: RelayRoom): void => {
    if (rooms.get(room.roomId) !== room) return;
    closeSocket(room.host, 1012, "Relay room closed");
    closeSocket(room.client, 1012, "Relay room closed");
    rooms.delete(room.roomId);
  };

  const resumePausedSenders = (room: RelayRoom): void => {
    for (const pausedSocket of room.pausedByBackpressure) {
      if (pausedSocket.readyState === WebSocket.OPEN) {
        pausedSocket.resume();
      }
    }
    room.pausedByBackpressure.clear();
  };

  const pauseForBackpressure = (room: RelayRoom, sender: WebSocket): void => {
    if (sender.readyState === WebSocket.OPEN && !room.pausedByBackpressure.has(sender)) {
      room.pausedByBackpressure.add(sender);
      sender.pause();
    }
  };

  const pairRoom = (room: RelayRoom): void => {
    if (!room.host || !room.client) return;
    if (room.host.readyState !== WebSocket.OPEN || room.client.readyState !== WebSocket.OPEN)
      return;
    room.lastActivity = Date.now();
    const flush = (target: WebSocket, frames: RelayFrame[]): void => {
      for (const frame of frames) {
        if (target.readyState === WebSocket.OPEN) target.send(frame.data);
      }
      frames.length = 0;
    };
    flush(room.client, room.hostBuffer);
    flush(room.host, room.clientBuffer);
    room.hostBufferedBytes = 0;
    room.clientBufferedBytes = 0;
    room.bufferedBytes = 0;
    resumePausedSenders(room);
  };

  const bufferFrame = (
    room: RelayRoom,
    role: RelayRole,
    sender: WebSocket,
    frame: RelayFrame,
  ): boolean => {
    const frames = role === "host" ? room.hostBuffer : room.clientBuffer;
    if (frames.length >= MAX_BUFFERED_FRAMES) return false;
    if (room.bufferedBytes + frame.data.byteLength > MAX_BUFFERED_BYTES) return false;
    frames.push(frame);
    if (role === "host") room.hostBufferedBytes += frame.data.byteLength;
    else room.clientBufferedBytes += frame.data.byteLength;
    room.bufferedBytes = room.hostBufferedBytes + room.clientBufferedBytes;
    room.lastActivity = Date.now();
    return true;
  };

  const forward = (
    room: RelayRoom,
    sender: WebSocket,
    target: WebSocket | null,
    data: Buffer,
  ): void => {
    room.lastActivity = Date.now();
    if (target?.readyState === WebSocket.OPEN) {
      target.send(data);
      if (target.bufferedAmount >= BUFFERED_HIGH_WATERMARK_BYTES) {
        pauseForBackpressure(room, sender);
        const timer = setTimeout(() => {
          if (target.readyState !== WebSocket.OPEN || target.bufferedAmount < BUFFERED_HIGH_WATERMARK_BYTES) {
            if (sender.readyState === WebSocket.OPEN && room.pausedByBackpressure.has(sender)) {
              room.pausedByBackpressure.delete(sender);
              sender.resume();
            }
          }
        }, 10);
        timer.unref?.();
      }
    }
  };

  const attach = (socket: WebSocket, role: RelayRole, roomId: string, token: string): void => {
    if (rooms.size >= maxRooms) {
      closeSocket(socket, 1013, "Relay is at capacity");
      return;
    }
    const tokenHash = hashToken(token);
    let room = rooms.get(roomId);
    if (room && !tokensMatch(room.tokenHash, tokenHash)) {
      closeSocket(socket, 1008, "Invalid relay room token");
      return;
    }
    if (!room) {
      room = {
        roomId,
        tokenHash,
        host: null,
        client: null,
        hostBuffer: [],
        clientBuffer: [],
        hostBufferedBytes: 0,
        clientBufferedBytes: 0,
        bufferedBytes: 0,
        pausedByBackpressure: new Set(),
        createdAt: Date.now(),
        lastActivity: Date.now(),
      };
      rooms.set(roomId, room);
    }
    const current = role === "host" ? room.host : room.client;
    if (current && current !== socket) {
      closeSocket(current, 1012, role === "host" ? "Desktop reconnected" : "Mobile reconnected");
    }
    if (role === "host") room.host = socket;
    else room.client = socket;
    pairRoom(room);

    socket.on("message", (raw) => {
      const data = rawDataToBuffer(raw);
      if (data.byteLength > MAX_PAYLOAD_BYTES) {
        closeSocket(socket, 1009, "Frame too large");
        return;
      }
      if (!room) return;
      const target = role === "host" ? room.client : room.host;
      if (target?.readyState === WebSocket.OPEN) {
        forward(room, socket, target, data);
        return;
      }
      if (!bufferFrame(room, role, socket, { data })) {
        closeSocket(socket, 1013, "Relay buffer exceeded");
      }
    });
    socket.on("close", () => {
      if (!room) return;
      room.pausedByBackpressure.delete(socket);
      if (role === "host" && room.host === socket) {
        room.host = null;
        room.hostBuffer.length = 0;
        room.hostBufferedBytes = 0;
        room.bufferedBytes = room.clientBufferedBytes;
        closeSocket(room.client, 1012, "Desktop relay disconnected");
      }
      if (role === "client" && room.client === socket) {
        room.client = null;
        room.clientBuffer.length = 0;
        room.clientBufferedBytes = 0;
        room.bufferedBytes = room.hostBufferedBytes;
      }
      if (!room.host && !room.client) room.lastActivity = Date.now();
    });
    socket.on("error", () => {
      closeSocket(socket, 1011, "Relay transport error");
    });
  };

  httpServer.on("upgrade", (request, socket, head) => {
    const parsed = readQuery(request);
    if (!parsed) {
      socket.destroy();
      return;
    }
    const ip = request.socket.remoteAddress ?? "unknown";
    const active = connectionsByIp.get(ip) ?? 0;
    if (active >= maxConnectionsPerIp) {
      socket.destroy();
      return;
    }
    connectionsByIp.set(ip, active + 1);
    wss.handleUpgrade(request, socket, head, (websocket) => {
      websocket.once("close", () => {
        const remaining = (connectionsByIp.get(ip) ?? 1) - 1;
        if (remaining <= 0) connectionsByIp.delete(ip);
        else connectionsByIp.set(ip, remaining);
      });
      attach(websocket, parsed.role, parsed.roomId, parsed.token);
    });
  });

  const heartbeat = setInterval(
    () => {
      for (const socket of wss.clients) {
        if (socket.readyState === WebSocket.OPEN) socket.ping();
      }
      const now = Date.now();
      for (const room of rooms.values()) {
        const paired = Boolean(room.host && room.client);
        const expired = paired
          ? now - room.lastActivity > idleTtlMs
          : now - room.createdAt > roomTtlMs;
        if (expired) deleteRoom(room);
      }
    },
    Math.max(5_000, Math.min(heartbeatMs, 60_000)),
  );
  heartbeat.unref();

  const host = options.host ?? "0.0.0.0";
  const port = options.port ?? 8787;
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      httpServer.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      httpServer.off("error", onError);
      resolve();
    };
    httpServer.once("error", onError);
    httpServer.once("listening", onListening);
    httpServer.listen(port, host);
  });
  const address = httpServer.address() as AddressInfo | null;
  const activePort = address?.port ?? port;
  logger.info(`[OortyRelay] listening on ${host}:${activePort}${OORTY_RELAY_PATH}`);

  return {
    port: activePort,
    url: `ws://${host === "0.0.0.0" ? "127.0.0.1" : host}:${activePort}${OORTY_RELAY_PATH}`,
    close: async () => {
      clearInterval(heartbeat);
      for (const room of rooms.values()) deleteRoom(room);
      rooms.clear();
      for (const socket of wss.clients) socket.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}
