import {
  hashOortyDeviceMigrationJson,
  type OortyDeviceMigrationManifest,
  type OortyPortableProviderProjection,
} from "@oorty/shared";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function readNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function readSessionInfo(snapshot: unknown): {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
} {
  const root = isRecord(snapshot) ? snapshot : {};
  const session = isRecord(root.session) ? root.session : root;
  const id = readString(session, "sessionId") ?? readString(session, "id") ?? "unknown-session";
  return {
    id,
    title: readString(session, "title") ?? "Imported conversation",
    createdAt: readNumber(session, "createdAt") ?? 0,
    updatedAt: readNumber(session, "updatedAt") ?? 0,
  };
}

export function readMessages(snapshot: unknown): Array<{
  id: string;
  role: "user" | "assistant" | "system";
  createdAt: number;
  text: string;
  reasoning?: string;
  providerLabel?: string;
  modelLabel?: string;
  parentMessageId?: string;
}> {
  const root = isRecord(snapshot) ? snapshot : {};
  if (!Array.isArray(root.messages)) return [];
  return root.messages.flatMap((value) => {
    if (!isRecord(value)) return [];
    const info = isRecord(value.info) ? value.info : value;
    const parts = Array.isArray(value.parts) ? value.parts : [];
    const id = readString(info, "messageId") ?? readString(info, "id");
    const role = readString(info, "role");
    if (!id || (role !== "user" && role !== "assistant" && role !== "system")) return [];
    const text = parts
      .filter((part): part is Record<string, unknown> => isRecord(part) && part.type === "text")
      .map((part) => readString(part, "text") ?? "")
      .join("");
    const reasoning = parts
      .filter(
        (part): part is Record<string, unknown> => isRecord(part) && part.type === "reasoning",
      )
      .map((part) => readString(part, "text") ?? "")
      .join("");
    const model = isRecord(info.model) ? info.model : undefined;
    return [
      {
        id,
        role,
        createdAt:
          readNumber(isRecord(info.time) ? info.time : info, "created") ??
          readNumber(info, "createdAt") ??
          0,
        text,
        ...(reasoning ? { reasoning } : {}),
        ...(model && readString(model, "providerId")
          ? { providerLabel: readString(model, "providerId") }
          : {}),
        ...(model && readString(model, "modelId")
          ? { modelLabel: readString(model, "modelId") }
          : {}),
        ...(readString(info, "parentMessageId")
          ? { parentMessageId: readString(info, "parentMessageId") }
          : {}),
      },
    ];
  });
}

export function projectProviderView(view: unknown): OortyPortableProviderProjection[] {
  const root = isRecord(view) ? view : {};
  const values = Array.isArray(root.providers) ? root.providers : [];
  return values.flatMap((value) => {
    if (!isRecord(value)) return [];
    const providerId = readString(value, "providerId");
    const effectiveConfig = isRecord(value.effectiveConfig) ? value.effectiveConfig : {};
    const api = isRecord(effectiveConfig.api) ? effectiveConfig.api : {};
    const endpointUrl = readString(api, "baseUrl") ?? readString(api, "baseURL");
    if (!providerId || !endpointUrl) return [];
    const models = Array.isArray(value.models) ? value.models : [];
    return [
      {
        providerId,
        displayName: readString(value, "providerName") ?? providerId,
        endpointUrl,
        enabled: value.enabled !== false,
        models: models.flatMap((model) => {
          if (!isRecord(model)) return [];
          const modelId = readString(model, "modelId") ?? readString(model, "id");
          if (!modelId) return [];
          const modelConfig = isRecord(model.effectiveConfig) ? model.effectiveConfig : {};
          const properties = isRecord(modelConfig.properties) ? modelConfig.properties : {};
          const contextWindow =
            typeof properties.contextWindow === "number" ? properties.contextWindow : undefined;
          return [
            {
              modelId,
              ...(readString(model, "displayName")
                ? { displayName: readString(model, "displayName") }
                : {}),
              ...(contextWindow !== undefined ? { contextWindow } : {}),
            },
          ];
        }),
      },
    ];
  });
}

export async function sectionDescriptor(
  sectionId: "settings.nonSecret" | "providers.nonSecret" | "chats" | "secrets.apiKeys",
  value: unknown,
  recordCount: number,
) {
  const plaintext = JSON.stringify(value);
  return {
    sectionId,
    recordCount,
    plaintextBytes: Buffer.byteLength(plaintext, "utf8"),
    sha256: await hashOortyDeviceMigrationJson(value),
  } as const;
}

export function createExclusions() {
  return {
    rawPersistence: true,
    workspacePaths: true,
    oauthSessions: true,
    mcpPluginSecrets: true,
    localFilesAndUris: true,
    runtimeState: true,
  } as const;
}

export async function verifySection(
  manifest: OortyDeviceMigrationManifest,
  sectionId: "settings.nonSecret" | "providers.nonSecret" | "chats" | "secrets.apiKeys",
  value: unknown,
  recordCount: number,
): Promise<void> {
  const descriptor = manifest.sections.find((section) => section.sectionId === sectionId);
  if (!descriptor) throw new Error(`migration manifest is missing section ${sectionId}`);
  const plaintext = JSON.stringify(value);
  const digest = await hashOortyDeviceMigrationJson(value);
  if (
    descriptor.sha256 !== digest ||
    descriptor.plaintextBytes !== Buffer.byteLength(plaintext, "utf8")
  ) {
    throw new Error(`migration section hash mismatch: ${sectionId}`);
  }
  if (descriptor.recordCount !== recordCount) {
    throw new Error(`migration section record count mismatch: ${sectionId}`);
  }
}
