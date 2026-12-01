import { invoke } from "@tauri-apps/api/core";
import type {
  OortyNativePlatform,
  RemoteGatewayConfig,
  RemoteGatewayStatus,
  TunnelStartRequest,
  TunnelStatus,
} from "@oorty/shared";

interface RawRustGatewayStatus {
  active: boolean;
  port: number;
  local_ip?: string;
  localIp?: string;
  qr_payload?: string;
  qrPayload?: string;
  connected_clients?: number;
  connectedClients?: number;
  pairing_code?: string | null;
  pairingCode?: string | null;
  pairing_secret?: string | null;
  pairingSecret?: string | null;
  auth_token?: string | null;
  authToken?: string | null;
  dist_dir?: string | null;
  distDir?: string | null;
  workspace_root?: string | null;
  workspaceRoot?: string | null;
  upstream_ws_url?: string | null;
  upstreamWsUrl?: string | null;
}

function normalizeGatewayStatus(raw: RawRustGatewayStatus): RemoteGatewayStatus {
  return {
    active: raw.active,
    port: raw.port,
    localIp: raw.localIp ?? raw.local_ip ?? "127.0.0.1",
    qrPayload: raw.qrPayload ?? raw.qr_payload ?? "",
    connectedClients: raw.connectedClients ?? raw.connected_clients ?? 0,
    pairingCode: raw.pairingCode ?? raw.pairing_code ?? null,
    pairingSecret: raw.pairingSecret ?? raw.pairing_secret ?? null,
    authToken: raw.authToken ?? raw.auth_token ?? null,
    distDir: raw.distDir ?? raw.dist_dir ?? null,
    workspaceRoot: raw.workspaceRoot ?? raw.workspace_root ?? null,
    upstreamWsUrl: raw.upstreamWsUrl ?? raw.upstream_ws_url ?? null,
  };
}

export function createRemoteGatewayMethods(): Pick<
  OortyNativePlatform,
  | "startRemoteGateway"
  | "stopRemoteGateway"
  | "getRemoteGatewayStatus"
  | "startRemoteTunnel"
  | "stopRemoteTunnel"
> {
  return {
    startRemoteGateway: async (config?: RemoteGatewayConfig): Promise<RemoteGatewayStatus> => {
      const raw = await invoke<RawRustGatewayStatus>("remote_gateway_start", {
        config: config ?? null,
      });
      return normalizeGatewayStatus(raw);
    },
    stopRemoteGateway: async (): Promise<RemoteGatewayStatus> => {
      const raw = await invoke<RawRustGatewayStatus>("remote_gateway_stop");
      return normalizeGatewayStatus(raw);
    },
    getRemoteGatewayStatus: async (): Promise<RemoteGatewayStatus> => {
      const raw = await invoke<RawRustGatewayStatus>("remote_gateway_status");
      return normalizeGatewayStatus(raw);
    },
    startRemoteTunnel: async (request: TunnelStartRequest): Promise<TunnelStatus> =>
      invoke("remote_tunnel_start", { request }),
    stopRemoteTunnel: async (): Promise<TunnelStatus> => invoke("remote_tunnel_stop"),
  };
}
