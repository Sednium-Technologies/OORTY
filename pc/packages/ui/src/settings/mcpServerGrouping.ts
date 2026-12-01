import type { OortyMcpServer } from "@oorty/shared";

/**
 * MCP 目录的组织维度。
 *
 * 之前列表只有「已安装」和「按插件」两种分组：本地 stdio server、远端 HTTP server 和
 * 需要重新授权的 server 全挤在同一个列表里。传输协议和状态是用户实际用来判断
 * 「该动哪个 server」的两个维度，所以单独抽成纯函数，让过滤和分组共用同一判据。
 */
export type McpTransportKind = "stdio" | "http" | "sse" | "other";

const HTTP_TRANSPORT_TYPES = new Set(["http", "streamablehttp", "streamable-http", "https"]);
const SSE_TRANSPORT_TYPES = new Set(["sse"]);

export function resolveMcpTransportKind(server: Pick<OortyMcpServer, "config">): McpTransportKind {
  const declared = server.config.type?.trim().toLowerCase();
  if (declared) {
    if (declared === "stdio") return "stdio";
    if (HTTP_TRANSPORT_TYPES.has(declared)) return "http";
    if (SSE_TRANSPORT_TYPES.has(declared)) return "sse";
    return "other";
  }
  // 没有显式 type 时按配置形态兜底：没有命令就是 URL 型传输。
  return server.config.command?.trim() ? "stdio" : "http";
}

export type McpStatusFilter = "all" | "attention" | "connected" | "disabled";

/** 需要用户介入：连不上、报错，或授权已发起但未完成。 */
export function isMcpServerNeedingAttention(server: OortyMcpServer): boolean {
  if (!server.enabled) return false;
  return Boolean(server.authorization?.authorizationUrl) || server.status === "error";
}

export function matchesMcpStatusFilter(server: OortyMcpServer, filter: McpStatusFilter): boolean {
  switch (filter) {
    case "attention":
      return isMcpServerNeedingAttention(server);
    case "connected":
      return server.enabled && server.status === "connected";
    case "disabled":
      return !server.enabled;
    case "all":
      return true;
  }
}

export type McpStatusFilterCounts = Record<McpStatusFilter, number>;

export function buildMcpStatusFilterCounts(servers: readonly OortyMcpServer[]): McpStatusFilterCounts {
  const counts: McpStatusFilterCounts = { all: servers.length, attention: 0, connected: 0, disabled: 0 };
  for (const server of servers) {
    if (isMcpServerNeedingAttention(server)) counts.attention += 1;
    else if (!server.enabled) counts.disabled += 1;
    else if (server.status === "connected") counts.connected += 1;
  }
  return counts;
}

/** 保持既有顺序：需要关注的 server 排前面，其余按输入顺序。 */
export function sortMcpServersForDirectory(servers: readonly OortyMcpServer[]): OortyMcpServer[] {
  return servers
    .map((server, index) => ({ index, server }))
    .toSorted((left, right) => {
      const leftAttention = isMcpServerNeedingAttention(left.server);
      const rightAttention = isMcpServerNeedingAttention(right.server);
      return Number(rightAttention) - Number(leftAttention) || left.index - right.index;
    })
    .map(({ server }) => server);
}

/** 本地 server 按传输协议分组；空分组不产出，避免出现只有标题的空 section。 */
export function groupLocalMcpServersByTransport(
  servers: readonly OortyMcpServer[],
): { kind: McpTransportKind; servers: OortyMcpServer[] }[] {
  const order: McpTransportKind[] = ["stdio", "http", "sse", "other"];
  const grouped = new Map<McpTransportKind, OortyMcpServer[]>();
  for (const server of servers) {
    const kind = resolveMcpTransportKind(server);
    const bucket = grouped.get(kind);
    if (bucket) bucket.push(server);
    else grouped.set(kind, [server]);
  }
  return order.flatMap((kind) => {
    const bucket = grouped.get(kind);
    return bucket && bucket.length > 0 ? [{ kind, servers: bucket }] : [];
  });
}