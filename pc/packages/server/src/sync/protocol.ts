import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  randomUUID,
} from "node:crypto";

export const OORTY_SYNC_PATH = "/oorty-sync/v1" as const;
export const OORTY_SYNC_PROTOCOL = "oorty-sync" as const;
export const OORTY_SYNC_VERSION = 1 as const;
export const OORTY_SYNC_VERSION_V2 = 2 as const;
export const OORTY_RELAY_PATH = "/oorty-sync/v1/relay" as const;
export const OORTY_MIGRATION_PROTOCOL = "oorty.device-migration" as const;
export const OORTY_MIGRATION_VERSION = 1 as const;
export const OORTY_MIGRATION_CHUNK_TYPE = "encrypted-section-chunk" as const;
export const OORTY_AIF_DEVICE_KEY_SECTION_ID = "secrets.aifDeviceKey" as const;
export const OORTY_AIF_DEVICE_KEY_TYPE = "encrypted-aif-device-key" as const;
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const MAX_CHUNK_BYTES = 1024 * 1024;
const SHA256_HEX = /^[0-9a-f]{64}$/u;

export interface OortyRelayPairingInfo {
  url: string;
  roomId: string;
  token: string;
}

export interface OortyPairingPayload {
  protocol: typeof OORTY_SYNC_PROTOCOL;
  version: typeof OORTY_SYNC_VERSION | typeof OORTY_SYNC_VERSION_V2;
  path: typeof OORTY_SYNC_PATH;
  invitationId: string;
  serviceId: string;
  host: string;
  hosts?: string[];
  port: number;
  secret: string;
  fingerprint?: string;
  relay?: OortyRelayPairingInfo;
  expiresAt: number;
}

export interface OortyMigrationChunk {
  protocol: typeof OORTY_MIGRATION_PROTOCOL;
  protocolVersion: typeof OORTY_MIGRATION_VERSION;
  type: typeof OORTY_MIGRATION_CHUNK_TYPE;
  transferId: string;
  direction: "pc-to-android" | "android-to-pc";
  sectionId: string;
  chunkIndex: number;
  chunkCount: number;
  nonce: string;
  ciphertext: string;
}

export interface OortyEncryptedAifDeviceKey {
  protocol: typeof OORTY_MIGRATION_PROTOCOL;
  protocolVersion: typeof OORTY_MIGRATION_VERSION;
  type: typeof OORTY_AIF_DEVICE_KEY_TYPE;
  transferId: string;
  direction: "pc-to-android" | "android-to-pc";
  sectionId: typeof OORTY_AIF_DEVICE_KEY_SECTION_ID;
  nonce: string;
  ciphertext: string;
}

function decodeSecret(secret: string): Buffer {
  const decoded = Buffer.from(secret, "base64url");
  if (decoded.length !== KEY_BYTES) {
    throw new Error("pairing secret must contain 32 bytes");
  }
  return decoded;
}

function encodeDirection(direction: OortyMigrationChunk["direction"]): string {
  return direction === "pc-to-android" ? "pc-to-android" : "android-to-pc";
}

function associatedData(
  input: Omit<OortyMigrationChunk, "nonce" | "ciphertext">,
  manifestSha256: string,
): Buffer {
  if (!SHA256_HEX.test(manifestSha256)) {
    throw new Error("manifest hash must be lowercase SHA-256 hex");
  }
  return Buffer.from(
    [
      input.protocol,
      String(input.protocolVersion),
      input.type,
      input.transferId,
      encodeDirection(input.direction),
      input.sectionId,
      String(input.chunkIndex),
      String(input.chunkCount),
      manifestSha256,
    ].join("\0") + "\0",
    "utf8",
  );
}

