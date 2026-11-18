import {
  ZCODE_VERSION,
  hashOortyDeviceMigrationJson,
  oortyDeviceMigrationConsentSchema,
  oortyDeviceMigrationManifestSchema,
  oortyEncryptedSectionChunkSchema,
  type OortyDeviceMigrationConsent,
  type OortyDeviceMigrationManifest,
  oortyPortableChatProjectionSchema,
  oortyPortableSettingsProjectionSchema,
  oortyPortableProviderProjectionSchema,
} from "@zcode/shared";
import {
  createOortyDirectionalKey,
  decryptOortyMigrationChunk,
  encryptOortyMigrationChunk,
} from "./oortyMigrationTransport.js";
import type { SyncClient, SyncMessageHandler } from "./lanServer.js";
import type { DesktopMigrationBridge } from "./desktopMigrationBridge.js";
import { randomUUID } from "node:crypto";
import type { DeviceMigrationExportResult, DeviceMigrationService } from "@zcode/services";

const MAX_CHUNK_BYTES = 1024 * 1024;

export interface OortyMigrationLanControllerOptions {
  sourceDeviceId: string;
  workspacePath: string;
  getBridge: () => DesktopMigrationBridge;
  getConnectionSecurity: (connectionId: string) => {
    secret: string;
    direction: "pc-to-android" | "android-to-pc";
  } | null;
}

interface CachedExport {
  result: DeviceMigrationExportResult;
  expiresAt: number;
}

