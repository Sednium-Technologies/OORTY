import { z } from "zod";
import { OORTY_DEVICE_MIGRATION_LIMITS } from "./oorty-device-migration-common.js";

const textEncoder = new TextEncoder();
const uuidSchema = z.uuid();
const timestampSchema = z.string().datetime();
const providerIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u);

function boundedText(maxBytes: number) {
  return z.string().superRefine((value, context) => {
    if (textEncoder.encode(value).byteLength > maxBytes) {
      context.addIssue({ code: "custom", message: `text exceeds ${maxBytes} UTF-8 bytes` });
    }
  });
}

function nonEmptyText(maxCharacters: number) {
  return z
    .string()
    .max(maxCharacters)
    .refine((value) => value.trim().length > 0, "value must not be blank");
}

function addDuplicateIssues(
  values: readonly string[],
  context: z.RefinementCtx,
  path: (string | number)[],
): void {
  if (new Set(values).size !== values.length) {
    context.addIssue({ code: "custom", path, message: "values must be unique" });
  }
}

function isCredentialName(value: string): boolean {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/gu, "");
  return (
    normalized === "headers" ||
    normalized.includes("apikey") ||
    normalized.includes("accesstoken") ||
    normalized.includes("refreshtoken") ||
    normalized.includes("authorization") ||
    normalized.includes("credential") ||
    normalized.includes("password") ||
    normalized.includes("privatekey") ||
    normalized.includes("secret") ||
    normalized.includes("cookie") ||
    normalized === "token"
  );
}

function validateHttpUrl(value: string, context: z.RefinementCtx, path: (string | number)[]): void {
  const url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    context.addIssue({ code: "custom", path, message: "endpoint URL must use HTTP(S)" });
  }
  if (url.username || url.password) {
    context.addIssue({ code: "custom", path, message: "endpoint URL must not contain userinfo" });
  }
  for (const key of url.searchParams.keys()) {
    if (isCredentialName(key)) {
      context.addIssue({
        code: "custom",
        path,
        message: "endpoint URL must not contain credential-like query parameters",
      });
    }
  }
}

const portableCitationUrlSchema = z.url().max(2048);

export const oortyPortableCitationSchema = z
  .strictObject({
    title: nonEmptyText(512),
    url: portableCitationUrlSchema,
  })
  .superRefine((citation, context) => validateHttpUrl(citation.url, context, ["url"]));

export const oortyPortableForkReferenceSchema = z.strictObject({
  conversationId: uuidSchema,
  messageId: uuidSchema,
});

export const oortyPortableChatMessageSchema = z.strictObject({
  messageId: uuidSchema,
  conversationId: uuidSchema,
  sequence: z.number().int().nonnegative(),
  role: z.enum(["user", "assistant", "system"]),
  text: boundedText(OORTY_DEVICE_MIGRATION_LIMITS.maxMessageTextBytes),
  createdAt: timestampSchema,
  providerLabel: nonEmptyText(128).optional(),
  modelLabel: nonEmptyText(256).optional(),
  citations: z
    .array(oortyPortableCitationSchema)
    .max(OORTY_DEVICE_MIGRATION_LIMITS.maxCitationsPerMessage)
    .optional(),
  reasoning: boundedText(OORTY_DEVICE_MIGRATION_LIMITS.maxReasoningBytes).optional(),
  forkedFrom: oortyPortableForkReferenceSchema.optional(),
});

export const oortyPortableChatProjectionSchema = z
  .strictObject({
    conversationId: uuidSchema,
    title: nonEmptyText(512),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    messages: z
      .array(oortyPortableChatMessageSchema)
      .min(1)
      .max(OORTY_DEVICE_MIGRATION_LIMITS.maxMessagesPerChat),
  })
  .superRefine((chat, context) => {
    addDuplicateIssues(
      chat.messages.map((message) => message.messageId),
      context,
      ["messages"],
    );
    chat.messages.forEach((message, index) => {
      if (message.conversationId !== chat.conversationId) {
        context.addIssue({
          code: "custom",
          path: ["messages", index, "conversationId"],
          message: "message conversation ID must match its chat",
        });
      }
      if (index > 0 && message.sequence <= chat.messages[index - 1]!.sequence) {
        context.addIssue({
          code: "custom",
          path: ["messages", index, "sequence"],
          message: "message sequence must increase in source order",
        });
      }
      if (
        message.forkedFrom?.conversationId === chat.conversationId &&
        message.forkedFrom.messageId === message.messageId
      ) {
        context.addIssue({
          code: "custom",
          path: ["messages", index, "forkedFrom"],
          message: "message cannot fork from itself",
        });
      }
    });
  });

