/* eslint-disable max-lines -- HTTP、WebSocket 与静态资源路由集中注册，保持同一鉴权顺序。 */
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { basename, extname, relative, resolve, sep } from "node:path";
import { hostname } from "node:os";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import type { WebSocket } from "ws";
import {
  Emitter,
  VSBuffer,
  SocketProtocol,
  ChannelServer,
  LoggingChannelServer,
  type ISocket,
} from "@oorty/rpc";
import {
  ServiceCollection,
  IOortyAgentService,
  createOortyAgentConnectionScope,
  IFileService,
  IGitService,
  ISystemService,
  ITerminalService,
  IBotsService,
  IProviderProvisioningTargetService,
} from "@oorty/services";
import {
  botProviders,
  formatLogPrefix,
  formatZodError,
  remoteTargetSchema,
  SERVER_REMOTE_PROTOCOL_VERSION,
  OORTY_RPC_HOST_CAPABILITY_HEADER,
  OORTY_VERSION,
  type BotProvider,
  type ServerRemoteInfo,
  type ServerRemoteWorkspaceInfo,
} from "@oorty/shared";
import { connectRemote, createRemoteBackend, type RemoteConnection } from "./remote/index.js";
import { createHostCapabilityStore } from "./hostCapability.js";
import { getServerSyncService, type StartSyncInput } from "./sync/service.js";

function wrapWebSocket(ws: WebSocket): ISocket {
  const onData = new Emitter<VSBuffer>();
  const onClose = new Emitter<void>();
  const onEnd = new Emitter<void>();

  ws.on("message", (raw: Buffer | ArrayBuffer | Buffer[]) => {
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer);
    onData.fire(VSBuffer.wrap(new Uint8Array(buf)));
  });
  ws.on("close", () => {
    onClose.fire();
    onEnd.fire();
  });
  ws.on("error", () => {
    onClose.fire();
    onEnd.fire();
  });

  return {
    onData: onData.event,
    onClose: onClose.event,
    onEnd: onEnd.event,
    write(buffer: VSBuffer) {
      if (ws.readyState === ws.OPEN) {
        ws.send(buffer.buffer);
      }
    },
    end() {
      ws.close();
    },
    drain() {
      return Promise.resolve();
    },
    dispose() {
      ws.close();
    },
  };
}

const log = (...args: unknown[]) =>
  console.log(formatLogPrefix("oorty-server:http", process.pid), ...args);

function setupChannelServer(
  ws: WebSocket,
  services: ServiceCollection,
  clientMode: "desktop-continuous" | "web-remote-replayable",
) {
  const socket = wrapWebSocket(ws);
  const protocol = new SocketProtocol(socket);
  const rawServer = new ChannelServer(protocol, "server");
  // 用日志中间件包装，统一记录所有 RPC 调用
  const server = new LoggingChannelServer(rawServer, log);
  const agentService = services.getOptional(IOortyAgentService);
  const connectionScope = agentService
    ? createOortyAgentConnectionScope(agentService, {
        connectionId: `server-ws-${randomUUID()}`,
        clientMode,
        role: clientMode === "desktop-continuous" ? "trusted-host-relay" : "terminal-client",
      })
    : undefined;
  const overrides = new Map<string, unknown>();
  if (connectionScope) {
    overrides.set(IOortyAgentService.channelName, connectionScope.service);
  }
  // Provisioning 携带跨 Environment 凭据，只允许 Desktop trusted host 使用；普通 Web
  // remote/replayable 客户端即使知道频道名，也不能获得 target 写入接口。
  if (
    clientMode !== "desktop-continuous" &&
    services.getOptional(IProviderProvisioningTargetService)
  ) {
    overrides.set(IProviderProvisioningTargetService.channelName, {
      apply: async () => {
        throw new Error("Provider Provisioning 仅支持受信 Desktop Host");
      },
    });
  }
  services.exposeOnChannelServer(server, overrides);
  socket.onClose(() => {
    void connectionScope?.dispose();
    rawServer.dispose();
  });
}

/** 存储 web 模式下的远程连接，key 为随机 ID */
const remoteConnections = new Map<string, RemoteConnection>();

