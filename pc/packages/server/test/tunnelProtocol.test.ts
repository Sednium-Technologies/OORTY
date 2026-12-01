import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { WebSocket } from "ws";
import { hashOortyDeviceMigrationJson } from "@oorty/shared";
import { OORTY_RELAY_PATH, startOortyRelay, type OortyRelayServer } from "../../sync-relay/src/server.js";
import { createOortyMigrationLanController } from "../src/sync/migrationController.js";
import {
  createOortyDirectionalKey,
  decryptOortyAifDeviceKey,
} from "../src/sync/protocol.js";
import {
  DEFAULT_WINDOW_BYTES,
  DEFAULT_WINDOW_FRAMES,
  MAX_TUNNEL_CHUNK_BYTES,
  TunnelFlowControlTracker,
  TunnelFrameReassembler,
  chunkTunnelPayload,
  parseTunnelFrame,
  sendTunnelPayloadWithFlowControl,
  serializeTunnelFrame,
} from "../src/sync/tunnelProtocol.js";

const RELAY_TOKEN = "tunnel-test-token-0123456789abcdef0123456789abcdef";
const silentLogger = { info: () => undefined, warn: () => undefined, error: () => undefined };

function relayEndpoint(relay: OortyRelayServer, role: "host" | "client", room: string): string {
  return `ws://127.0.0.1:${relay.port}${OORTY_RELAY_PATH}?role=${role}&room=${room}&token=${RELAY_TOKEN}`;
}

function waitOpen(socket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
}

test("chunks > 1 MB payload <= 256 KB and reassembles bit-exact through live startOortyRelay() respecting 512 KB windowing", async () => {
  const relay = await startOortyRelay({ host: "127.0.0.1", port: 0, logger: silentLogger });
  const room = "tunnel-room-0123456789";
  const host = new WebSocket(relayEndpoint(relay, "host", room));
  const client = new WebSocket(relayEndpoint(relay, "client", room));

  try {
    await Promise.all([waitOpen(host), waitOpen(client)]);

    const payloadSize = 1_280 * 1024 + 137; // > 1.25 MB
    const originalPayload = randomBytes(payloadSize);
    const tracker = new TunnelFlowControlTracker({
      maxWindowFrames: DEFAULT_WINDOW_FRAMES,
      maxWindowBytes: DEFAULT_WINDOW_BYTES,
    });
    const reassembler = new TunnelFrameReassembler();

    let maxObservedInFlightBytes = 0;
    let maxObservedChunkBytes = 0;
    let ackCount = 0;
    let resolveAllAcks: (() => void) | null = null;
    let expectedAcks: number | null = null;
    const allAcksPromise = new Promise<void>((resolve) => {
      resolveAllAcks = resolve;
    });

    host.on("message", (raw) => {
      const frame = parseTunnelFrame(raw.toString("utf8"));
      if (frame.type === "tunnel-ack") {
        ackCount += 1;
        tracker.recordAck(frame);
        if (expectedAcks !== null && ackCount >= expectedAcks) {
          resolveAllAcks?.();
        }
      }
    });

    const assembledPromise = new Promise<Buffer>((resolve, reject) => {
      client.on("message", (raw) => {
        try {
          const frame = parseTunnelFrame(raw.toString("utf8"));
          if (frame.type !== "tunnel-chunk") return;
          assert.ok(frame.byteLength <= MAX_TUNNEL_CHUNK_BYTES);
          maxObservedChunkBytes = Math.max(maxObservedChunkBytes, frame.byteLength);
          const step = reassembler.push(frame);
          client.send(serializeTunnelFrame(step.ack));
          if (step.complete) {
            resolve(step.payload);
          }
        } catch (err) {
          reject(err);
        }
      });
      client.on("error", reject);
    });

    const receipt = await sendTunnelPayloadWithFlowControl({
      payload: originalPayload,
      chunkBytes: 128 * 1024, // <= 256 KB, allows multiple in-flight frames within 384 KB window
      tracker,
      sendFrame: (_frame, serialized) => {
        const stats = tracker.getStats();
        assert.ok(stats.inFlightBytes <= DEFAULT_WINDOW_BYTES);
        assert.ok(stats.inFlightFrames <= DEFAULT_WINDOW_FRAMES);
        maxObservedInFlightBytes = Math.max(maxObservedInFlightBytes, stats.inFlightBytes);
        host.send(serialized);
      },
    });

    const assembled = await assembledPromise;
    expectedAcks = receipt.chunkCount;
    if (ackCount < expectedAcks) {
      await allAcksPromise;
    }
    assert.equal(receipt.totalBytes, originalPayload.byteLength);
    assert.ok(receipt.chunkCount > 4);
    assert.ok(maxObservedChunkBytes <= MAX_TUNNEL_CHUNK_BYTES);
    assert.ok(maxObservedInFlightBytes <= DEFAULT_WINDOW_BYTES);
    assert.equal(ackCount, receipt.chunkCount);
    assert.equal(Buffer.compare(assembled, originalPayload), 0);
    assert.equal(reassembler.activeStreamCount, 0);
  } finally {
    host.close();
    client.close();
    await relay.close();
  }
});