interface PendingUpload {
  manifest: OortyDeviceMigrationManifest;
  manifestHash: string;
  chunks: Map<string, Map<number, Buffer>>;
  chunkCounts: Map<string, number>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function readTarget(
  record: Record<string, unknown>,
): { deviceId: string; appVersion: string } | null {
  const deviceId = readString(record, "deviceId");
  const appVersion = readString(record, "appVersion");
  return deviceId && appVersion ? { deviceId, appVersion } : null;
}

export function createOortyMigrationLanController(options: OortyMigrationLanControllerOptions): {
  handler: SyncMessageHandler;
  dispose(): void;
} {
  const cachedExports = new Map<string, CachedExport>();
  const pendingUploads = new Map<string, PendingUpload>();
  let bridge: DesktopMigrationBridge | null = null;
  const getService = (): DeviceMigrationService => {
    bridge ??= options.getBridge();
    return bridge.getService();
  };
  const getTaskService = () => {
    bridge ??= options.getBridge();
    return bridge.getTaskService();
  };

  const handler: SyncMessageHandler = async (message, client) => {
    if (message.type === "remote-chat-list") {
      const tasks = await getTaskService().listTasks({ workspacePath: options.workspacePath });
      client.send({
        type: "remote-chat-tasks",
        tasks: tasks.map((task) => ({
          taskId: task.taskId,
          title: task.title,
          updatedAt: task.updatedAt,
          status: task.status,
        })),
      });
      return;
    }

    if (message.type === "remote-chat-snapshot") {
      const taskId = readString(message, "taskId");
      if (!taskId) throw new Error("remote chat task is missing");
      const snapshot = await getTaskService().getTaskSnapshot({
        taskId,
        workspacePath: options.workspacePath,
        clientMode: "web-remote-replayable",
        messageLimit: 100,
        byteBudget: 256 * 1024,
        toolLimit: 0,
      });
      client.send({
        type: "remote-chat-snapshot",
        taskId,
        snapshot: projectRemoteSnapshot(snapshot),
      });
      return;
    }

    if (message.type === "remote-chat-prompt") {
      const taskId = readString(message, "taskId");
      const content = readString(message, "content");
      if (!taskId || !content || content.length > 100_000)
        throw new Error("remote chat prompt is invalid");
      await getTaskService().sendPrompt({
        taskId,
        workspacePath: options.workspacePath,
        traceId: randomUUID() as never,
        content,
        clientId: "oorty-android",
        clientLabel: "Oorty Android",
        clientMode: "web-remote-replayable",
      });
      client.send({ type: "remote-chat-prompt-accepted", taskId });
      return;
    }

    if (message.type === "remote-chat-stop") {
      const taskId = readString(message, "taskId");
      if (!taskId) throw new Error("remote chat task is missing");
      await getTaskService().stopGeneration({ taskId, workspacePath: options.workspacePath });
      client.send({ type: "remote-chat-stopped", taskId });
      return;
    }

    if (message.type === "migration-manifest-request") {
      const transferId = readString(message, "transferId");
      const target = readTarget(message);
      if (!transferId || !target) throw new Error("migration target is incomplete");
      const result = await getService().exportSections({
        transferId,
        direction: "pc-to-android",
        source: { deviceId: options.sourceDeviceId, appVersion: ZCODE_VERSION },
        target,
        workspace: { workspacePath: options.workspacePath },
        includeApiKeys: true,
      });
      cachedExports.set(transferId, { result, expiresAt: Date.now() + 120_000 });
      client.send({
        type: "migration-manifest",
        transferId,
        manifest: result.manifest,
        manifestHash: result.manifestHash,
        providerIds: result.sections.providers.map((provider) => provider.providerId),
      });
      return;
    }

    if (message.type === "migration-consent") {
      const transferId = readString(message, "transferId");
      const consentValue = message.consent;
      if (!transferId || !isRecord(consentValue))
        throw new Error("migration consent is incomplete");
      const consent = oortyDeviceMigrationConsentSchema.parse(
        consentValue,
      ) as OortyDeviceMigrationConsent;
      if (consent.transferId !== transferId) throw new Error("migration consent transfer mismatch");
      const cached = cachedExports.get(transferId);
      if (!cached || cached.expiresAt <= Date.now()) throw new Error("migration offer expired");
      const security = clientSecurity(client);
      if (!security) throw new Error("migration pairing context is unavailable");
      const key = createOortyDirectionalKey(security.secret, "pc-to-android", transferId);
      const sections = cached.result.sections;
      const values: Array<[string, string, unknown]> = [
        ["settings.nonSecret", "settings.nonSecret", sections.settings],
        ["providers.nonSecret", "providers.nonSecret", sections.providers],
        ["chats", "chats", sections.chats],
      ];
      if (consent.apiKeys.status === "granted" && sections.secretsApiKeys) {
        values.push(["secrets.apiKeys", "secrets.apiKeys", sections.secretsApiKeys]);
      }
      const selectedSections = new Set(consent.selectedSectionIds.map(String));
      for (const [sectionId, wireSectionId, value] of values) {
        if (sectionId !== "secrets.apiKeys" && !selectedSections.has(sectionId)) {
          continue;
        }
        const plaintext = Buffer.from(JSON.stringify(value), "utf8");
        const chunkCount = Math.max(1, Math.ceil(plaintext.byteLength / MAX_CHUNK_BYTES));
        for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex += 1) {
          const start = chunkIndex * MAX_CHUNK_BYTES;
          const chunk = encryptOortyMigrationChunk({
            key,
            transferId,
            direction: "pc-to-android",
            sectionId: wireSectionId,
            chunkIndex,
            chunkCount,
            manifestSha256: cached.result.manifestHash,
            plaintext: plaintext.subarray(
              start,
              Math.min(start + MAX_CHUNK_BYTES, plaintext.byteLength),
            ),
          });
          client.send({ type: "migration-section-chunk", chunk });
        }
      }
      client.send({ type: "migration-send-complete", transferId });
      cachedExports.delete(transferId);
      return;
    }

    if (message.type === "migration-upload-manifest") {
      const manifestValue = message.manifest;
      const manifestHash = readString(message, "manifestHash");
      if (!isRecord(manifestValue) || !manifestHash)
        throw new Error("upload manifest is incomplete");
      const manifest = oortyDeviceMigrationManifestSchema.parse(
        manifestValue,
      ) as OortyDeviceMigrationManifest;
      if (manifest.direction !== "android-to-pc") throw new Error("upload direction mismatch");
      if ((await hashOortyManifest(manifest)) !== manifestHash)
        throw new Error("upload manifest hash mismatch");
      pendingUploads.set(client.connectionId, {
        manifest,
        manifestHash,
        chunks: new Map(),
        chunkCounts: new Map(),
      });
      client.send({ type: "migration-upload-accepted", transferId: manifest.transferId });
      return;
    }

    if (message.type === "migration-upload-chunk") {
      const chunkValue = message.chunk;
      if (!isRecord(chunkValue)) throw new Error("upload chunk is incomplete");
      const chunk = oortyEncryptedSectionChunkSchema.parse(chunkValue);
      const upload = pendingUploads.get(client.connectionId);
      const security = clientSecurity(client);
      if (!upload || !security || security.direction !== "android-to-pc")
        throw new Error("upload context is unavailable");
      if (chunk.transferId !== upload.manifest.transferId)
        throw new Error("upload transfer mismatch");
      const key = createOortyDirectionalKey(security.secret, "android-to-pc", chunk.transferId);
      const plaintext = decryptOortyMigrationChunk({
        key,
        chunk,
        manifestSha256: upload.manifestHash,
      });
      const sectionChunks = upload.chunks.get(chunk.sectionId) ?? new Map<number, Buffer>();
      sectionChunks.set(chunk.chunkIndex, plaintext);
      upload.chunks.set(chunk.sectionId, sectionChunks);
      upload.chunkCounts.set(chunk.sectionId, chunk.chunkCount);
      return;
    }

    if (message.type === "migration-upload-complete") {
      const upload = pendingUploads.get(client.connectionId);
      if (upload) await importUploadedSections(upload, client);
      return;
    }

    if (message.type === "migration-receipt") {
      return;
    }
    throw new Error("unsupported Oorty sync message");
  };

  function clientSecurity(
    client: SyncClient,
  ): { secret: string; direction: "pc-to-android" | "android-to-pc" } | null {
    return options.getConnectionSecurity(client.connectionId);
  }

