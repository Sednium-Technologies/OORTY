import assert from "node:assert/strict";
import test from "node:test";
import {
  OORTY_DEVICE_MIGRATION_LIMITS,
  canonicalizeOortyDeviceMigrationJson,
  hashOortyDeviceMigrationJson,
  oortyDeviceMigrationConflictRecordSchema,
  oortyDeviceMigrationConsentSchema,
  oortyDeviceMigrationManifestSchema,
  oortyDeviceMigrationReceiptRecordSchema,
  oortyPortableChatProjectionSchema,
  oortyPortableProviderProjectionSchema,
  oortyPortableSettingsProjectionSchema,
} from "@zcode/shared";

const transferId = "00000000-0000-4000-8000-000000000001";
const conversationId = "00000000-0000-4000-8000-000000000002";
const userMessageId = "00000000-0000-4000-8000-000000000003";
const assistantMessageId = "00000000-0000-4000-8000-000000000004";
const firstHash = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const secondHash = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function validManifest() {
  return {
    protocol: "oorty.device-migration",
    protocolVersion: 1,
    transferId,
    direction: "pc-to-android",
    source: { deviceId: "pc-test-device", appVersion: "1.0.0" },
    target: { deviceId: "android-test-device", appVersion: "1.0.0" },
    createdAt: "2026-09-24T10:00:00.000Z",
    sections: [
      {
        sectionId: "settings.nonSecret",
        recordCount: 1,
        plaintextBytes: 128,
        sha256: firstHash,
      },
      {
        sectionId: "chats",
        recordCount: 2,
        plaintextBytes: 4096,
        sha256: secondHash,
      },
    ],
    exclusions: {
      rawPersistence: true,
      workspacePaths: true,
      oauthSessions: true,
      mcpPluginSecrets: true,
      localFilesAndUris: true,
      runtimeState: true,
    },
    conflictPolicy: {
      chats: "stable-id-merge",
      settings: "field-level-merge",
      secrets: "destination-wins",
    },
  };
}

function validChat() {
  return {
    conversationId,
    title: "跨设备会话",
    createdAt: "2026-09-24T10:00:00.000Z",
    updatedAt: "2026-09-24T10:01:00.000Z",
    messages: [
      {
        messageId: userMessageId,
        conversationId,
        sequence: 0,
        role: "user",
        text: "héllo 😀",
        createdAt: "2026-09-24T10:00:00.000Z",
      },
      {
        messageId: assistantMessageId,
        conversationId,
        sequence: 1,
        role: "assistant",
        text: "收到",
        createdAt: "2026-09-24T10:01:00.000Z",
        providerLabel: "Example Provider",
        modelLabel: "example-model",
        reasoning: "先确认需求",
        citations: [{ title: "Docs", url: "https://docs.example.test/guide" }],
        forkedFrom: { conversationId, messageId: userMessageId },
      },
    ],
  };
}

test("manifest accepts the versioned allowlist and rejects unknown or v1-excluded data", async (t) => {
  assert.equal(oortyDeviceMigrationManifestSchema.safeParse(validManifest()).success, true);

  await t.test("rejects unknown protocol versions", () => {
    assert.equal(
      oortyDeviceMigrationManifestSchema.safeParse({
        ...validManifest(),
        protocolVersion: 2,
      }).success,
      false,
    );
  });

  await t.test("rejects unknown envelope fields", () => {
    assert.equal(
      oortyDeviceMigrationManifestSchema.safeParse({
        ...validManifest(),
        transportToken: "must-not-enter-the-manifest",
      }).success,
      false,
    );
  });

  await t.test("rejects duplicate section descriptors", () => {
    const manifest = validManifest();
    manifest.sections = [manifest.sections[0], manifest.sections[0]];
    assert.equal(oortyDeviceMigrationManifestSchema.safeParse(manifest).success, false);
  });

  await t.test("rejects the reserved v1 blobs section", () => {
    const manifest = validManifest();
    manifest.sections[0] = { ...manifest.sections[0], sectionId: "blobs" };
    assert.equal(oortyDeviceMigrationManifestSchema.safeParse(manifest).success, false);
  });
});

