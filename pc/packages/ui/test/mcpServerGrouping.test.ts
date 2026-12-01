import assert from "node:assert/strict";
import test from "node:test";
import type { OortyMcpServer } from "@oorty/shared";
import {
  buildMcpStatusFilterCounts,
  groupLocalMcpServersByTransport,
  isMcpServerNeedingAttention,
  matchesMcpStatusFilter,
  resolveMcpTransportKind,
  sortMcpServersForDirectory,
} from "../src/settings/mcpServerGrouping.js";

function createMockServer(partial: Partial<OortyMcpServer>): OortyMcpServer {
  return {
    id: "test-server",
    name: "Test Server",
    enabled: true,
    status: "connected",
    scope: "user",
    config: {},
    ...partial,
  };
}

test("resolveMcpTransportKind identifies stdio, http, sse, and other correctly", () => {
  assert.equal(
    resolveMcpTransportKind(createMockServer({ config: { type: "stdio", command: "node" } })),
    "stdio",
  );
  assert.equal(
    resolveMcpTransportKind(createMockServer({ config: { type: "http", url: "https://api.test" } })),
    "http",
  );
  assert.equal(
    resolveMcpTransportKind(createMockServer({ config: { type: "streamableHttp", url: "https://api.test" } })),
    "http",
  );
  assert.equal(
    resolveMcpTransportKind(createMockServer({ config: { type: "sse", url: "https://api.test/sse" } })),
    "sse",
  );
  assert.equal(
    resolveMcpTransportKind(createMockServer({ config: { type: "websocket" } })),
    "other",
  );
  // Default fallback without explicit type
  assert.equal(
    resolveMcpTransportKind(createMockServer({ config: { command: "python" } })),
    "stdio",
  );
  assert.equal(
    resolveMcpTransportKind(createMockServer({ config: { url: "https://api.test" } })),
    "http",
  );
});

test("isMcpServerNeedingAttention flags errors and pending authorizations for enabled servers", () => {
  const normal = createMockServer({ enabled: true, status: "connected" });
  assert.equal(isMcpServerNeedingAttention(normal), false);

  const errorServer = createMockServer({ enabled: true, status: "error" });
  assert.equal(isMcpServerNeedingAttention(errorServer), true);

  const authServer = createMockServer({
    enabled: true,
    status: "connecting",
    authorization: { authorizationUrl: "https://auth.example.com" },
  });
  assert.equal(isMcpServerNeedingAttention(authServer), true);

  const disabledError = createMockServer({ enabled: false, status: "error" });
  assert.equal(isMcpServerNeedingAttention(disabledError), false);
});

test("matchesMcpStatusFilter and buildMcpStatusFilterCounts handle all filter modes", () => {
  const s1 = createMockServer({ id: "s1", enabled: true, status: "connected" });
  const s2 = createMockServer({ id: "s2", enabled: true, status: "error" });
  const s3 = createMockServer({ id: "s3", enabled: false, status: "stopped" });

  const servers = [s1, s2, s3];
  const counts = buildMcpStatusFilterCounts(servers);
  assert.deepEqual(counts, {
    all: 3,
    connected: 1,
    attention: 1,
    disabled: 1,
  });

  assert.equal(matchesMcpStatusFilter(s1, "connected"), true);
  assert.equal(matchesMcpStatusFilter(s1, "attention"), false);
  assert.equal(matchesMcpStatusFilter(s2, "attention"), true);
  assert.equal(matchesMcpStatusFilter(s3, "disabled"), true);
  assert.equal(matchesMcpStatusFilter(s3, "all"), true);
});

test("sortMcpServersForDirectory moves servers needing attention to the top", () => {
  const s1 = createMockServer({ id: "s1", enabled: true, status: "connected" });
  const s2 = createMockServer({ id: "s2", enabled: true, status: "error" });
  const s3 = createMockServer({ id: "s3", enabled: true, status: "connected" });

  const sorted = sortMcpServersForDirectory([s1, s2, s3]);
  assert.deepEqual(sorted.map((s) => s.id), ["s2", "s1", "s3"]);
});

test("groupLocalMcpServersByTransport groups servers by transport kind without empty buckets", () => {
  const stdio1 = createMockServer({ id: "stdio1", config: { command: "node" } });
  const stdio2 = createMockServer({ id: "stdio2", config: { command: "python" } });
  const http1 = createMockServer({ id: "http1", config: { type: "http" } });

  const groups = groupLocalMcpServersByTransport([stdio1, http1, stdio2]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].kind, "stdio");
  assert.deepEqual(groups[0].servers.map((s) => s.id), ["stdio1", "stdio2"]);
  assert.equal(groups[1].kind, "http");
  assert.deepEqual(groups[1].servers.map((s) => s.id), ["http1"]);
});
