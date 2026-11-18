export const OORTY_DEVICE_MIGRATION_PROTOCOL = "oorty.device-migration" as const;
export const OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION = 1 as const;
export const OORTY_DEVICE_MIGRATION_SECTION_KINDS = [
  "manifest",
  "settings.nonSecret",
  "providers.nonSecret",
  "chats",
  "secrets.apiKeys",
  "blobs",
] as const;
export const OORTY_DEVICE_MIGRATION_NON_SECRET_SECTION_IDS = [
  "settings.nonSecret",
  "providers.nonSecret",
  "chats",
] as const;
export const OORTY_DEVICE_MIGRATION_TRANSFERABLE_SECTION_IDS = [
  ...OORTY_DEVICE_MIGRATION_NON_SECRET_SECTION_IDS,
  "secrets.apiKeys",
] as const;

export const OORTY_DEVICE_MIGRATION_LIMITS = {
  maxTransferableSections: 4,
  maxRecordsPerSection: 10_000,
  maxPlaintextBytesPerSection: 64 * 1024 * 1024,
  maxMessagesPerChat: 10_000,
  maxMessageTextBytes: 1024 * 1024,
  maxReasoningBytes: 256 * 1024,
  maxPrompts: 100,
  maxPromptBytes: 64 * 1024,
  maxProviders: 200,
  maxModelsPerProvider: 500,
  maxCitationsPerMessage: 32,
  maxApiKeyConsentProviders: 200,
} as const;