test("portable projections enforce strict fields, ordering, and fail-closed size bounds", async (t) => {
  assert.equal(oortyPortableChatProjectionSchema.safeParse(validChat()).success, true);

  await t.test("rejects runtime-only chat fields", () => {
    const chat = validChat();
    Object.assign(chat.messages[0], { toolCalls: [{ name: "Read" }] });
    assert.equal(oortyPortableChatProjectionSchema.safeParse(chat).success, false);
  });

  await t.test("rejects duplicate message IDs", () => {
    const chat = validChat();
    chat.messages[1].messageId = userMessageId;
    assert.equal(oortyPortableChatProjectionSchema.safeParse(chat).success, false);
  });

  await t.test("rejects non-increasing source order", () => {
    const chat = validChat();
    chat.messages[1].sequence = 0;
    assert.equal(oortyPortableChatProjectionSchema.safeParse(chat).success, false);
  });

  await t.test("rejects a self fork reference", () => {
    const chat = validChat();
    chat.messages[1].forkedFrom.messageId = assistantMessageId;
    assert.equal(oortyPortableChatProjectionSchema.safeParse(chat).success, false);
  });

  await t.test("rejects oversized UTF-8 message text", () => {
    const chat = validChat();
    chat.messages[0].text = "界".repeat(OORTY_DEVICE_MIGRATION_LIMITS.maxMessageTextBytes);
    assert.equal(oortyPortableChatProjectionSchema.safeParse(chat).success, false);
  });

  await t.test("rejects oversized descriptor counts and byte declarations", () => {
    const manifest = validManifest();
    manifest.sections[0].recordCount = OORTY_DEVICE_MIGRATION_LIMITS.maxRecordsPerSection + 1;
    assert.equal(oortyDeviceMigrationManifestSchema.safeParse(manifest).success, false);

    manifest.sections[0].recordCount = 1;
    manifest.sections[0].plaintextBytes =
      OORTY_DEVICE_MIGRATION_LIMITS.maxPlaintextBytesPerSection + 1;
    assert.equal(oortyDeviceMigrationManifestSchema.safeParse(manifest).success, false);
  });
});

test("settings are an explicit portable allowlist rather than serialized app settings", async (t) => {
  const settings = {
    theme: "system",
    locale: "zh-CN",
    prompts: [{ id: userMessageId, name: "Review", content: "Review this change." }],
    generationDefaults: { temperature: 0.2, topP: 0.9, maxOutputTokens: 8192 },
    displayPreferences: { density: "comfortable", showTimestamps: true },
    historyPreferences: { retentionDays: "all", maxConversations: 500 },
    featureFlags: { streamingResponses: true, showTokenUsage: false },
  };
  assert.equal(oortyPortableSettingsProjectionSchema.safeParse(settings).success, true);

  await t.test("rejects workspace and runtime paths", () => {
    assert.equal(
      oortyPortableSettingsProjectionSchema.safeParse({
        ...settings,
        workspaceRestorePath: "/private/device/workspace",
      }).success,
      false,
    );
  });
});

test("provider projection rejects raw credentials and unsafe endpoint metadata", async (t) => {
  const provider = {
    providerId: "openai-compatible",
    displayName: "Example Provider",
    endpointUrl: "https://api.example.test/v1",
    enabled: true,
    models: [{ modelId: "example-model", displayName: "Example Model", contextWindow: 128000 }],
    nonSecretOptions: { organization: "org-1", region: "us" },
  };
  assert.equal(oortyPortableProviderProjectionSchema.safeParse(provider).success, true);

  await t.test("rejects a top-level API key", () => {
    assert.equal(
      oortyPortableProviderProjectionSchema.safeParse({ ...provider, apiKey: "secret" }).success,
      false,
    );
  });

  await t.test("rejects credential-like option names", () => {
    assert.equal(
      oortyPortableProviderProjectionSchema.safeParse({
        ...provider,
        nonSecretOptions: { apiKey: "secret" },
      }).success,
      false,
    );
  });

  await t.test("rejects credentials embedded in endpoint URLs", () => {
    assert.equal(
      oortyPortableProviderProjectionSchema.safeParse({
        ...provider,
        endpointUrl: "https://api.example.test/v1?api_key=secret",
      }).success,
      false,
    );
  });
});