export function createOortyPairingPayload(input: {
  host: string;
  hosts?: string[];
  port: number;
  now?: number;
  ttlMs?: number;
  invitationId?: string;
  serviceId?: string;
  secret?: string;
  relay?: OortyRelayPairingInfo;
}): { payload: OortyPairingPayload } {
  const now = input.now ?? Date.now();
  const ttlMs = input.ttlMs ?? 120_000;
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65_535) {
    throw new Error("pairing port must be a valid TCP port");
  }
  if (!Number.isInteger(ttlMs) || ttlMs <= 0 || ttlMs > 10 * 60_000) {
    throw new Error("pairing TTL is outside the allowed range");
  }
  const secret = input.secret ?? randomBytes(KEY_BYTES).toString("base64url");
  const fingerprint = createHash("sha256")
    .update(Buffer.from(secret, "base64url"))
    .digest("hex")
    .slice(0, 16);
  const payload: OortyPairingPayload = {
    protocol: OORTY_SYNC_PROTOCOL,
    version: OORTY_SYNC_VERSION_V2,
    path: OORTY_SYNC_PATH,
    invitationId: input.invitationId ?? randomUUID(),
    serviceId: input.serviceId ?? randomUUID(),
    host: input.host,
    hosts: input.hosts && input.hosts.length > 0 ? input.hosts : [input.host],
    port: input.port,
    secret,
    fingerprint,
    ...(input.relay ? { relay: normalizeRelayInfo(input.relay) } : {}),
    expiresAt: now + ttlMs,
  };
  if (Buffer.from(payload.secret, "base64url").length !== KEY_BYTES) {
    throw new Error("pairing secret must contain 32 bytes");
  }
  return { payload };
}

export function normalizeRelayInfo(relay: OortyRelayPairingInfo): OortyRelayPairingInfo {
  const url = new URL(relay.url);
  if (url.protocol !== "wss:" && url.protocol !== "ws:") {
    throw new Error("relay URL must use ws:// or wss://");
  }
  url.search = "";
  url.hash = "";
  if (url.pathname === "/" || url.pathname === "") url.pathname = OORTY_RELAY_PATH;
  const roomId = relay.roomId.trim();
  const token = relay.token.trim();
  if (!/^[A-Za-z0-9_-]{16,128}$/u.test(roomId)) throw new Error("relay room is invalid");
  if (!/^[A-Za-z0-9_-]{32,256}$/u.test(token)) throw new Error("relay token is invalid");
  return { url: url.toString(), roomId, token };
}

export function buildOortyRelayUrl(relay: OortyRelayPairingInfo, role: "host" | "client"): string {
  const info = normalizeRelayInfo(relay);
  const url = new URL(info.url);
  url.searchParams.set("role", role);
  url.searchParams.set("room", info.roomId);
  url.searchParams.set("token", info.token);
  return url.toString();
}

export function createOortyDirectionalKey(
  secret: string,
  direction: OortyMigrationChunk["direction"],
  transferId: string,
): Buffer {
  if (!transferId.trim()) throw new Error("transfer ID is required for key derivation");
  return Buffer.from(
    hkdfSync(
      "sha256",
      decodeSecret(secret),
      Buffer.from("oorty-device-migration-v1", "utf8"),
      Buffer.from(`${direction}:${transferId}`, "utf8"),
      KEY_BYTES,
    ),
  );
}

export function createOortyPairingCode(input: {
  secret: string;
  sourceNonce: string;
  targetNonce: string;
}): string {
  const digest = createHash("sha256")
    .update(input.sourceNonce)
    .update("\0")
    .update(input.targetNonce)
    .update("\0")
    .update(decodeSecret(input.secret))
    .digest();
  return (digest.readUInt32BE(0) % 1_000_000).toString().padStart(6, "0");
}

export function encryptOortyMigrationChunk(input: {
  key: Uint8Array;
  transferId: string;
  direction: OortyMigrationChunk["direction"];
  sectionId: string;
  chunkIndex: number;
  chunkCount: number;
  manifestSha256: string;
  plaintext: Uint8Array;
}): OortyMigrationChunk {
  if (input.plaintext.byteLength > MAX_CHUNK_BYTES) {
    throw new Error("migration chunk exceeds the maximum size");
  }
  if (!Number.isInteger(input.chunkIndex) || input.chunkIndex < 0) {
    throw new Error("migration chunk index must be non-negative");
  }
  if (
    !Number.isInteger(input.chunkCount) ||
    input.chunkCount <= 0 ||
    input.chunkIndex >= input.chunkCount
  ) {
    throw new Error("migration chunk ordering is invalid");
  }
  const metadata: Omit<OortyMigrationChunk, "nonce" | "ciphertext"> = {
    protocol: OORTY_MIGRATION_PROTOCOL,
    protocolVersion: OORTY_MIGRATION_VERSION,
    type: OORTY_MIGRATION_CHUNK_TYPE,
    transferId: input.transferId,
    direction: input.direction,
    sectionId: input.sectionId,
    chunkIndex: input.chunkIndex,
    chunkCount: input.chunkCount,
  };
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(input.key), nonce);
  cipher.setAAD(associatedData(metadata, input.manifestSha256));
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(input.plaintext)), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ...metadata,
    nonce: nonce.toString("base64url"),
    ciphertext: Buffer.concat([ciphertext, tag]).toString("base64url"),
  };
}

