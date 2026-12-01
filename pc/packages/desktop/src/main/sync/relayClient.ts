import { WebSocket } from "ws";
import { buildOortyRelayUrl, type OortyRelayPairingInfo } from "./oortyMigrationTransport.js";

const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;
const INITIAL_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

interface RelayLogger {
  info(message: string): void;
  warn(message: string): void;
}

export interface OortyRelayClientOptions {
  info: OortyRelayPairingInfo;
  onSocket: (socket: WebSocket) => void;
  onStatus: (status: { connected: boolean; error?: string }) => void;
  logger: RelayLogger;
}

export interface OortyRelayClient {
  start(): void;
  stop(): void;
}

export function createOortyRelayClient(options: OortyRelayClientOptions): OortyRelayClient {
  let stopped = true;
  let socket: WebSocket | null = null;
  let reconnectTimer: NodeJS.Timeout | null = null;
  let reconnectAttempt = 0;
  let fatalError = false;

  const clearReconnect = (): void => {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = null;
  };

  const scheduleReconnect = (): void => {
    if (stopped || fatalError || reconnectTimer) return;
    const delay = Math.min(
      MAX_RECONNECT_DELAY_MS,
      INITIAL_RECONNECT_DELAY_MS * 2 ** Math.min(reconnectAttempt, 5),
    );
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
    reconnectTimer.unref?.();
  };

  const connect = (): void => {
    if (stopped || socket) return;
    const relayUrl = buildOortyRelayUrl(options.info, "host");
    const nextSocket = new WebSocket(relayUrl, {
      handshakeTimeout: 15_000,
      maxPayload: MAX_PAYLOAD_BYTES,
      perMessageDeflate: false,
    });
    socket = nextSocket;
    nextSocket.on("open", () => {
      if (socket !== nextSocket) return;
      reconnectAttempt = 0;
      options.onStatus({ connected: true });
      options.logger.info("[OortyRelay] Desktop connected to the internet relay.");
      try {
        options.onSocket(nextSocket);
      } catch (error) {
        options.logger.warn(
          `[OortyRelay] Failed to attach relay socket: ${error instanceof Error ? error.message : "unknown error"}`,
        );
        nextSocket.close(1011, "Relay attachment failed");
      }
    });
    nextSocket.on("close", (code, reason) => {
      if (socket === nextSocket) socket = null;
      options.onStatus({
        connected: false,
        error: code === 1008 ? reason.toString() || "Relay rejected this room" : undefined,
      });
      if (code === 1008) {
        fatalError = true;
        options.logger.warn(
          "[OortyRelay] Relay rejected the desktop room; internet pairing disabled.",
        );
        return;
      }
      scheduleReconnect();
    });
    nextSocket.on("error", (error) => {
      options.logger.warn(
        `[OortyRelay] Relay connection error: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    });
  };

  return {
    start: () => {
      if (!stopped) return;
      stopped = false;
      fatalError = false;
      reconnectAttempt = 0;
      connect();
    },
    stop: () => {
      stopped = true;
      clearReconnect();
      const current = socket;
      socket = null;
      if (!current) return;
      current.removeAllListeners();
      if (current.readyState === WebSocket.OPEN || current.readyState === WebSocket.CONNECTING) {
        current.close(1000, "Desktop sync stopped");
      }
    },
  };
}