function generateId(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

interface HttpServerOptions {
  serverId?: string;
  name?: string;
  host?: string;
  authRequired?: boolean;
  authToken?: string;
  spaFallback?: boolean;
  staticRoot?: string;
  workspaces?: ServerRemoteWorkspaceInfo[];
}

function readTrimmedEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function resolveServerId(options: HttpServerOptions): string {
  return (
    options.serverId?.trim() || readTrimmedEnv("OORTY_SERVER_ID") || hostname() || "oorty-server"
  );
}

function resolveServerWorkspaces(options: HttpServerOptions): ServerRemoteWorkspaceInfo[] {
  if (options.workspaces) {
    return options.workspaces;
  }
  const workspacePath = readTrimmedEnv("OORTY_SERVER_WORKSPACE") || process.cwd();
  return [
    {
      path: workspacePath,
      label: basename(workspacePath) || workspacePath,
    },
  ];
}

function createServerInfo(options: HttpServerOptions, authRequired: boolean): ServerRemoteInfo {
  return {
    serverId: resolveServerId(options),
    ...(options.name?.trim() || readTrimmedEnv("OORTY_SERVER_NAME")
      ? { name: options.name?.trim() || readTrimmedEnv("OORTY_SERVER_NAME") }
      : {}),
    version: OORTY_VERSION,
    protocolVersion: SERVER_REMOTE_PROTOCOL_VERSION,
    authRequired,
    workspaces: resolveServerWorkspaces(options),
    capabilities: {
      desktopContinuous: true,
      websocketRpc: true,
      processResourceTelemetry: true,
    },
  };
}

const oortyLiteTokenCookieName = "oorty_lite_token";
const HOST_CAPABILITY_QUERY_PARAM = "capability";
const HOST_WEBSOCKET_PATH = "/ws/host";
// Tauri 的 WebView origin 不是标准 http(s) origin，必须显式放行；其余外部网页
// origin 只有在本机回环或同源时才允许建立 WebSocket，否则任何网页都能借浏览器
// 自动携带的 cookie/token 发起 RPC。
const allowedTauriOrigins = new Set([
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);

const staticMimeTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function parseCookieHeader(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) {
    return cookies;
  }
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name) {
      cookies.set(name, value);
    }
  }
  return cookies;
}

function readBearerToken(header: string | undefined): string | undefined {
  if (!header) {
    return undefined;
  }
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || undefined;
}

function hasValidLiteToken(c: Context, token: string): boolean {
  const url = new URL(c.req.url);
  if (url.searchParams.get("token") === token) {
    c.header(
      "Set-Cookie",
      `${oortyLiteTokenCookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax`,
    );
    return true;
  }
  if (readBearerToken(c.req.header("authorization")) === token) {
    return true;
  }
  if (c.req.header("x-oorty-server-token")?.trim() === token) {
    return true;
  }
  return parseCookieHeader(c.req.header("cookie")).get(oortyLiteTokenCookieName) === token;
}

function isTokenProtectedPath(pathname: string): boolean {
  return pathname === "/ws" || pathname.startsWith("/ws/") || pathname.startsWith("/api/");
}

function isWebSocketUpgradePath(pathname: string): boolean {
  return pathname === "/ws" || pathname.startsWith("/ws/");
}

