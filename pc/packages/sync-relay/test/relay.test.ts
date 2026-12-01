import assert from "node:assert/strict";
import { test } from "node:test";
import { WebSocket } from "ws";
import {
  BUFFERED_HIGH_WATERMARK_BYTES,
  MAX_BUFFERED_BYTES,
  OORTY_RELAY_PATH,
  startOortyRelay,
  type OortyRelayServer,
} from "../src/server.js";

const TOKEN = "test-relay-token-0123456789abcdef0123456789abcdef";
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

function endpoint(relay: OortyRelayServer, role: "host" | "client", room: string, token = TOKEN) {
  return `ws://127.0.0.1:${relay.port}${OORTY_RELAY_PATH}?role=${role}&room=${room}&token=${token}`;
}

function opened(socket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
}

function nextMessage(socket: WebSocket): Promise<string> {
  return new Promise((resolve, reject) => {
    socket.once("message", (data) => resolve(data.toString()));
    socket.once("error", reject);
  });
}

function closed(socket: WebSocket): Promise<number> {
  return new Promise((resolve) => socket.once("close", (code) => resolve(code)));
}

async function withRelay(run: (relay: OortyRelayServer) => Promise<void>): Promise<void> {
  const relay = await startOortyRelay({ host: "127.0.0.1", port: 0, logger: silent });
  try {
    await run(relay);
  } finally {
    await relay.close();
  }
}

test("relay pipes frames both ways after host and client join", async () => {
  await withRelay(async (relay) => {
    const host = new WebSocket(endpoint(relay, "host", "room-basic-0123456789"));
    await opened(host);
    const client = new WebSocket(endpoint(relay, "client", "room-basic-0123456789"));
    await opened(client);

    const toClient = nextMessage(client);
    host.send("desktop-frame");
    assert.equal(await toClient, "desktop-frame");

    const toHost = nextMessage(host);
    client.send("mobile-frame");
    assert.equal(await toHost, "mobile-frame");

    host.close();
    client.close();
  });
});

test("relay buffers early client frames until the desktop connects", async () => {
  await withRelay(async (relay) => {
    const client = new WebSocket(endpoint(relay, "client", "room-early-0123456789"));
    await opened(client);
    client.send("early-pair-frame");

    const host = new WebSocket(endpoint(relay, "host", "room-early-0123456789"));
    const earlyFrame = nextMessage(host);
    await opened(host);
    assert.equal(await earlyFrame, "early-pair-frame");

    host.close();
    client.close();
  });
});

test("relay rejects a mismatched room token", async () => {
  await withRelay(async (relay) => {
    const host = new WebSocket(endpoint(relay, "host", "room-token-0123456789"));
    await opened(host);
    const client = new WebSocket(
      endpoint(
        relay,
        "client",
        "room-token-0123456789",
        "wrong-token-0123456789abcdef0123456789abcdef",
      ),
    );
    const code = await closed(client);
    assert.equal(code, 1008);
    host.close();
  });
});

test("relay closes the mobile socket when the desktop disconnects", async () => {
  await withRelay(async (relay) => {
    const host = new WebSocket(endpoint(relay, "host", "room-drop-0123456789"));
    await opened(host);
    const client = new WebSocket(endpoint(relay, "client", "room-drop-0123456789"));
    await opened(client);

    const clientClosed = closed(client);
    host.terminate();
    assert.equal(await clientClosed, 1012);
  });
});

test("relay allows a desktop reconnect in the same room and keeps piping", async () => {
  await withRelay(async (relay) => {
    const room = "room-reconnect-0123456789";
    const firstHost = new WebSocket(endpoint(relay, "host", room));
    await opened(firstHost);
    const firstClient = new WebSocket(endpoint(relay, "client", room));
    await opened(firstClient);
    const firstClientClosed = closed(firstClient);
    firstHost.terminate();
    await firstClientClosed;

    const host = new WebSocket(endpoint(relay, "host", room));
    await opened(host);
    const client = new WebSocket(endpoint(relay, "client", room));
    await opened(client);

    const toClient = nextMessage(client);
    host.send("after-reconnect");
    assert.equal(await toClient, "after-reconnect");

    host.close();
    client.close();
  });
});

test("relay enforces MAX_BUFFERED_BYTES limit when peer is absent", async () => {
  await withRelay(async (relay) => {
    const room = "room-overflow-0123456789";
    const client = new WebSocket(endpoint(relay, "client", room));
    await opened(client);
    const clientClosed = closed(client);

    // Send chunks totaling > MAX_BUFFERED_BYTES (512 KB) while host is offline
    const chunk = Buffer.alloc(BUFFERED_HIGH_WATERMARK_BYTES, 0x41);
    client.send(chunk);
    client.send(Buffer.alloc(MAX_BUFFERED_BYTES - BUFFERED_HIGH_WATERMARK_BYTES + 1024, 0x42));

    assert.equal(await clientClosed, 1013);
  });
});
