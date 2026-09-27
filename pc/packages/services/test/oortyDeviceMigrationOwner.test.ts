import assert from "node:assert/strict";
import test from "node:test";
import {
  createDeviceMigrationService,
  type DeviceMigrationService,
} from "../src/device-migration/deviceMigrationService.js";

const sourceDeviceId = "pc-source";
const targetDeviceId = "android-target";
const transferId = "00000000-0000-4000-8000-000000000010";

function createFixture() {
  const created: unknown[] = [];
  const settingsUpdates: unknown[] = [];
  const savedCredentials: Array<[string, string]> = [];
  const service: DeviceMigrationService = createDeviceMigrationService({
    sourceDeviceId,
    sessionService: {
      listSessions: async () => [
        {
          sessionId: "session-1",
          title: "Portable chat",
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      readSession: async () => ({
        session: {
          sessionId: "session-1",
          title: "Portable chat",
          createdAt: 1,
          updatedAt: 2,
        },
        messages: [
          {
            info: { messageId: "m1", role: "user", createdAt: 1 },
            parts: [{ type: "text", text: "Hello" }],
          },
          {
            info: { messageId: "m2", role: "assistant", createdAt: 2 },
            parts: [
              { type: "text", text: "Hi" },
              { type: "reasoning", text: "private reasoning" },
              {
                type: "tool",
                tool: "Read",
                state: { status: "pending", input: {}, raw: "secret tool input" },
              },
            ],
          },
        ],
      }),
      createSession: async (params) => {
        created.push(params);
        return {} as never;
      },
    },
    settingService: {
      get: async () => ({
        theme: "dark",
        locale: "en-US",
        quickSystemInstruction: "Be concise",
        generation: { temperature: 0.2, topP: 0.9, maxTokens: 4096 },
        dataBaseDir: "/private/.zcode",
        providerCredentials: { openai: "do-not-export" },
      }),
      update: async (patch) => {
        settingsUpdates.push(patch);
      },
    },
    providerSettingsService: {
      getView: async () => ({
        providers: [
          {
            providerId: "openai",
            providerName: "OpenAI",
            enabled: true,
            effectiveConfig: {
              api: { type: "openai-chat-completions", baseUrl: "https://api.openai.com/v1" },
              access: { type: "api-key", apiKey: null },
            },
            models: [
              {
                modelId: "gpt-example",
                enabled: true,
                effectiveConfig: { properties: { contextWindow: 128000 } },
              },
            ],
          },
        ],
      }),
    },
    credentialService: {
      load: async (key) => (key === "provider-api-key:openai" ? "openai-secret" : null),
      save: async (key, value) => {
        savedCredentials.push([key, value]);
      },
    },
  });
  return { service, created, settingsUpdates, savedCredentials };
}

test("exports portable chats/settings/providers and excludes secrets by default", async () => {
  const fixture = createFixture();
  const result = await fixture.service.exportSections({
    transferId,
    direction: "pc-to-android",
    source: { deviceId: sourceDeviceId, appVersion: "3.14" },
    target: { deviceId: targetDeviceId, appVersion: "3.14" },
    includeApiKeys: false,
  });

  assert.equal(
    result.manifest.sections.some((section) => section.sectionId === "secrets.apiKeys"),
    false,
  );
  assert.equal(JSON.stringify(result.sections).includes("openai-secret"), false);
  assert.equal(JSON.stringify(result.sections).includes("secret tool input"), false);
  assert.equal(result.sections.chats[0]?.messages[1]?.reasoning, "private reasoning");
  assert.equal(result.sections.providers[0]?.providerId, "openai");
});

test("API keys are exported only after explicit provider-scoped consent", async () => {
  const fixture = createFixture();
  const result = await fixture.service.exportSections({
    transferId,
    direction: "pc-to-android",
    source: { deviceId: sourceDeviceId, appVersion: "3.14" },
    target: { deviceId: targetDeviceId, appVersion: "3.14" },
    includeApiKeys: true,
    apiKeyProviderIds: ["openai"],
  });

  assert.deepEqual(result.sections.secretsApiKeys, { apiKeys: { openai: "openai-secret" } });
  assert.equal(
    result.manifest.sections.some((section) => section.sectionId === "secrets.apiKeys"),
    true,
  );
});

test("imports through existing session/settings/credential owners and is retry-idempotent", async () => {
  const fixture = createFixture();
  const exported = await fixture.service.exportSections({
    transferId,
    direction: "pc-to-android",
    source: { deviceId: sourceDeviceId, appVersion: "3.14" },
    target: { deviceId: targetDeviceId, appVersion: "3.14" },
    includeApiKeys: true,
    apiKeyProviderIds: ["openai"],
  });
  const consent = {
    protocol: "oorty.device-migration" as const,
    protocolVersion: 1 as const,
    transferId,
    sourceDeviceId,
    targetDeviceId,
    manifestSha256: exported.manifestHash,
    selectedSectionIds: ["chats", "settings.nonSecret", "providers.nonSecret"] as const,
    apiKeys: {
      status: "granted" as const,
      providerIds: ["openai"],
      grantedAt: new Date().toISOString(),
    },
    grantedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };

  const first = await fixture.service.importSections({
    manifest: exported.manifest,
    consent,
    sections: exported.sections,
  });
  const second = await fixture.service.importSections({
    manifest: exported.manifest,
    consent,
    sections: exported.sections,
  });

  assert.equal(first.alreadyApplied, false);
  assert.equal(second.alreadyApplied, true);
  assert.equal(fixture.created.length, 1);
  assert.equal(fixture.settingsUpdates.length, 1);
  assert.deepEqual(fixture.savedCredentials, [["provider-api-key:openai", "openai-secret"]]);
});

test("rejects tampered section bytes before writing through destination owners", async () => {
  const fixture = createFixture();
  const exported = await fixture.service.exportSections({
    transferId: "00000000-0000-4000-8000-000000000011",
    direction: "pc-to-android",
    source: { deviceId: sourceDeviceId, appVersion: "3.14" },
    target: { deviceId: targetDeviceId, appVersion: "3.14" },
  });
  const tampered = {
    ...exported.sections,
    chats: [{ ...exported.sections.chats[0]!, title: "Tampered" }],
  };

  await assert.rejects(
    fixture.service.importSections({
      manifest: exported.manifest,
      consent: {
        protocol: "oorty.device-migration",
        protocolVersion: 1,
        transferId: exported.manifest.transferId,
        sourceDeviceId,
        targetDeviceId,
        manifestSha256: exported.manifestHash,
        selectedSectionIds: ["chats"],
        apiKeys: { status: "not-requested", providerIds: [] },
        grantedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      sections: tampered,
    }),
    /section.*hash|hash.*section/i,
  );
  assert.equal(fixture.created.length, 0);
  assert.equal(fixture.settingsUpdates.length, 0);
});
