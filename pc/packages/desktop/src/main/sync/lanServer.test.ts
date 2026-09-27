import assert from "node:assert/strict";
import test from "node:test";
import { WebSocket } from "ws";
import { createOortyLANSyncServer } from "./lanServer.js";

function openSocket(port: number, path = "/oorty-sync/v1"): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    const timer = setTimeout(() => reject(new Error("socket open timeout")), 2_000);
    socket.once("open", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function nextMessage(socket: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("message timeout")), 2_000);
    socket.once("message", (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    });
  });
}

test("requires exact path, first-frame pairing, and SAS confirmation", async () => {
  const server = createOortyLANSyncServer({ localIp: "127.0.0.1" });
  const status = await server.start(0);
  const payload = JSON.parse(status.qrPayload) as {
    invitationId: string;
    secret: string;
  };
  try {
    await assert.rejects(openSocket(status.port, "/wrong"), /error|close|socket/i);

    const socket = await openSocket(status.port);
    socket.send(
      JSON.stringify({
        type: "pair",
        invitationId: payload.invitationId,
        secret: payload.secret,
        direction: "android-to-pc",
        clientNonce: "client-nonce",
      }),
    );
    const challenge = await nextMessage(socket);
    assert.equal(challenge.type, "pairing-challenge");
    socket.send(JSON.stringify({ type: "pair-confirm", pairingCode: "000000" }));
    await new Promise<void>((resolve) => socket.once("close", () => resolve()));
    assert.equal(server.getSessionInfo().connectedClients, 0);

    const confirmed = await openSocket(status.port);
    confirmed.send(
      JSON.stringify({
        type: "pair",
        invitationId: payload.invitationId,
        secret: payload.secret,
        direction: "android-to-pc",
        clientNonce: "client-nonce-2",
      }),
    );
    const secondChallenge = await nextMessage(confirmed);
    confirmed.send(
      JSON.stringify({ type: "pair-confirm", pairingCode: secondChallenge.pairingCode }),
    );
    const paired = await nextMessage(confirmed);
    assert.equal(paired.type, "paired");
    confirmed.close();
  } finally {
    await server.stop();
  }
});

test("binds a paired connection to the workspace route captured at start", async () => {
  const server = createOortyLANSyncServer({ localIp: "127.0.0.1" });
  const status = await server.start(0, {
    workspacePath: "/workspace/route-a",
    workspaceIdentity: "remote:route-a",
    windowId: 7,
  });
  const payload = JSON.parse(status.qrPayload) as {
    invitationId: string;
    secret: string;
  };
  let observedRoute: unknown = null;
  const unregister = server.onMessage((message, client) => {
    if (message.type !== "probe") return;
    observedRoute = client.route;
    client.send({ type: "probe-ack" });
  });
  try {
    const socket = await openSocket(status.port);
    socket.send(
      JSON.stringify({
        type: "pair",
        invitationId: payload.invitationId,
        secret: payload.secret,
        direction: "android-to-pc",
        clientNonce: "route-client-nonce",
      }),
    );
    const challenge = await nextMessage(socket);
    assert.equal(challenge.type, "pairing-challenge");
    socket.send(JSON.stringify({ type: "pair-confirm", pairingCode: challenge.pairingCode }));
    assert.equal((await nextMessage(socket)).type, "paired");
    socket.send(JSON.stringify({ type: "probe" }));
    assert.equal((await nextMessage(socket)).type, "probe-ack");
    assert.deepEqual(observedRoute, {
      workspacePath: "/workspace/route-a",
      workspaceIdentity: "remote:route-a",
      windowId: 7,
    });
    socket.close();
  } finally {
    unregister();
    await server.stop();
  }
});