export function decryptOortyMigrationChunk(input: {
  key: Uint8Array;
  chunk: OortyMigrationChunk;
  manifestSha256: string;
}): Buffer {
  const { nonce, ciphertext, ...metadata } = input.chunk;
  const nonceBytes = Buffer.from(nonce, "base64url");
  const ciphertextBytes = Buffer.from(ciphertext, "base64url");
  if (nonceBytes.length !== NONCE_BYTES || ciphertextBytes.length < 16) {
    throw new Error("migration chunk encoding is invalid");
  }
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(input.key), nonceBytes);
  decipher.setAAD(associatedData(metadata, input.manifestSha256));
  decipher.setAuthTag(ciphertextBytes.subarray(ciphertextBytes.length - 16));
  try {
    return Buffer.concat([
      decipher.update(ciphertextBytes.subarray(0, ciphertextBytes.length - 16)),
      decipher.final(),
    ]);
  } catch {
    throw new Error("migration chunk authentication failed");
  }
}

function aifDeviceKeyAssociatedData(
  input: Omit<OortyEncryptedAifDeviceKey, "nonce" | "ciphertext">,
  manifestSha256: string,
): Buffer {
  if (!SHA256_HEX.test(manifestSha256)) {
    throw new Error("manifest hash must be lowercase SHA-256 hex");
  }
  return Buffer.from(
    [
      input.protocol,
      String(input.protocolVersion),
      input.type,
      input.transferId,
      encodeDirection(input.direction),
      input.sectionId,
      manifestSha256,
    ].join("\0") + "\0",
    "utf8",
  );
}

export function encryptOortyAifDeviceKey(input: {
  key: Uint8Array;
  transferId: string;
  direction: OortyMigrationChunk["direction"];
  manifestSha256: string;
  aifDeviceKey: Uint8Array;
}): OortyEncryptedAifDeviceKey {
  if (input.aifDeviceKey.byteLength !== KEY_BYTES) {
    throw new Error("aif_device.key must be exactly 32 bytes");
  }
  const metadata: Omit<OortyEncryptedAifDeviceKey, "nonce" | "ciphertext"> = {
    protocol: OORTY_MIGRATION_PROTOCOL,
    protocolVersion: OORTY_MIGRATION_VERSION,
    type: OORTY_AIF_DEVICE_KEY_TYPE,
    transferId: input.transferId,
    direction: input.direction,
    sectionId: OORTY_AIF_DEVICE_KEY_SECTION_ID,
  };
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(input.key), nonce);
  cipher.setAAD(aifDeviceKeyAssociatedData(metadata, input.manifestSha256));
  const ciphertext = Buffer.concat([
    cipher.update(Buffer.from(input.aifDeviceKey)),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    ...metadata,
    nonce: nonce.toString("base64url"),
    ciphertext: Buffer.concat([ciphertext, tag]).toString("base64url"),
  };
}

export function decryptOortyAifDeviceKey(input: {
  key: Uint8Array;
  envelope: OortyEncryptedAifDeviceKey;
  manifestSha256: string;
}): Buffer {
  const { nonce, ciphertext, ...metadata } = input.envelope;
  const nonceBytes = Buffer.from(nonce, "base64url");
  const ciphertextBytes = Buffer.from(ciphertext, "base64url");
  if (nonceBytes.length !== NONCE_BYTES || ciphertextBytes.length < 16) {
    throw new Error("aif_device.key envelope encoding is invalid");
  }
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(input.key), nonceBytes);
  decipher.setAAD(aifDeviceKeyAssociatedData(metadata, input.manifestSha256));
  decipher.setAuthTag(ciphertextBytes.subarray(ciphertextBytes.length - 16));
  let plaintext: Buffer;
  try {
    plaintext = Buffer.concat([
      decipher.update(ciphertextBytes.subarray(0, ciphertextBytes.length - 16)),
      decipher.final(),
    ]);
  } catch {
    throw new Error("aif_device.key authentication failed");
  }
  if (plaintext.byteLength !== KEY_BYTES) {
    throw new Error("decrypted aif_device.key must be 32 bytes");
  }
  return plaintext;
}