const portablePromptSchema = z.strictObject({
  id: uuidSchema,
  name: nonEmptyText(256),
  content: boundedText(OORTY_DEVICE_MIGRATION_LIMITS.maxPromptBytes),
});

export const oortyPortableSettingsProjectionSchema = z.strictObject({
  theme: z.enum(["system", "light", "dark"]).optional(),
  locale: z
    .string()
    .min(2)
    .max(35)
    .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u)
    .optional(),
  prompts: z.array(portablePromptSchema).max(OORTY_DEVICE_MIGRATION_LIMITS.maxPrompts).optional(),
  generationDefaults: z
    .strictObject({
      temperature: z.number().min(0).max(2).optional(),
      topP: z.number().min(0).max(1).optional(),
      maxOutputTokens: z.number().int().positive().max(1_000_000).optional(),
    })
    .optional(),
  displayPreferences: z
    .strictObject({
      density: z.enum(["comfortable", "compact"]).optional(),
      showTimestamps: z.boolean().optional(),
      showReasoning: z.boolean().optional(),
    })
    .optional(),
  historyPreferences: z
    .strictObject({
      retentionDays: z.union([z.literal("all"), z.number().int().min(1).max(3650)]).optional(),
      maxConversations: z.number().int().positive().max(100_000).optional(),
    })
    .optional(),
  featureFlags: z
    .strictObject({
      streamingResponses: z.boolean().optional(),
      showReasoning: z.boolean().optional(),
      showTokenUsage: z.boolean().optional(),
      reducedMotion: z.boolean().optional(),
    })
    .optional(),
});

const portableProviderModelSchema = z.strictObject({
  modelId: z.string().min(1).max(256),
  displayName: nonEmptyText(256).optional(),
  contextWindow: z.number().int().positive().max(100_000_000).optional(),
});
const portableProviderOptionValueSchema = z.union([
  z.string().max(2048),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

export const oortyPortableProviderProjectionSchema = z
  .strictObject({
    providerId: providerIdSchema,
    displayName: nonEmptyText(256),
    endpointUrl: z.url().max(2048),
    enabled: z.boolean(),
    models: z
      .array(portableProviderModelSchema)
      .max(OORTY_DEVICE_MIGRATION_LIMITS.maxModelsPerProvider),
    nonSecretOptions: z
      .record(z.string().min(1).max(64), portableProviderOptionValueSchema)
      .refine((options) => Object.keys(options).length <= 64, "too many provider options")
      .optional(),
  })
  .superRefine((provider, context) => {
    validateHttpUrl(provider.endpointUrl, context, ["endpointUrl"]);
    // 自由文本无法可靠识别值里的凭据，因此边界同时拒绝常见敏感键和 headers。
    for (const key of Object.keys(provider.nonSecretOptions ?? {})) {
      if (isCredentialName(key)) {
        context.addIssue({
          code: "custom",
          path: ["nonSecretOptions", key],
          message: "credential-like provider options are not portable",
        });
      }
    }
  });

export const oortyPortableProviderProjectionsSchema = z
  .array(oortyPortableProviderProjectionSchema)
  .max(OORTY_DEVICE_MIGRATION_LIMITS.maxProviders);

export type OortyPortableCitation = z.infer<typeof oortyPortableCitationSchema>;
export type OortyPortableForkReference = z.infer<typeof oortyPortableForkReferenceSchema>;
export type OortyPortableChatMessage = z.infer<typeof oortyPortableChatMessageSchema>;
export type OortyPortableChatProjection = z.infer<typeof oortyPortableChatProjectionSchema>;
export type OortyPortableSettingsProjection = z.infer<typeof oortyPortableSettingsProjectionSchema>;
export type OortyPortableProviderProjection = z.infer<typeof oortyPortableProviderProjectionSchema>;
export type OortyPortableProviderProjections = z.infer<
  typeof oortyPortableProviderProjectionsSchema
>;