  function projectRemoteSnapshot(snapshot: unknown): unknown {
    if (!isRecord(snapshot)) return null;
    const meta = isRecord(snapshot.meta) ? snapshot.meta : {};
    const messages = Array.isArray(snapshot.messages) ? snapshot.messages : [];
    return {
      taskId: readString(meta, "taskId"),
      title: readString(meta, "title") ?? "Remote conversation",
      updatedAt: typeof meta.updatedAt === "number" ? meta.updatedAt : Date.now(),
      messages: messages.flatMap((value) => {
        if (!isRecord(value)) return [];
        const role = readString(value, "role");
        const content = readString(value, "content");
        if ((role !== "user" && role !== "assistant") || content === null) return [];
        return [
          {
            id: readString(value, "id"),
            role,
            content,
            timestamp: typeof value.timestamp === "number" ? value.timestamp : Date.now(),
          },
        ];
      }),
    };
  }

  async function hashOortyManifest(manifest: OortyDeviceMigrationManifest): Promise<string> {
    return hashOortyDeviceMigrationJson(manifest);
  }

  async function importUploadedSections(upload: PendingUpload, client: SyncClient): Promise<void> {
    const expected = new Set(upload.manifest.sections.map((section) => section.sectionId));
    for (const sectionId of expected) {
      const chunks = upload.chunks.get(sectionId);
      const descriptor = upload.manifest.sections.find(
        (section) => section.sectionId === sectionId,
      );
      if (!chunks || !descriptor || chunks.size !== upload.chunkCounts.get(sectionId)) {
        throw new Error(`upload section is incomplete: ${sectionId}`);
      }
    }
    const readJson = (sectionId: string): unknown => {
      const chunks = upload.chunks.get(sectionId);
      if (!chunks) throw new Error(`upload section is missing: ${sectionId}`);
      const ordered = [...chunks.entries()]
        .sort(([left], [right]) => left - right)
        .map(([, value]) => value);
      return JSON.parse(Buffer.concat(ordered).toString("utf8")) as unknown;
    };
    const rawChats = readJson("chats");
    const rawSettings = readJson("settings.nonSecret");
    const rawProviders = readJson("providers.nonSecret");
    if (!Array.isArray(rawChats) || !isRecord(rawSettings) || !Array.isArray(rawProviders)) {
      throw new Error("upload section shape is invalid");
    }
    const rawSecrets = expected.has("secrets.apiKeys") ? readJson("secrets.apiKeys") : null;
    const secretsApiKeys =
      isRecord(rawSecrets) && isRecord(rawSecrets.apiKeys)
        ? Object.fromEntries(
            Object.entries(rawSecrets.apiKeys).filter(
              (entry): entry is [string, string] => typeof entry[1] === "string",
            ),
          )
        : undefined;
    const sections = {
      chats: rawChats.map((chat) => oortyPortableChatProjectionSchema.parse(chat)),
      settings: oortyPortableSettingsProjectionSchema.parse(rawSettings),
      providers: rawProviders.map((provider) =>
        oortyPortableProviderProjectionSchema.parse(provider),
      ),
      ...(secretsApiKeys ? { secretsApiKeys } : {}),
    };
    const verifySection = async (
      sectionId: "chats" | "settings.nonSecret" | "providers.nonSecret" | "secrets.apiKeys",
      value: unknown,
    ) => {
      const descriptor = upload.manifest.sections.find(
        (section) => section.sectionId === sectionId,
      );
      if (!descriptor || (await hashOortyDeviceMigrationJson(value)) !== descriptor.sha256) {
        throw new Error(`upload section hash mismatch: ${sectionId}`);
      }
    };
    await verifySection("chats", sections.chats);
    await verifySection("settings.nonSecret", sections.settings);
    await verifySection("providers.nonSecret", sections.providers);
    if (sections.secretsApiKeys) await verifySection("secrets.apiKeys", sections.secretsApiKeys);
    const now = new Date().toISOString();
    const consent = oortyDeviceMigrationConsentSchema.parse({
      protocol: "oorty.device-migration",
      protocolVersion: 1,
      transferId: upload.manifest.transferId,
      sourceDeviceId: upload.manifest.source.deviceId,
      targetDeviceId: upload.manifest.target.deviceId,
      manifestSha256: upload.manifestHash,
      selectedSectionIds: upload.manifest.sections
        .map((section) => section.sectionId)
        .filter((sectionId) => sectionId !== "secrets.apiKeys"),
      apiKeys:
        secretsApiKeys && Object.keys(secretsApiKeys).length > 0
          ? { status: "granted", providerIds: Object.keys(secretsApiKeys), grantedAt: now }
          : { status: "not-requested", providerIds: [] },
      grantedAt: now,
      expiresAt: new Date(Date.now() + 120_000).toISOString(),
    });
    const result = await getService().importSections({
      manifest: upload.manifest,
      consent,
      sections,
      workspace: { workspacePath: options.workspacePath },
    });
    client.send({
      type: "migration-upload-receipt",
      transferId: upload.manifest.transferId,
      alreadyApplied: result.alreadyApplied,
      appliedSectionIds: result.appliedSectionIds,
    });
    pendingUploads.delete(client.connectionId);
  }

  return {
    handler,
    dispose() {
      cachedExports.clear();
      pendingUploads.clear();
      bridge?.dispose();
      bridge = null;
    },
  };
}