function isLoopbackOrigin(origin: URL): boolean {
  const hostname = origin.hostname.toLowerCase();
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

function isAllowedWebSocketOrigin(
  origin: string | undefined,
  requestUrl: string,
  hostHeader: string | undefined,
): boolean {
  if (!origin?.trim()) {
    // 非浏览器客户端不会发送 Origin；没有 Origin 时无法做跨站判断，保持兼容。
    return true;
  }
  const normalizedOrigin = origin.trim();
  if (allowedTauriOrigins.has(normalizedOrigin)) {
    return true;
  }

  let originUrl: URL;
  try {
    originUrl = new URL(normalizedOrigin);
  } catch {
    return false;
  }
  if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") {
    return false;
  }
  if (isLoopbackOrigin(originUrl)) {
    return true;
  }

  try {
    const requestUrlObject = new URL(requestUrl);
    if (originUrl.origin === requestUrlObject.origin) {
      return true;
    }
    // 反向代理/隧道场景下请求 URL 可能已改写成回环地址，Host 头仍保留外部来源；
    // 只接受与 Host 完全一致的 origin，第三方网页仍然会被拒绝。
    if (hostHeader?.trim()) {
      const requestOrigin = new URL(`${requestUrlObject.protocol}//${hostHeader.trim()}`);
      if (originUrl.origin === requestOrigin.origin) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function readHostCapability(c: Context): string | undefined {
  return (
    c.req.header(OORTY_RPC_HOST_CAPABILITY_HEADER)?.trim() ||
    new URL(c.req.url).searchParams.get(HOST_CAPABILITY_QUERY_PARAM)?.trim() ||
    undefined
  );
}

function resolveAuthToken(options: HttpServerOptions): string | undefined {
  // OORTY_SERVER_TOKEN 是历史变量名，OORTY_SERVER_AUTH_TOKEN 是当前入口变量。
  // 两者必须解析成同一个 token，否则 /api/server-info 的 authRequired 会和实际
  // 鉴权中间件使用的 token 不一致。
  return (
    options.authToken?.trim() ||
    readTrimmedEnv("OORTY_SERVER_AUTH_TOKEN") ||
    readTrimmedEnv("OORTY_SERVER_TOKEN")
  );
}

function isStaticFallbackAllowed(pathname: string): boolean {
  return !isTokenProtectedPath(pathname);
}

function isInsideDirectory(root: string, candidate: string): boolean {
  const diff = relative(root, candidate);
  return diff === "" || (!diff.startsWith("..") && !diff.includes(`..${sep}`));
}

async function resolveStaticFile(
  staticRoot: string,
  pathname: string,
  spaFallback: boolean,
): Promise<string | null> {
  const root = resolve(staticRoot);
  const normalizedPathname = pathname === "/" ? "/index.html" : pathname;
  const relativePath = decodeURIComponent(normalizedPathname).replace(/^\/+/, "");
  let candidate = resolve(root, relativePath);
  if (!isInsideDirectory(root, candidate)) {
    return null;
  }

  try {
    const candidateStat = await stat(candidate);
    if (candidateStat.isDirectory()) {
      candidate = resolve(candidate, "index.html");
      if (!isInsideDirectory(root, candidate)) {
        return null;
      }
      const indexStat = await stat(candidate);
      return indexStat.isFile() ? candidate : null;
    }
    if (candidateStat.isFile()) {
      return candidate;
    }
  } catch {
    // 静态资源未命中时再进入 SPA fallback，保留真实文件错误的 404 语义。
  }

  if (!spaFallback || !isStaticFallbackAllowed(pathname)) {
    return null;
  }
  const indexFile = resolve(root, "index.html");
  try {
    const indexStat = await stat(indexFile);
    return indexStat.isFile() ? indexFile : null;
  } catch {
    return null;
  }
}

function staticContentType(filePath: string): string {
  return staticMimeTypes[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

export function createHttpServer(
  services: ServiceCollection,
  port = 3030,
  options: HttpServerOptions = {},
) {
  const app = new Hono();
  app.use(
    "*",
    cors({
      origin: (origin) => {
        if (!origin) return "*";
        return origin;
      },
      allowMethods: ["GET", "POST", "OPTIONS", "HEAD", "PUT", "DELETE"],
      allowHeaders: [
        "Authorization",
        "Content-Type",
        "x-oorty-server-token",
        "x-oorty-rpc-host-capability",
        "oorty_lite_token",
      ],
      exposeHeaders: ["Content-Length", "X-Oorty-Version"],
      maxAge: 86400,
      credentials: true,
    }),
  );
  const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
  const hostCapabilities = createHostCapabilityStore();

  const authToken = resolveAuthToken(options);
  // authRequired 必须与实际启用的中间件一致；即使只设置了 env token，也要在
  // /api/server-info 上如实告知客户端需要鉴权。
  const authRequired = options.authRequired ?? Boolean(authToken);
  app.use("*", async (c, next) => {
    if (c.req.method === "OPTIONS") {
      return next();
    }
    const pathname = new URL(c.req.url).pathname;
    if (
      isWebSocketUpgradePath(pathname) &&
      !isAllowedWebSocketOrigin(c.req.header("origin"), c.req.url, c.req.header("host"))
    ) {
      return c.json({ error: "Forbidden origin" }, 403);
    }
    if (authRequired && isTokenProtectedPath(pathname)) {
      // /ws/host 使用短期一次性 capability 作为升级凭据，已经由受 token 保护的
      // /api/rpc-host-capability 签发，因此不再重复要求 lite token，否则浏览器
      // WebSocket 无法携带自定义 header 时会永远卡在 401。
      const capabilityProtected = pathname === HOST_WEBSOCKET_PATH;
      const validToken = authToken !== undefined && hasValidLiteToken(c, authToken);
      if (!capabilityProtected && !validToken) {
        return c.json({ error: "Unauthorized" }, 401);
      }
    }
    await next();
  });

  app.get("/api/server-info", (c) => c.json(createServerInfo(options, authRequired)));
  app.post("/api/rpc-host-capability", (c) => c.json(hostCapabilities.issue()));

  const syncService = getServerSyncService(services);
  const readSyncInput = async (c: Context): Promise<StartSyncInput> => {
    const raw = await c.req.json().catch(() => ({}));
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
    const input = raw as Record<string, unknown>;
    if (
      input.relayUrl !== undefined &&
      input.relayUrl !== null &&
      typeof input.relayUrl !== "string"
    ) {
      throw new Error("relayUrl must be a string or null");
    }
    return {
      ...(typeof input.port === "number" ? { port: input.port } : {}),
      ...(typeof input.workspacePath === "string" ? { workspacePath: input.workspacePath } : {}),
      ...(typeof input.workspaceIdentity === "string"
        ? { workspaceIdentity: input.workspaceIdentity }
        : {}),
      ...(input.relayUrl === null || typeof input.relayUrl === "string"
        ? { relayUrl: input.relayUrl }
        : {}),
    };
  };

  app.get("/api/sync/status", (c) => c.json(syncService.getStatus()));
  app.post("/api/sync/start", async (c) => {
    try {
      return c.json(await syncService.start(await readSyncInput(c)));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "sync start failed" }, 400);
    }
  });
  app.post("/api/sync/refresh", async (c) => {
    try {
      return c.json(await syncService.refresh(await readSyncInput(c)));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "sync refresh failed" }, 400);
    }
  });
  app.post("/api/sync/stop", async (c) => {
    try {
      return c.json(await syncService.stop());
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "sync stop failed" }, 400);
    }
  });
  app.post("/api/sync/relay-url", async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const url =
      typeof raw === "object" && raw !== null && !Array.isArray(raw)
        ? (raw as Record<string, unknown>).url
        : undefined;
    if (url !== null && typeof url !== "string") {
      return c.json({ error: "url must be a string or null" }, 400);
    }
    try {
      if (typeof url === "string" && url.trim()) {
        const parsed = new URL(url.trim());
        if (parsed.protocol !== "wss:" && parsed.protocol !== "ws:") {
          return c.json({ error: "relay URL must use ws:// or wss://" }, 400);
        }
      }
      return c.json(syncService.setRelayUrl(url));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "relay update failed" }, 400);
    }
  });

  // 普通 `/ws` 永远是 terminal-client；浏览器/任意客户端设置旧 mode header
  // 都不能再把自己提升为 trusted host。
  app.get(
    "/ws",
    upgradeWebSocket(() => ({
      onOpen(_event, ws) {
        setupChannelServer(ws.raw as WebSocket, services, "web-remote-replayable");
      },
    })),
  );

  const upgradeTrustedHostWebSocket = upgradeWebSocket(() => ({
    onOpen(_event, ws) {
      setupChannelServer(ws.raw as WebSocket, services, "desktop-continuous");
    },
  }));
  app.use(HOST_WEBSOCKET_PATH, async (c, next) => {
    // 浏览器 WebSocket 构造函数无法设置自定义 header，必须支持 query 传递。
    // consume() 会先删除再校验，保证 capability 只能成功消费一次。
    if (!hostCapabilities.consume(readHostCapability(c))) {
      return c.json({ error: "Invalid or expired host capability" }, 401);
    }
    await next();
  });
  app.get("/ws/host", upgradeTrustedHostWebSocket);

  // Web 模式下发起远程连接
  app.post("/api/connect-remote", async (c) => {
    const rawBody = await c.req.json();
    const parsedBody = remoteTargetSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return c.json({ error: `Invalid request body: ${formatZodError(parsedBody.error)}` }, 400);
    }
    const body = parsedBody.data;

    try {
      const backend = await createRemoteBackend(body);
      const connection = await connectRemote(backend);
      const id = generateId();
      remoteConnections.set(id, connection);

      return c.json({ id });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  const handleBotCallback = async (c: Context) => {
    const provider = c.req.param("provider") as BotProvider;
    if (!botProviders.includes(provider)) {
      return c.json({ error: `Unsupported provider: ${provider}` }, 400);
    }
    if (provider !== "webhook") {
      return c.json({ error: `Provider ${provider} does not support HTTP callbacks.` }, 400);
    }
    const botsService = services.getOptional(IBotsService);
    if (!botsService) {
      return c.json({ error: "Bots service is not available." }, 503);
    }
    const rawBodyText = await c.req.text().catch(() => "");
    let rawBody: unknown = {};
    if (rawBodyText) {
      try {
        rawBody = JSON.parse(rawBodyText) as unknown;
      } catch {
        rawBody = { payload: rawBodyText };
      }
    }
    const webhookSecret = c.req.header("x-oorty-bot-secret");
    const botId = c.req.param("botId");
    const result = await botsService.handleProviderCallbackResponse(provider, {
      ...(typeof rawBody === "object" && rawBody !== null ? rawBody : { payload: rawBody }),
      rawBody: rawBodyText,
      ...(botId ? { botId } : {}),
      ...(webhookSecret ? { webhookSecret } : {}),
    });
    const responseBody = result.responseBody ?? { ok: result.ok, replies: result.replies };
    if (result.status === 400) {
      return c.json(responseBody, 400);
    }
    if (result.status === 401) {
      return c.json(responseBody, 401);
    }
    if (result.status === 503) {
      // Bugfix：Bot 业务失败必须把可重试状态透传给 HTTP provider；返回 200 会让
      // webhook/网关误以为消息已消费，效果与提前提交 Telegram offset 相同。
      return c.json(responseBody, 503);
    }
    return c.json(responseBody, 200);
  };

  app.post("/api/bots/:provider", handleBotCallback);
  app.post("/api/bots/:provider/:botId", handleBotCallback);

  // 远程连接的 WebSocket 端点，将远程 services 桥接给浏览器
  app.get(
    "/ws/remote/:id",
    upgradeWebSocket((c) => {
      const id = c.req.param("id");
      return {
        onOpen(_event, ws) {
          if (!id) {
            ws.close(4000, "Missing remote connection id");
            return;
          }
          const connection = remoteConnections.get(id);
          if (!connection) {
            ws.close(4004, "Remote connection not found");
            return;
          }
          // 一个连接只给一个 WS 客户端使用，取出后从 Map 移除
          remoteConnections.delete(id);

          // 将远程 services 包装为 ServiceCollection，复用 exposeOnChannelServer 统一注册
          const remoteServices = new ServiceCollection()
            .register(IFileService, connection.services.fileService)
            .register(IGitService, connection.services.gitService)
            .register(ISystemService, connection.services.systemService)
            .register(ITerminalService, connection.services.terminalService);

          setupChannelServer(ws.raw as WebSocket, remoteServices, "web-remote-replayable");
        },
      };
    }),
  );

  if (options.staticRoot?.trim()) {
    const staticRoot = options.staticRoot.trim();
    app.get("*", async (c) => {
      const pathname = new URL(c.req.url).pathname;
      const filePath = await resolveStaticFile(staticRoot, pathname, options.spaFallback ?? true);
      if (!filePath) {
        return c.notFound();
      }
      return c.body(await readFile(filePath), 200, {
        "Cache-Control": filePath.endsWith("index.html")
          ? "no-cache"
          : "public, max-age=31536000, immutable",
        "Content-Type": staticContentType(filePath),
      });
    });
  }

  const server = serve({ fetch: app.fetch, hostname: options.host, port }, () => {
    const address = server.address();
    const listenPort = typeof address === "object" && address ? address.port : port;
    const listenHost = options.host?.trim() || "localhost";
    log(`http://${listenHost}:${listenPort}`);
  });

  injectWebSocket(server);

  return server;
}
