import assert from "node:assert/strict";
import test from "node:test";
import {
  OORTY_SYNC_PATH,
  createOortyDirectionalKey,
  createOortyPairingCode,
  createOortyPairingPayload,
  decryptOortyMigrationChunk,
  encryptOortyMigrationChunk,
} from "./oortyMigrationTransport.js";

test("creates a short-lived exact-path pairing payload without a URL token", () => {
  const created = createOortyPairingPayload({
    host: "192.168.1.20",
    port: 3842,
    now: 1_700_000_000_000,
    ttlMs: 120_000,
  });

  assert.equal(created.payload.protocol, "oorty-sync");
  assert.equal(created.payload.version, 1);
  assert.equal(created.payload.path, OORTY_SYNC_PATH);
  assert.equal(created.payload.expiresAt, 1_700_000_120_000);
  assert.equal(Object.hasOwn(created.payload, "token"), false);
  assert.equal(Object.hasOwn(created.payload, "pairingToken"), false);
  assert.equal(JSON.stringify(created.payload).includes("ws://"), false);
});

test("directional keys and authenticated chunks are isolated and tamper-evident", () => {
  const secret = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
  const forwardKey = createOortyDirectionalKey(secret, "pc-to-android", "transfer-1");
  const reverseKey = createOortyDirectionalKey(secret, "android-to-pc", "transfer-1");
  assert.notDeepEqual(forwardKey, reverseKey);

  const manifestSha256 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const chunk = encryptOortyMigrationChunk({
    key: forwardKey,
    transferId: "transfer-1",
    direction: "pc-to-android",
    sectionId: "chats",
    chunkIndex: 0,
    chunkCount: 1,
    manifestSha256,
    plaintext: Buffer.from("hello", "utf8"),
  });
  assert.deepEqual(
    decryptOortyMigrationChunk({ key: forwardKey, chunk, manifestSha256 }),
    Buffer.from("hello", "utf8"),
  );
  assert.throws(
    () => decryptOortyMigrationChunk({ key: reverseKey, chunk, manifestSha256 }),
    /authentication|decrypt|cipher/i,
  );

  const tampered = { ...chunk, chunkIndex: 1 };
  assert.throws(
    () => decryptOortyMigrationChunk({ key: forwardKey, chunk: tampered, manifestSha256 }),
    /authentication|decrypt|cipher/i,
  );
});

test("emits the shared Android-compatible migration frame", () => {
  const secret = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
  const manifestSha256 = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const chunk = encryptOortyMigrationChunk({
    key: createOortyDirectionalKey(secret, "pc-to-android", "transfer-1"),
    transferId: "transfer-1",
    direction: "pc-to-android",
    sectionId: "chats",
    chunkIndex: 0,
    chunkCount: 1,
    manifestSha256,
    plaintext: Buffer.from("hello", "utf8"),
  });

  assert.equal(chunk.protocol, "oorty.device-migration");
  assert.equal(chunk.protocolVersion, 1);
  assert.equal(chunk.type, "encrypted-section-chunk");
  assert.equal(Object.hasOwn(chunk, "version"), false);
  assert.equal(Object.hasOwn(chunk, "manifestSha256"), false);
});

test("pairing code is stable for the same nonces and does not expose the secret", () => {
  const code = createOortyPairingCode({
    secret: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
    sourceNonce: "source-nonce",
    targetNonce: "target-nonce",
  });
  assert.match(code, /^\d{6}$/);
  assert.equal(
    code,
    createOortyPairingCode({
      secret: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
      sourceNonce: "source-nonce",
      targetNonce: "target-nonce",
    }),
  );
  assert.equal(code.includes("source-nonce"), false);
});
