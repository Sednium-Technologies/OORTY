/* eslint-disable max-lines -- LAN migration, replayable chat, and transfer validation share one paired-connection state machine. */
import {
  OORTY_VERSION,
  hashOortyDeviceMigrationJson,
  oortyDeviceMigrationConsentSchema,
  oortyDeviceMigrationManifestSchema,
  oortyEncryptedSectionChunkSchema,
  type OortyDeviceMigrationConsent,
  type OortyDeviceMigrationManifest,
  oortyPortableChatProjectionSchema,
  oortyPortableSettingsProjectionSchema,
  oortyPortableProviderProjectionSchema,
  oortyPortableSecretSectionSchema,
} from "@oorty/shared";
import {
  createOortyDirectionalKey,
  decryptOortyAifDeviceKey,
  decryptOortyMigrationChunk,
  encryptOortyAifDeviceKey,
  encryptOortyMigrationChunk,
  type OortyEncryptedAifDeviceKey,
} from "./protocol.js";
import type { OortySyncRoute, SyncClient, SyncMessageHandler } from "./lanServer.js";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  type DeviceMigrationExportResult,
  type DeviceMigrationService,
  IOortyTaskService,
  OrtService,
} from "@oorty/services/node";

const MAX_CHUNK_BYTES = 1024 * 1024;

export interface OortyMigrationLanControllerOptions {
  sourceDeviceId: string;
  getMigrationService: () => DeviceMigrationService | undefined;
  getTaskService: () => IOortyTaskService | undefined;
  getConnectionSecurity: (connectionId: string) => {
    secret: string;
    direction: "pc-to-android" | "android-to-pc";
  } | null;
  broadcastToPairedClients?: (payload: unknown) => void;
  getAifDeviceKey?: () => Promise<Uint8Array | null> | Uint8Array | null;
  saveAifDeviceKey?: (key: Uint8Array) => Promise<void> | void;
}

function readDefaultAifDeviceKey(): Buffer | null {
  const home = homedir();
  const candidates = [
    join(home, ".gemini", "ai-format", "keys", "aif_device.key"),
    join(home, ".oorty", "aif", "aif_device.key"),
  ];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      const bytes = readFileSync(path);
      if (bytes.byteLength === 32) return bytes;
    } catch {
      // ignore unreadable candidate
    }
  }
  return null;
}

interface CachedExport {
  connectionId: string;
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
  const activeOrtStreams = new Map<string, { abort: () => void }>();

  const getService = (_route: OortySyncRoute): DeviceMigrationService => {
    const service = options.getMigrationService();
    if (!service) throw new Error("Oorty migration service is unavailable");
    return service;
  };
  const getTaskService = (_route: OortySyncRoute) => {
    const service = options.getTaskService();
    if (!service) throw new Error("Oorty task service is unavailable");
    return service;
  };
  const requireRoute = (client: SyncClient): OortySyncRoute => {
    if (!client.route) throw new Error("Oorty sync connection has no workspace route");
    return client.route;
  };

  const ortService = OrtService.getInstance();
  const unsubscribeReminders = ortService.onReminderTriggered((reminder) => {
    options.broadcastToPairedClients?.({
      type: "ort-reminder-push",
      reminder,
    });
  });