test("consent keeps API keys off by default and binds approved keys to explicit metadata", async (t) => {
  const consent = {
    protocol: "oorty.device-migration",
    protocolVersion: 1,
    transferId,
    sourceDeviceId: "pc-test-device",
    targetDeviceId: "android-test-device",
    manifestSha256: firstHash,
    selectedSectionIds: ["settings.nonSecret", "chats"],
    apiKeys: { status: "not-requested", providerIds: [] },
    grantedAt: "2026-09-24T10:02:00.000Z",
    expiresAt: "2026-09-24T10:04:00.000Z",
  };
  assert.equal(oortyDeviceMigrationConsentSchema.safeParse(consent).success, true);

  await t.test("does not allow the secret section in the non-secret selection", () => {
    assert.equal(
      oortyDeviceMigrationConsentSchema.safeParse({
        ...consent,
        selectedSectionIds: ["secrets.apiKeys"],
      }).success,
      false,
    );
  });

  await t.test("requires timestamp and provider scope for an API-key grant", () => {
    assert.equal(
      oortyDeviceMigrationConsentSchema.safeParse({
        ...consent,
        apiKeys: { status: "granted", providerIds: [] },
      }).success,
      false,
    );
  });
});

test("conflict and receipt records retain idempotency identity and resolution state", async (t) => {
  const conflict = {
    conflictId: "00000000-0000-4000-8000-000000000005",
    originDeviceId: "pc-test-device",
    transferId,
    sectionId: "chats",
    recordId: userMessageId,
    existingContentHash: firstHash,
    incomingContentHash: secondHash,
    detectedAt: "2026-09-24T10:03:00.000Z",
    resolution: { status: "pending" },
  };
  assert.equal(oortyDeviceMigrationConflictRecordSchema.safeParse(conflict).success, true);
  assert.equal(
    oortyDeviceMigrationConflictRecordSchema.safeParse({
      ...conflict,
      incomingContentHash: firstHash,
    }).success,
    false,
  );

  await t.test("requires a conflict identity only for conflict-copy receipts", () => {
    const receipt = {
      originDeviceId: "pc-test-device",
      transferId,
      sectionId: "chats",
      recordId: userMessageId,
      contentHash: secondHash,
      outcome: "imported",
      committedAt: "2026-09-24T10:03:01.000Z",
    };
    assert.equal(oortyDeviceMigrationReceiptRecordSchema.safeParse(receipt).success, true);
    assert.equal(
      oortyDeviceMigrationReceiptRecordSchema.safeParse({
        ...receipt,
        conflictId: conflict.conflictId,
      }).success,
      false,
    );
    assert.equal(
      oortyDeviceMigrationReceiptRecordSchema.safeParse({
        ...receipt,
        outcome: "conflict-copy",
        conflictId: conflict.conflictId,
      }).success,
      true,
    );
  });
});

test("canonical JSON and SHA-256 are deterministic, bounded to JSON values, and independently fixed", async () => {
  const value = {
    z: "值",
    nested: { b: 2, a: 1 },
    arr: [true, null, "é"],
    a: 1,
  };
  const canonical = '{"a":1,"arr":[true,null,"é"],"nested":{"a":1,"b":2},"z":"值"}';

  assert.equal(canonicalizeOortyDeviceMigrationJson(value), canonical);
  assert.equal(
    canonicalizeOortyDeviceMigrationJson({
      a: 1,
      arr: [true, null, "é"],
      nested: { a: 1, b: 2 },
      z: "值",
    }),
    canonical,
  );
  assert.equal(
    await hashOortyDeviceMigrationJson(value),
    "21c2000e44be920c9eb6dbe2b4ffb674fe9d60bd4a5552fb06e424745474eec5",
  );

  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  assert.throws(() => canonicalizeOortyDeviceMigrationJson(cyclic), TypeError);
  assert.throws(() => canonicalizeOortyDeviceMigrationJson({ value: undefined }), TypeError);
  assert.throws(() => canonicalizeOortyDeviceMigrationJson({ value: Number.NaN }), TypeError);
});
