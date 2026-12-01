import { startOortyRelay } from "./server.js";

function readInteger(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

const relay = await startOortyRelay({
  host: process.env.OORTY_RELAY_HOST?.trim() || "0.0.0.0",
  port: readInteger(process.env.OORTY_RELAY_PORT ?? process.env.PORT, 8787),
  roomTtlMs: readInteger(process.env.OORTY_RELAY_ROOM_TTL_MS, 10 * 60_000),
  idleTtlMs: readInteger(process.env.OORTY_RELAY_IDLE_TTL_MS, 6 * 60 * 60_000),
  heartbeatMs: readInteger(process.env.OORTY_RELAY_HEARTBEAT_MS, 30_000),
  maxRooms: readInteger(process.env.OORTY_RELAY_MAX_ROOMS, 10_000),
  maxConnectionsPerIp: readInteger(process.env.OORTY_RELAY_MAX_CONNECTIONS_PER_IP, 32),
});

const shutdown = async (signal: string) => {
  console.log(`[OortyRelay] received ${signal}, shutting down`);
  await relay.close();
  process.exitCode = 0;
};
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