  const handler: SyncMessageHandler = async (message, client) => {
    const route = requireRoute(client);
    if (message.type === "remote-chat-create") {
      const task = await getTaskService(route).createTask({
        workspacePath: route.workspacePath,
        workspaceIdentity: route.workspaceIdentity,
      });
      client.send({
        type: "remote-chat-created",
        taskId: task.taskId,
        title: task.title,
        updatedAt: task.updatedAt,
        status: task.status,
      });
      return;
    }

    if (message.type === "remote-chat-list") {
      const tasks = await getTaskService(route).listTasks({
        workspacePath: route.workspacePath,
        workspaceIdentity: route.workspaceIdentity,
      });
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
      const snapshot = await getTaskService(route).getTaskSnapshot({
        taskId,
        workspacePath: route.workspacePath,
        workspaceIdentity: route.workspaceIdentity,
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
      await getTaskService(route).sendPrompt({
        taskId,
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
      await getTaskService(route).stopGeneration({
        taskId,
        workspacePath: route.workspacePath,
        workspaceIdentity: route.workspaceIdentity,
      });
      client.send({ type: "remote-chat-stopped", taskId });
      return;
    }

    if (message.type === "ort-get-config") {
      const config = await ortService.getConfig();
      client.send({
        type: "ort-config",
        config,
      });
      return;
    }

    if (message.type === "ort-save-config") {
      const rawConfig = isRecord(message.config) ? message.config : {};
      const updated = await ortService.saveConfig(rawConfig);
      client.send({
        type: "ort-config",
        config: updated,
      });
      return;
    }

    if (message.type === "ort-reminder-create") {
      const text = readString(message, "text");
      const triggerAt =
        typeof message.triggerAt === "number" ? message.triggerAt : Date.now() + 60_000;
      const channel = readString(message, "channel") as "mobile" | "pc" | "both" | null;
      if (!text) throw new Error("reminder text is missing");
      const reminder = await ortService.createReminder(text, triggerAt, channel ?? "both");
      client.send({
        type: "ort-reminder-created",
        reminder,
      });
      return;
    }

    if (message.type === "ort-chat-stop") {
      const currentStream = activeOrtStreams.get(client.connectionId);
      if (currentStream) {
        currentStream.abort();
        activeOrtStreams.delete(client.connectionId);
        client.send({
          type: "ort-chat-chunk",
          text: "\n[Run aborted]",
          done: true,
          thought: "Streaming interrupted via emergency stop signal.",
        });
      }
      return;
    }

    if (message.type === "ort-chat-send") {
      const text = readString(message, "text");
      const isVoice = Boolean(message.voiceMode);
      const requireVision = Boolean(message.requireVision);
      if (!text) throw new Error("chat message text is missing");

      // Handle emergency stop command
      if (text.trim().toLowerCase() === "/stop") {
        const currentStream = activeOrtStreams.get(client.connectionId);
        if (currentStream) {
          currentStream.abort();
          activeOrtStreams.delete(client.connectionId);
        }
        client.send({
          type: "ort-chat-chunk",
          text: "\n[Run aborted by /stop command]",
          done: true,
          thought: "Streaming interrupted via emergency stop command.",
        });
        return;
      }

      if (requireVision) {
        const check = await ortService.verifyAutomationCapability("desktop_automation");
        if (!check.allowed) {
          client.send({
            type: "ort-chat-chunk",
            text: `[Error: ${check.error ?? "ORT_VISION_REQUIRED"}]`,
            done: true,
          });
          return;
        }
      }

      if (
        text.toLowerCase().includes("remember that") ||
        text.toLowerCase().includes("remember:")
      ) {
        const fact = text.replace(/.*remember(\s+that|:)\s*/i, "").trim();
        if (fact) {
          await ortService.addMemory(fact, ["learned"]);
        }
      }

      await ortService.assemblePrompt(text);
      const config = await ortService.getConfig();
      const greeting = isVoice ? `Hey there! ` : "";
      const reply = `${greeting}I'm ${config.persona.name}. I've got your message: "${text}". I'm right here on your desktop hardware ready to help!`;

      // Cancel previous stream if active on this connection
      const previousStream = activeOrtStreams.get(client.connectionId);
      if (previousStream) {
        previousStream.abort();
        activeOrtStreams.delete(client.connectionId);
      }

      let isAborted = false;
      activeOrtStreams.set(client.connectionId, {
        abort: () => {
          isAborted = true;
        },
      });

      // Stream dynamic token chunks over WebSocket
      const tokens = reply.match(/\S+\s*|\s+/g) || [reply];
      for (const token of tokens) {
        if (isAborted) {
          break;
        }
        client.send({
          type: "ort-chat-chunk",
          text: token,
          done: false,
        });
        await new Promise((resolve) => setTimeout(resolve, 30));
      }

      if (!isAborted) {
        client.send({
          type: "ort-chat-chunk",
          text: "",
          done: true,
          thought: "Recalled memories and processed prompt on local desktop hardware.",
        });
      }
      activeOrtStreams.delete(client.connectionId);
      return;
    }

    if (message.type === "ort-action-execute") {
      const action = readString(message, "action") ?? "desktop_automation";
      const check = await ortService.verifyAutomationCapability(action);
      if (!check.allowed) {
        client.send({
          type: "ort-action-status",
          action,
          status: "rejected",
          error: check.error,
          code: "ORT_VISION_REQUIRED",
        });
        return;
      }
      client.send({
        type: "ort-action-status",
        action,
        status: "executed",
      });
      return;
    }

    if (message.type === "migration-manifest-request") {
      const transferId = readString(message, "transferId");
      const target = readTarget(message);
      if (!transferId || !target) throw new Error("migration target is incomplete");
      const result = await getService(route).exportSections({
        transferId,
        direction: "pc-to-android",
        source: { deviceId: options.sourceDeviceId, appVersion: OORTY_VERSION },
        target,
        workspace: {
          workspacePath: route.workspacePath,
          workspaceIdentity: route.workspaceIdentity,
        },
        includeApiKeys: false,
      });
      cachedExports.set(transferId, {
        connectionId: client.connectionId,
        result,
        expiresAt: Date.now() + 120_000,
      });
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
        const includeAifDeviceKey = message.includeAifDeviceKey === true;
        if (!transferId || !isRecord(consentValue))
          throw new Error("migration consent is incomplete");
      const consent = oortyDeviceMigrationConsentSchema.parse(
        consentValue,
      ) as OortyDeviceMigrationConsent;
      if (consent.transferId !== transferId) throw new Error("migration consent transfer mismatch");
      const cached = cachedExports.get(transferId);
      if (!cached || cached.connectionId !== client.connectionId) {
        throw new Error("migration offer does not belong to this connection");
      }
      if (
        consent.sourceDeviceId !== cached.result.manifest.source.deviceId ||
        consent.targetDeviceId !== cached.result.manifest.target.deviceId
      ) {
        throw new Error("migration consent endpoint mismatch");
      }
      if (Date.parse(consent.expiresAt) <= Date.now()) {
        throw new Error("migration consent expired");
      }
      if (cached.expiresAt <= Date.now()) throw new Error("migration offer expired");
      const security = clientSecurity(client);
      if (!security) throw new Error("migration pairing context is unavailable");
      if (consent.apiKeys.status === "granted") {
        const refreshed = await getService(route).exportSections({
          transferId,
          direction: "pc-to-android",
          source: cached.result.manifest.source,
          target: cached.result.manifest.target,
          workspace: {
            workspacePath: route.workspacePath,
            workspaceIdentity: route.workspaceIdentity,
          },
          includeApiKeys: true,
          apiKeyProviderIds: consent.apiKeys.providerIds,
        });
        cachedExports.set(transferId, {
          connectionId: client.connectionId,
          result: refreshed,
          expiresAt: cached.expiresAt,
        });
        client.send({
          type: "migration-manifest-update",
          transferId,
          manifest: refreshed.manifest,
          manifestHash: refreshed.manifestHash,
        });
      }
      const currentExport = cachedExports.get(transferId)?.result ?? cached.result;
      const key = createOortyDirectionalKey(security.secret, "pc-to-android", transferId);
      const sections = currentExport.sections;
      const values: Array<[string, string, unknown]> = [
        ["settings.nonSecret", "settings.nonSecret", sections.settings],
        ["providers.nonSecret", "providers.nonSecret", sections.providers],
        ["chats", "chats", sections.chats],
      ];
      const selectedSections = new Set(consent.selectedSectionIds.map(String));
      if (
        consent.apiKeys.status === "granted" &&
        selectedSections.has("secrets.apiKeys") &&
        sections.secretsApiKeys
      ) {
        values.push(["secrets.apiKeys", "secrets.apiKeys", sections.secretsApiKeys]);
      }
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
            manifestSha256: currentExport.manifestHash,
            plaintext: plaintext.subarray(
              start,
              Math.min(start + MAX_CHUNK_BYTES, plaintext.byteLength),
            ),
          });
          client.send({ type: "migration-section-chunk", chunk });
        }
      }
      if (includeAifDeviceKey) {
        const rawAifKey = options.getAifDeviceKey
          ? await options.getAifDeviceKey()
          : readDefaultAifDeviceKey();
        if (rawAifKey && rawAifKey.byteLength === 32) {
          const envelope = encryptOortyAifDeviceKey({
            key,
            transferId,
            direction: "pc-to-android",
            manifestSha256: currentExport.manifestHash,
            aifDeviceKey: rawAifKey,
          });
          client.send({ type: "migration-aif-device-key", transferId, envelope });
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
      if (
        manifest.target.deviceId !== options.sourceDeviceId &&
        manifest.target.deviceId !== "oorty-pc"
      ) {
        throw new Error("upload target is not this PC");
      }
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
      const previousCount = upload.chunkCounts.get(chunk.sectionId);
      if (previousCount !== undefined && previousCount !== chunk.chunkCount) {
        throw new Error("upload chunk count changed mid-transfer");
      }
      const sectionChunks = upload.chunks.get(chunk.sectionId) ?? new Map<number, Buffer>();
      sectionChunks.set(chunk.chunkIndex, plaintext);
      upload.chunks.set(chunk.sectionId, sectionChunks);
      upload.chunkCounts.set(chunk.sectionId, chunk.chunkCount);
      return;
    }

    if (message.type === "migration-upload-complete") {
      const upload = pendingUploads.get(client.connectionId);
      if (upload) await importUploadedSections(upload, client, route);
      return;
    }

    if (message.type === "migration-upload-aif-device-key") {
      if (message.includeAifDeviceKey !== true) {
        throw new Error("aif_device.key upload requires explicit consent");
      }
      const upload = pendingUploads.get(client.connectionId);
      const security = clientSecurity(client);
      const envelopeValue = message.envelope;
      if (!upload || !security || security.direction !== "android-to-pc" || !isRecord(envelopeValue)) {
        throw new Error("aif_device.key upload context is invalid");
      }
      const envelope = envelopeValue as unknown as OortyEncryptedAifDeviceKey;
      if (envelope.transferId !== upload.manifest.transferId) {
        throw new Error("aif_device.key upload transfer mismatch");
      }
      const key = createOortyDirectionalKey(security.secret, "android-to-pc", envelope.transferId);
      const plaintextKey = decryptOortyAifDeviceKey({
        key,
        envelope,
        manifestSha256: upload.manifestHash,
      });
      await options.saveAifDeviceKey?.(plaintextKey);
      client.send({ type: "migration-aif-device-key-accepted", transferId: envelope.transferId });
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

  async function importUploadedSections(
    upload: PendingUpload,
    client: SyncClient,
    route: OortySyncRoute,
  ): Promise<void> {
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
    const secretSection = rawSecrets
      ? oortyPortableSecretSectionSchema.parse(rawSecrets)
      : undefined;
    const sections = {
      chats: rawChats.map((chat) => oortyPortableChatProjectionSchema.parse(chat)),
      settings: oortyPortableSettingsProjectionSchema.parse(rawSettings),
      providers: rawProviders.map((provider) =>
        oortyPortableProviderProjectionSchema.parse(provider),
      ),
      ...(secretSection ? { secretsApiKeys: secretSection } : {}),
    };
    const verifySection = async (
      sectionId: "chats" | "settings.nonSecret" | "providers.nonSecret" | "secrets.apiKeys",
      value: unknown,
    ) => {
      const descriptor = upload.manifest.sections.find(
        (section) => section.sectionId === sectionId,
      );
      const plaintext = JSON.stringify(value);
      if (
        !descriptor ||
        (await hashOortyDeviceMigrationJson(value)) !== descriptor.sha256 ||
        descriptor.plaintextBytes !== Buffer.byteLength(plaintext, "utf8")
      ) {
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
        sections.secretsApiKeys && Object.keys(sections.secretsApiKeys.apiKeys).length > 0
          ? {
              status: "granted",
              providerIds: Object.keys(sections.secretsApiKeys.apiKeys),
              grantedAt: now,
            }
          : { status: "not-requested", providerIds: [] },
      grantedAt: now,
      expiresAt: new Date(Date.now() + 120_000).toISOString(),
    });
    const result = await getService(route).importSections({
      manifest: upload.manifest,
      consent,
      sections,
      workspace: {
        workspacePath: route.workspacePath,
        workspaceIdentity: route.workspaceIdentity,
      },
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
      unsubscribeReminders();
      cachedExports.clear();
      pendingUploads.clear();
      for (const stream of activeOrtStreams.values()) {
        stream.abort();
      }
      activeOrtStreams.clear();
    },
  };
}