test("TunnelFrameReassembler handles out-of-order chunks and rejects corrupted payload", () => {
  const payload = randomBytes(600 * 1024);
  const chunks = chunkTunnelPayload(payload, { chunkBytes: MAX_TUNNEL_CHUNK_BYTES });
  assert.equal(chunks.length, 3);
  assert.ok(chunks.every((c) => c.byteLength <= MAX_TUNNEL_CHUNK_BYTES));

  const reassembler = new TunnelFrameReassembler();
  const step2 = reassembler.push(chunks[2]!);
  assert.equal(step2.complete, false);
  const step0 = reassembler.push(chunks[0]!);
  assert.equal(step0.complete, false);
  const step1 = reassembler.push(chunks[1]!);
  assert.equal(step1.complete, true);
  if (step1.complete) {
    assert.equal(Buffer.compare(step1.payload, payload), 0);
  }

  const badChunks = chunkTunnelPayload(randomBytes(300 * 1024), { chunkBytes: 200 * 1024 });
  const corruptedSlice = Buffer.from(badChunks[0]!.payload, "base64url");
  corruptedSlice[0] = (corruptedSlice[0]! ^ 0xff) & 0xff;
  badChunks[0]!.payload = corruptedSlice.toString("base64url");
  const badReassembler = new TunnelFrameReassembler();
  badReassembler.push(badChunks[0]!);
  assert.throws(() => badReassembler.push(badChunks[1]!), /sha256 mismatch/);

  const typedChunks = chunkTunnelPayload(Buffer.from('{"ok":true}'), {
    streamId: "http-1",
    kind: "http-response",
    meta: { statusCode: 200, headers: { "content-type": "application/json" } },
  });
  const parsedTyped = parseTunnelFrame(serializeTunnelFrame(typedChunks[0]!));
  assert.equal(parsedTyped.type, "tunnel-chunk");
  if (parsedTyped.type === "tunnel-chunk") {
    assert.equal(parsedTyped.kind, "http-response");
    assert.deepEqual(parsedTyped.meta?.statusCode, 200);
    const step = new TunnelFrameReassembler().push(parsedTyped);
    assert.equal(step.complete, true);
    if (step.complete) {
      assert.equal(step.kind, "http-response");
      assert.equal(step.meta?.statusCode, 200);
    }
  }
});

