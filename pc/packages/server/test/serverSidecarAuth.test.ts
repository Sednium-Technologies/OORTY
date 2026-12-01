import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket, { type ClientOptions } from "ws";
import {
  ChannelClient,
  Emitter,
  ProxyChannel,
  SocketProtocol,
  VSBuffer,
  type ISocket,
} from "@oorty/rpc";
import { IFileWatcherService, ServiceCollection } from "@oorty/services";
import { createFileWatcherService } from "@oorty/services/node";
import type { FileWatchEvent } from "@oorty/shared";
import { createHttpServer } from "../src/http.js";

type HttpServer = ReturnType<typeof createHttpServer>;

interface TestServerOptions {
  authToken?: string;
  authRequired?: boolean;
  services?: ServiceCollection;
}

const serverEnvKeys = [
  "OORTY_SERVER_AUTH_TOKEN",
  "OORTY_SERVER_TOKEN",
  "OORTY_SERVER_ID",
  "OORTY_SERVER_NAME",
  "OORTY_SERVER_WORKSPACE",
] as const;

const savedServerEnv = new Map<string, string | undefined>();
for (const key of serverEnvKeys) {
  savedServerEnv.set(key, process.env[key]);
  delete process.env[key];
}
after(() => {
  for (const key of serverEnvKeys) {
    const saved = savedServerEnv.get(key);
    if (saved === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = saved;
    }
  }
});

async function startServer(options: TestServerOptions = {}): Promise<{
  server: HttpServer;
  port: number;
}> {
  const { services = new ServiceCollection(), ...httpOptions } = options;
  const server = createHttpServer(services, 0, { host: "127.0.0.1", ...httpOptions });
  if (!server.listening) {
    await once(server, "listening");
  }
  const address = server.address();
  assert.ok(address && typeof address === "object", "server should expose an address");
  return { server, port: address.port };
}

async function stopServer(server: HttpServer): Promise<void> {
  if (!server.listening) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function openWebSocket(url: string, options?: ClientOptions): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, options);
    ws.once("open", () => resolve(ws));
    ws.once("unexpected-response", (_request, response) => {
      response.resume();
      reject(new Error(`Expected WebSocket upgrade but received HTTP ${response.statusCode}`));
    });
    ws.once("error", reject);
  });
}

async function expectUpgradeStatus(url: string, options?: ClientOptions): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, options);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error("timed out waiting for WebSocket upgrade rejection"));
    }, 5_000);
    const settle = (complete: () => void) => {
      clearTimeout(timer);
      complete();
    };
    ws.once("open", () => {
      settle(() => {
        ws.close();
        reject(new Error("expected WebSocket upgrade to be rejected"));
      });
    });
    ws.once("unexpected-response", (_request, response) => {
      settle(() => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
    });
    ws.once("error", (error) => {
      settle(() => reject(error));
    });
  });
}

function connectRpc(url: string): Promise<{ ws: WebSocket; client: ChannelClient }> {
  // ChannelServer 在 onOpen 时立刻发送 Initialize；必须在新 WebSocket 创建时就
  // 挂上 message 监听，不能等 open 事件的 Promise continuation，否则会漏掉初始化帧。
  const ws = new WebSocket(url);
  const client = new ChannelClient(new SocketProtocol(wrapClientWebSocket(ws)));
  return new Promise((resolve, reject) => {
    ws.once("open", () => resolve({ ws, client }));
    ws.once("unexpected-response", (_request, response) => {
      response.resume();
      reject(new Error(`Expected WebSocket upgrade but received HTTP ${response.statusCode}`));
    });
    ws.once("error", reject);
  });
}

async function closeWebSocket(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.CLOSED) {
    return;
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      ws.terminate();
      resolve();
    }, 1_000);
    ws.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
    ws.close();
  });
}

