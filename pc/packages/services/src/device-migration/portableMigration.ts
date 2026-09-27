import { createHash } from "node:crypto";
import {
  canonicalizeOortyDeviceMigrationJson,
  oortyPortableChatProjectionSchema,
  oortyPortableSettingsProjectionSchema,
  type OortyDeviceMigrationConflictRecord,
  type OortyPortableChatMessage,
  type OortyPortableChatProjection,
  type OortyPortableCitation,
  type OortyPortableSettingsProjection,
  type OortySessionImportHistory,
} from "@oorty/shared";

const QUICK_PROMPT_ID = "00000000-0000-4000-8000-000000000000";

type PcPortableRole = "user" | "assistant" | "system";

export interface PcPortableMessageInput {
  id: string;
  role: PcPortableRole;
  createdAt: number;
  text: string;
  reasoning?: string;
  providerLabel?: string;
  modelLabel?: string;
  citations?: Array<{ title: string; url: string }>;
  parentMessageId?: string;
}

export interface PcConversationProjectionInput {
  sourceDeviceId: string;
  session: {
    id: string;
    title: string;
    createdAt: number;
    updatedAt: number;
  };
  messages: PcPortableMessageInput[];
  ignoredRuntimeFields?: Record<string, unknown>;
}

export interface PortableChatMergeResult {
  chats: OortyPortableChatProjection[];
  conflicts: OortyDeviceMigrationConflictRecord[];
}

function uuidFrom(sourceDeviceId: string, value: string): string {
  const bytes = createHash("sha256").update(`${sourceDeviceId}:${value}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isoTime(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

function portableCitation(citation: { title: string; url: string }): OortyPortableCitation {
  return { title: citation.title, url: citation.url };
}

export async function createPortableChatFromPcConversation(
  input: PcConversationProjectionInput,
): Promise<OortyPortableChatProjection> {
  const conversationId = uuidFrom(input.sourceDeviceId, `conversation:${input.session.id}`);
  const messageIds = new Map(
    input.messages.map((message) => [
      message.id,
      uuidFrom(input.sourceDeviceId, `message:${message.id}`),
    ]),
  );
  const messages: OortyPortableChatMessage[] = input.messages.map((message, sequence) => {
    const forkedFrom = message.parentMessageId
      ? {
          conversationId,
          messageId:
            messageIds.get(message.parentMessageId) ??
            uuidFrom(input.sourceDeviceId, `message:${message.parentMessageId}`),
        }
      : undefined;
    return {
      messageId:
        messageIds.get(message.id) ?? uuidFrom(input.sourceDeviceId, `message:${message.id}`),
      conversationId,
      sequence,
      role: message.role,
      text: message.text,
      createdAt: isoTime(message.createdAt),
      ...(message.providerLabel ? { providerLabel: message.providerLabel } : {}),
      ...(message.modelLabel ? { modelLabel: message.modelLabel } : {}),
      ...(message.reasoning ? { reasoning: message.reasoning } : {}),
      ...(message.citations?.length ? { citations: message.citations.map(portableCitation) } : {}),
      ...(forkedFrom ? { forkedFrom } : {}),
    };
  });

  return oortyPortableChatProjectionSchema.parse({
    conversationId,
    title: input.session.title,
    createdAt: isoTime(input.session.createdAt),
    updatedAt: isoTime(input.session.updatedAt),
    messages,
  });
}

export function toPcImportedHistory(chat: OortyPortableChatProjection): OortySessionImportHistory {
  return {
    source: "claudeCode",
    title: chat.title,
    createdAt: Date.parse(chat.createdAt),
    updatedAt: Date.parse(chat.updatedAt),
    messages: chat.messages.map((message) => ({
      role: message.role === "assistant" ? "assistant" : "user",
      content: message.text,
      timestamp: Date.parse(message.createdAt),
    })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function projectPcSettings(input: unknown): OortyPortableSettingsProjection {
  const source = isRecord(input) ? input : {};
  const generation = isRecord(source.generation) ? source.generation : {};
  const quickPrompt = optionalString(source.quickSystemInstruction);
  const prompts = quickPrompt
    ? [{ id: QUICK_PROMPT_ID, name: "Quick prompt", content: quickPrompt }]
    : undefined;
  const generationDefaults = {
    ...(optionalNumber(generation.temperature) !== undefined
      ? { temperature: optionalNumber(generation.temperature) }
      : {}),
    ...(optionalNumber(generation.topP) !== undefined
      ? { topP: optionalNumber(generation.topP) }
      : {}),
    ...(optionalNumber(generation.maxTokens) !== undefined
      ? { maxOutputTokens: optionalNumber(generation.maxTokens) }
      : {}),
  };
  const featureFlags = {
    ...(typeof source.messageStreamShowReasoning === "boolean"
      ? { showReasoning: source.messageStreamShowReasoning }
      : {}),
    ...(typeof source.proactiveSuggestionsEnabled === "boolean"
      ? { showTokenUsage: source.proactiveSuggestionsEnabled }
      : {}),
  };

  return oortyPortableSettingsProjectionSchema.parse({
    ...(optionalString(source.locale) ? { locale: optionalString(source.locale) } : {}),
    ...(prompts ? { prompts } : {}),
    ...(Object.keys(generationDefaults).length > 0 ? { generationDefaults } : {}),
    ...(Object.keys(featureFlags).length > 0 ? { featureFlags } : {}),
  });
}

function contentHash(value: unknown): string {
  return createHash("sha256").update(canonicalizeOortyDeviceMigrationJson(value)).digest("hex");
}

function conflictTitle(title: string): string {
  const suffix = " (conflict)";
  return `${title.slice(0, Math.max(1, 512 - suffix.length))}${suffix}`;
}

export function mergePortableChats(
  existing: OortyPortableChatProjection[],
  incoming: OortyPortableChatProjection[],
  options: { originDeviceId?: string; transferId?: string } = {},
): PortableChatMergeResult {
  const originDeviceId = options.originDeviceId ?? "unknown-source";
  const transferId = options.transferId ?? uuidFrom(originDeviceId, "default-transfer");
  const merged = [...existing];
  const conflicts: OortyDeviceMigrationConflictRecord[] = [];

  for (const candidate of incoming) {
    const index = merged.findIndex((chat) => chat.conversationId === candidate.conversationId);
    if (index < 0) {
      merged.push(candidate);
      continue;
    }

    const current = merged[index]!;
    const existingHash = contentHash(current);
    const incomingHash = contentHash(candidate);
    if (existingHash === incomingHash) {
      continue;
    }

    const conflictCopy = {
      ...candidate,
      title: conflictTitle(candidate.title),
    };
    merged.push(conflictCopy);
    conflicts.push({
      conflictId: uuidFrom(originDeviceId, `conflict:${transferId}:${candidate.conversationId}`),
      originDeviceId,
      transferId,
      sectionId: "chats",
      recordId: candidate.conversationId,
      existingContentHash: existingHash,
      incomingContentHash: incomingHash,
      detectedAt: new Date().toISOString(),
      resolution: {
        status: "conflict-copy-created",
        resolvedAt: new Date().toISOString(),
        conflictRecordId: conflictCopy.conversationId,
      },
    });
  }

  return { chats: merged, conflicts };
}