test("migrationController gates aif_device.key export behind includeAifDeviceKey consent flag", async () => {
  const pairingSecret = randomBytes(32).toString("base64url");
  const fakeAifKey = Buffer.alloc(32, 0x5a);
  let aifKeyReads = 0;

  const stubManifest = {
    protocol: "oorty.device-migration" as const,
    protocolVersion: 1 as const,
    transferId: randomUUID(),
    direction: "pc-to-android" as const,
    source: { deviceId: "pc-test", appVersion: "3.16.0" },
    target: { deviceId: "android-test", appVersion: "3.16.0" },
    createdAt: new Date().toISOString(),
    sections: [
      {
        sectionId: "settings.nonSecret" as const,
        recordCount: 1,
        plaintextBytes: 2,
        sha256: await hashOortyDeviceMigrationJson({}),
      },
      {
        sectionId: "providers.nonSecret" as const,
        recordCount: 0,
        plaintextBytes: 2,
        sha256: await hashOortyDeviceMigrationJson([]),
      },
      {
        sectionId: "chats" as const,
        recordCount: 0,
        plaintextBytes: 2,
        sha256: await hashOortyDeviceMigrationJson([]),
      },
    ],
    exclusions: {
      rawPersistence: true as const,
      workspacePaths: true as const,
      oauthSessions: true as const,
      mcpPluginSecrets: true as const,
      localFilesAndUris: true as const,
      runtimeState: true as const,
    },
    conflictPolicy: {
      chats: "stable-id-merge" as const,
      settings: "field-level-merge" as const,
      secrets: "destination-wins" as const,
    },
  };
  const manifestHash = await hashOortyDeviceMigrationJson(stubManifest);

  const controller = createOortyMigrationLanController({
    sourceDeviceId: "pc-test",
    getMigrationService: () =>
      ({
        async exportSections(opts) {
          const m = { ...stubManifest, transferId: opts.transferId };
          return {
            manifest: m,
            manifestHash: await hashOortyDeviceMigrationJson(m),
            sections: {
              settings: {} as never,
              providers: [],
              chats: [],
            },
          };
        },
        async importSections() {
          return { alreadyApplied: false, appliedSectionIds: [], conflicts: [] };
        },
      }) satisfies NonNullable<
        ReturnType<Parameters<typeof createOortyMigrationLanController>[0]["getMigrationService"]>
      >,
    getTaskService: () => undefined,
    getConnectionSecurity: () => ({ secret: pairingSecret, direction: "pc-to-android" }),
    getAifDeviceKey: () => {
      aifKeyReads += 1;
      return fakeAifKey;
    },
  });

  const sentWithoutConsent: Array<Record<string, unknown>> = [];
  const clientWithoutConsent = {
    connectionId: "conn-1",
    route: { workspacePath: "/tmp/ws" },
    send: (msg: unknown) => sentWithoutConsent.push(msg as Record<string, unknown>),
    close: () => undefined,
  };

  const t1 = stubManifest.transferId;
  await controller.handler(
    {
      type: "migration-manifest-request",
      transferId: t1,
      deviceId: "android-test",
      appVersion: "3.16.0",
    },
    clientWithoutConsent,
  );
  const m1 = sentWithoutConsent.find((m) => m.type === "migration-manifest")!;
  await controller.handler(
    {
      type: "migration-consent",
      transferId: t1,
      consent: {
        protocol: "oorty.device-migration",
        protocolVersion: 1,
        transferId: t1,
        sourceDeviceId: "pc-test",
        targetDeviceId: "android-test",
        manifestSha256: m1.manifestHash,
        selectedSectionIds: ["settings.nonSecret"],
        apiKeys: { status: "not-requested", providerIds: [] },
        grantedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    },
    clientWithoutConsent,
  );

  assert.equal(aifKeyReads, 0);
  assert.equal(
    sentWithoutConsent.some((m) => m.type === "migration-aif-device-key"),
    false,
  );

  // Now with explicit includeAifDeviceKey: true
  const sentWithConsent: Array<Record<string, unknown>> = [];
  const clientWithConsent = {
    connectionId: "conn-2",
    route: { workspacePath: "/tmp/ws" },
    send: (msg: unknown) => sentWithConsent.push(msg as Record<string, unknown>),
    close: () => undefined,
  };
  const t2 = randomUUID();
  await controller.handler(
    {
      type: "migration-manifest-request",
      transferId: t2,
      deviceId: "android-test",
      appVersion: "3.16.0",
    },
    clientWithConsent,
  );
  const m2 = sentWithConsent.find((m) => m.type === "migration-manifest")!;
  await controller.handler(
    {
      type: "migration-consent",
      transferId: t2,
      includeAifDeviceKey: true,
      consent: {
        protocol: "oorty.device-migration",
        protocolVersion: 1,
        transferId: t2,
        sourceDeviceId: "pc-test",
        targetDeviceId: "android-test",
        manifestSha256: m2.manifestHash,
        selectedSectionIds: ["settings.nonSecret"],
        apiKeys: { status: "not-requested", providerIds: [] },
        grantedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    },
    clientWithConsent,
  );

  assert.equal(aifKeyReads, 1);
  const keyMsg = sentWithConsent.find((m) => m.type === "migration-aif-device-key");
  assert.ok(keyMsg);
  const directionalKey = createOortyDirectionalKey(pairingSecret, "pc-to-android", t2);
  const decrypted = decryptOortyAifDeviceKey({
    key: directionalKey,
    envelope: keyMsg.envelope as Parameters<typeof decryptOortyAifDeviceKey>[0]["envelope"],
    manifestSha256: m2.manifestHash as string,
  });
  assert.equal(Buffer.compare(decrypted, fakeAifKey), 0);
  assert.ok(manifestHash.length === 64);

  controller.dispose();
});