function wrapClientWebSocket(ws: WebSocket): ISocket {
  const onData = new Emitter<VSBuffer>();
  const onClose = new Emitter<void>();
  ws.on("message", (raw) => {
    const buffer = Buffer.isBuffer(raw)
      ? raw
      : Array.isArray(raw)
        ? Buffer.concat(raw)
        : Buffer.from(raw as ArrayBuffer);
    onData.fire(VSBuffer.wrap(new Uint8Array(buffer)));
  });
  ws.on("close", () => onClose.fire());
  ws.on("error", () => onClose.fire());
  return {
    onData: onData.event,
    onClose: onClose.event,
    onEnd: onClose.event,
    write(buffer) {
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

test("server token protects /api/server-info and /ws", async () => {
  const { server, port } = await startServer({ authToken: "secret-token" });
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const unauthorized = await fetch(`${baseUrl}/api/server-info`);
    assert.equal(unauthorized.status, 401);

    const authorized = await fetch(`${baseUrl}/api/server-info?token=secret-token`);
    assert.equal(authorized.status, 200);
    const info = (await authorized.json()) as { authRequired?: boolean };
    assert.equal(info.authRequired, true);

    const headerAuthorized = await fetch(`${baseUrl}/api/server-info`, {
      headers: { authorization: "Bearer secret-token" },
    });
    assert.equal(headerAuthorized.status, 200);

    assert.equal(await expectUpgradeStatus(`ws://127.0.0.1:${port}/ws`), 401);

    const ws = await openWebSocket(`ws://127.0.0.1:${port}/ws?token=secret-token`);
    await closeWebSocket(ws);
  } finally {
    await stopServer(server);
  }
});

for (const envKey of ["OORTY_SERVER_TOKEN", "OORTY_SERVER_AUTH_TOKEN"] as const) {
  test(`${envKey} drives both authRequired and the auth middleware`, async () => {
    process.env[envKey] = "env-secret";
    const { server, port } = await startServer();
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      const unauthorized = await fetch(`${baseUrl}/api/server-info`);
      assert.equal(unauthorized.status, 401);

      const authorized = await fetch(`${baseUrl}/api/server-info?token=env-secret`);
      assert.equal(authorized.status, 200);
      const info = (await authorized.json()) as { authRequired?: boolean };
      assert.equal(info.authRequired, true);
    } finally {
      delete process.env[envKey];
      await stopServer(server);
    }
  });
}

test("host capability is token protected, single-use, and accepted via query or header", async () => {
  const { server, port } = await startServer({ authToken: "secret-token" });
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const unauthorized = await fetch(`${baseUrl}/api/rpc-host-capability`, { method: "POST" });
    assert.equal(unauthorized.status, 401);

    const issued = await fetch(`${baseUrl}/api/rpc-host-capability?token=secret-token`, {
      method: "POST",
    });
    assert.equal(issued.status, 200);
    const { capability } = (await issued.json()) as { capability?: string };
    assert.equal(typeof capability, "string");
    assert.ok(capability && capability.length > 0);

    const capabilityUrl = `ws://127.0.0.1:${port}/ws/host?capability=${encodeURIComponent(capability)}`;
    const hostWs = await openWebSocket(capabilityUrl);
    await closeWebSocket(hostWs);

    assert.equal(await expectUpgradeStatus(capabilityUrl), 401);

    const headerIssued = await fetch(`${baseUrl}/api/rpc-host-capability`, {
      method: "POST",
      headers: { authorization: "Bearer secret-token" },
    });
    assert.equal(headerIssued.status, 200);
    const headerCapability = ((await headerIssued.json()) as { capability?: string }).capability;
    assert.ok(headerCapability);
    const headerWs = await openWebSocket(`ws://127.0.0.1:${port}/ws/host`, {
      headers: { "x-oorty-rpc-host-capability": headerCapability },
    });
    await closeWebSocket(headerWs);
  } finally {
    await stopServer(server);
  }
});

test("third-party WebSocket origins are rejected while loopback and same-origin are allowed", async () => {
  const { server, port } = await startServer();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  try {
    assert.equal(await expectUpgradeStatus(wsUrl, { origin: "https://malicious.com" }), 403);

    const loopbackWs = await openWebSocket(wsUrl, { origin: "http://localhost:5173" });
    await closeWebSocket(loopbackWs);

    const tauriWs = await openWebSocket(wsUrl, { origin: "tauri://localhost" });
    await closeWebSocket(tauriWs);

    const tauriHttpWs = await openWebSocket(wsUrl, { origin: "http://tauri.localhost" });
    await closeWebSocket(tauriHttpWs);

    const sameOriginWs = await openWebSocket(wsUrl, {
      origin: `http://127.0.0.1:${port}`,
    });
    await closeWebSocket(sameOriginWs);
  } finally {
    await stopServer(server);
  }
});

test("fileWatcher RPC roundtrip over WebSocket", async () => {
  const fileWatcherService = createFileWatcherService();
  const services = new ServiceCollection().register(IFileWatcherService, fileWatcherService);
  const { server, port } = await startServer({ services });
  const tempDir = await mkdtemp(join(tmpdir(), "oorty-ws-watcher-"));
  let ws: WebSocket | undefined;
  let client: ChannelClient | undefined;
  try {
    const connection = await connectRpc(`ws://127.0.0.1:${port}/ws`);
    ws = connection.ws;
    client = connection.client;
    const channel = client.getChannel(IFileWatcherService.channelName);
    const fileWatcher = ProxyChannel.toService<IFileWatcherService>(channel);

    const { id } = await fileWatcher.watch({ path: tempDir });
    const changes = fileWatcher.onDynamicChange(id);
    const received = new Promise<FileWatchEvent>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("timed out waiting for file watcher event")),
        5_000,
      );
      const disposable = changes((event) => {
        clearTimeout(timer);
        disposable.dispose();
        resolve(event);
      });
    });

    // 给 EventListen 请求到达服务端的时间，再写入触发变更。
    await delay(100);
    await writeFile(join(tempDir, "hello.txt"), "hello");

    const event = await received;
    assert.equal(event.dirPath, tempDir);

    await fileWatcher.unwatch({ id });
    fileWatcherService.disposeAll();
    client.dispose();
    client = undefined;
    await closeWebSocket(ws);
    ws = undefined;
  } finally {
    client?.dispose();
    if (ws) {
      await closeWebSocket(ws);
    }
    await stopServer(server);
    await rm(tempDir, { recursive: true, force: true });
  }
});
