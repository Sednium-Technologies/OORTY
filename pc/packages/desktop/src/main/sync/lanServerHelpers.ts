import { networkInterfaces } from "node:os";
import { timingSafeEqual } from "node:crypto";
import type { WebSocket, RawData } from "ws";

export const MAX_WS_PAYLOAD = 2 * 1024 * 1024;
export const MAX_PAIRING_ATTEMPTS = 3;

export interface OortySyncRelayStatus {
  configured: boolean;
  connected: boolean;
  url: string | null;
  roomId: string | null;
  error?: string;
}

export interface SyncSessionInfo {
  active: boolean;
  port: number;
  localIp: string;
  qrPayload: string;
  connectedClients: number;
  expiresAt: number | null;
  pairingCode: string | null;
  relay: OortySyncRelayStatus;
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

export interface PairedClient {
  connectionId: string;
  socket: WebSocket;
  secret: string;
  direction: "pc-to-android" | "android-to-pc";
  route: OortySyncRoute | null;
}

export interface PairedDeviceRecord {
  deviceId: string;
  deviceName?: string;
  ticket: string;
  pairedAt: number;
  lastSeen: number;
  route: OortySyncRoute | null;
}

export interface PendingPairing {
  socket: WebSocket;
  clientNonce: string;
  serverNonce: string;
  secret: string;
  direction: "pc-to-android" | "android-to-pc";
  attempts: number;
  route: OortySyncRoute | null;
  deviceId?: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readString(value: Record<string, unknown>, key: string): string | null {
  const candidate = value[key];
  return typeof candidate === "string" && candidate.length > 0 ? candidate : null;
}

export function safeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, "utf8");
  const rightBytes = Buffer.from(right, "utf8");
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export function parseMessage(raw: RawData): Record<string, unknown> {
  const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : raw.toString();
  if (Buffer.byteLength(text, "utf8") > MAX_WS_PAYLOAD) {
    throw new Error("sync message exceeds the maximum size");
  }
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new Error("sync message must be an object");
  return parsed;
}

export function isAllowedOrigin(origin: string | undefined, localIp: string): boolean {
  if (!origin || origin === "null") return true;
  try {
    const url = new URL(origin);
    return url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === localIp;
  } catch {
    return false;
  }
}

export function normalizeSyncRoute(route: OortySyncRoute | undefined): OortySyncRoute | null {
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

export function isVirtualOrIgnoredInterface(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.startsWith("docker") ||
    lower.startsWith("veth") ||
    lower.startsWith("virbr") ||
    lower.startsWith("br-") ||
    lower.startsWith("tun") ||
    lower.startsWith("tap") ||
    lower.startsWith("wg") ||
    lower.startsWith("tailscale") ||
    lower.startsWith("dummy") ||
    lower.startsWith("vmnet") ||
    lower.startsWith("vboxnet")
  );
}

export function scoreIpAddress(ip: string): number {
  if (ip.startsWith("192.168.")) return 100;
  if (ip.startsWith("10.")) return 80;
  const parts = ip.split(".").map(Number);
  if (parts[0] === 172 && (parts[1] ?? 0) >= 16 && (parts[1] ?? 0) <= 31) return 60;
  return 20;
}

export function resolveLocalIpAddresses(configuredLocalIp?: string): string[] {
  const configured = configuredLocalIp?.trim() || process.env.OORTY_LAN_IP?.trim();
  if (configured) return [configured];

  const interfaces = networkInterfaces();
  const candidates = Object.entries(interfaces)
    .flatMap(([name, entries]) => (entries ?? []).map((entry) => ({ name, entry })))
    .filter(
      ({ name, entry }) =>
        entry.family === "IPv4" && !entry.internal && !isVirtualOrIgnoredInterface(name),
    )
    .sort((a, b) => scoreIpAddress(b.entry.address) - scoreIpAddress(a.entry.address));

  const result = candidates.map((c) => c.entry.address);
  return result.length > 0 ? Array.from(new Set(result)) : ["127.0.0.1"];
}
