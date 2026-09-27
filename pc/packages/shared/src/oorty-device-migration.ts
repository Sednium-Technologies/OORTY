import { z } from "zod";
import {
  OORTY_DEVICE_MIGRATION_LIMITS,
  OORTY_DEVICE_MIGRATION_NON_SECRET_SECTION_IDS,
  OORTY_DEVICE_MIGRATION_PROTOCOL,
  OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION,
  OORTY_DEVICE_MIGRATION_SECTION_KINDS,
  OORTY_DEVICE_MIGRATION_TRANSFERABLE_SECTION_IDS,
} from "./oorty-device-migration-common.js";

export * from "./oorty-device-migration-common.js";
export * from "./oorty-device-migration-projections.js";
export {
  canonicalizeOortyDeviceMigrationJson,
  hashOortyDeviceMigrationJson,
} from "./oorty-device-migration-canonical.js";

const uuidSchema = z.uuid();
const timestampSchema = z.string().datetime();
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const deviceIdSchema = z.string().min(1).max(128);
const recordIdSchema = z.string().min(1).max(256);
const providerIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u);
const sectionKindSchema = z.enum(OORTY_DEVICE_MIGRATION_SECTION_KINDS);
const nonSecretSectionIdSchema = z.enum(OORTY_DEVICE_MIGRATION_NON_SECRET_SECTION_IDS);
const transferableSectionIdSchema = z.enum(OORTY_DEVICE_MIGRATION_TRANSFERABLE_SECTION_IDS);
const directionSchema = z.enum(["pc-to-android", "android-to-pc"]);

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

export const oortyEncryptedSectionChunkSchema = z.strictObject({
  protocol: z.literal(OORTY_DEVICE_MIGRATION_PROTOCOL),
  protocolVersion: z.literal(OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION),
  transferId: z.uuid(),
  direction: z.enum(["pc-to-android", "android-to-pc"]),
  type: z.literal("encrypted-section-chunk"),
  sectionId: transferableSectionIdSchema,
  chunkIndex: z.number().int().nonnegative(),
  chunkCount: z.number().int().positive(),
  nonce: z.string().min(1).max(256),
  ciphertext: z.string().min(1).max(2_000_000),
});

export type OortyEncryptedSectionChunk = z.infer<typeof oortyEncryptedSectionChunkSchema>;

export const oortyPortableSecretSectionSchema = z.strictObject({
  apiKeys: z.record(providerIdSchema, z.string().min(1)),
});
export type OortyPortableSecretSection = z.infer<typeof oortyPortableSecretSectionSchema>;

export const oortyDeviceMigrationSectionDescriptorSchema = z.strictObject({
  sectionId: transferableSectionIdSchema,
  recordCount: z
    .number()
    .int()
    .nonnegative()
    .max(OORTY_DEVICE_MIGRATION_LIMITS.maxRecordsPerSection),
  plaintextBytes: z
    .number()
    .int()
    .nonnegative()
    .max(OORTY_DEVICE_MIGRATION_LIMITS.maxPlaintextBytesPerSection),
  sha256: sha256Schema,
});

const migrationExclusionsSchema = z.strictObject({
  rawPersistence: z.literal(true),
  workspacePaths: z.literal(true),
  oauthSessions: z.literal(true),
  mcpPluginSecrets: z.literal(true),
  localFilesAndUris: z.literal(true),
  runtimeState: z.literal(true),
});
const migrationConflictPolicySchema = z.strictObject({
  chats: z.literal("stable-id-merge"),
  settings: z.literal("field-level-merge"),
  secrets: z.literal("destination-wins"),
});

export const oortyDeviceMigrationManifestSchema = z
  .strictObject({
    protocol: z.literal(OORTY_DEVICE_MIGRATION_PROTOCOL),
    protocolVersion: z.literal(OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION),
    transferId: uuidSchema,
    direction: directionSchema,
    source: z.strictObject({ deviceId: deviceIdSchema, appVersion: nonEmptyText(64) }),
    target: z.strictObject({ deviceId: deviceIdSchema, appVersion: nonEmptyText(64) }),
    createdAt: timestampSchema,
    sections: z
      .array(oortyDeviceMigrationSectionDescriptorSchema)
      .min(1)
      .max(OORTY_DEVICE_MIGRATION_LIMITS.maxTransferableSections),
    exclusions: migrationExclusionsSchema,
    conflictPolicy: migrationConflictPolicySchema,
  })
  .superRefine((manifest, context) => {
    addDuplicateIssues(
      manifest.sections.map((section) => section.sectionId),
      context,
      ["sections"],
    );
  });

const apiKeyConsentSchema = z
  .strictObject({
    status: z.enum(["not-requested", "granted"]),
    providerIds: z
      .array(providerIdSchema)
      .max(OORTY_DEVICE_MIGRATION_LIMITS.maxApiKeyConsentProviders),
    grantedAt: timestampSchema.optional(),
  })
  .superRefine((consent, context) => {
    addDuplicateIssues(consent.providerIds, context, ["providerIds"]);
    if (consent.status === "granted" && (consent.providerIds.length === 0 || !consent.grantedAt)) {
      context.addIssue({
        code: "custom",
        path: ["apiKeys"],
        message: "granted API keys require provider scope and a timestamp",
      });
    }
    if (
      consent.status === "not-requested" &&
      (consent.providerIds.length > 0 || consent.grantedAt)
    ) {
      context.addIssue({
        code: "custom",
        path: ["apiKeys"],
        message: "not-requested API keys must not carry grant metadata",
      });
    }
  });

export const oortyDeviceMigrationConsentSchema = z
  .strictObject({
    protocol: z.literal(OORTY_DEVICE_MIGRATION_PROTOCOL),
    protocolVersion: z.literal(OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION),
    transferId: uuidSchema,
    sourceDeviceId: deviceIdSchema,
    targetDeviceId: deviceIdSchema,
    manifestSha256: sha256Schema,
    selectedSectionIds: z
      .array(nonSecretSectionIdSchema)
      .min(1)
      .max(OORTY_DEVICE_MIGRATION_LIMITS.maxTransferableSections - 1),
    apiKeys: apiKeyConsentSchema,
    grantedAt: timestampSchema,
    expiresAt: timestampSchema,
  })
  .superRefine((consent, context) => {
    addDuplicateIssues(consent.selectedSectionIds, context, ["selectedSectionIds"]);
    if (Date.parse(consent.expiresAt) <= Date.parse(consent.grantedAt)) {
      context.addIssue({
        code: "custom",
        path: ["expiresAt"],
        message: "expiry must follow grant",
      });
    }
  });

const conflictResolutionSchema = z.strictObject({
  status: z.enum(["pending", "destination-kept", "source-replaced", "conflict-copy-created"]),
  resolvedAt: timestampSchema.optional(),
  conflictRecordId: uuidSchema.optional(),
});

export const oortyDeviceMigrationConflictRecordSchema = z
  .strictObject({
    conflictId: uuidSchema,
    originDeviceId: deviceIdSchema,
    transferId: uuidSchema,
    sectionId: transferableSectionIdSchema,
    recordId: recordIdSchema,
    existingContentHash: sha256Schema,
    incomingContentHash: sha256Schema,
    detectedAt: timestampSchema,
    resolution: conflictResolutionSchema,
  })
  .superRefine((conflict, context) => {
    if (conflict.existingContentHash === conflict.incomingContentHash) {
      context.addIssue({
        code: "custom",
        path: ["incomingContentHash"],
        message: "hashes must differ",
      });
    }
    if (conflict.resolution.status === "pending" && conflict.resolution.resolvedAt) {
      context.addIssue({
        code: "custom",
        path: ["resolution", "resolvedAt"],
        message: "pending conflicts cannot be resolved",
      });
    }
    if (conflict.resolution.status !== "pending" && !conflict.resolution.resolvedAt) {
      context.addIssue({
        code: "custom",
        path: ["resolution", "resolvedAt"],
        message: "resolved conflicts require a timestamp",
      });
    }
    if (
      conflict.resolution.status === "conflict-copy-created" &&
      !conflict.resolution.conflictRecordId
    ) {
      context.addIssue({
        code: "custom",
        path: ["resolution", "conflictRecordId"],
        message: "conflict copy requires its record ID",
      });
    }
  });

export const oortyDeviceMigrationReceiptRecordSchema = z
  .strictObject({
    originDeviceId: deviceIdSchema,
    transferId: uuidSchema,
    sectionId: transferableSectionIdSchema,
    recordId: recordIdSchema,
    contentHash: sha256Schema,
    outcome: z.enum(["imported", "identical", "conflict-copy"]),
    committedAt: timestampSchema,
    conflictId: uuidSchema.optional(),
  })
  .superRefine((receipt, context) => {
    if (receipt.outcome === "conflict-copy" && !receipt.conflictId) {
      context.addIssue({
        code: "custom",
        path: ["conflictId"],
        message: "conflict-copy receipt requires a conflict ID",
      });
    }
    if (receipt.outcome !== "conflict-copy" && receipt.conflictId) {
      context.addIssue({
        code: "custom",
        path: ["conflictId"],
        message: "only conflict-copy receipts may include a conflict ID",
      });
    }
  });

export type OortyDeviceMigrationSectionKind = z.infer<typeof sectionKindSchema>;
export type OortyDeviceMigrationSectionId = z.infer<typeof transferableSectionIdSchema>;
export type OortyDeviceMigrationSectionDescriptor = z.infer<
  typeof oortyDeviceMigrationSectionDescriptorSchema
>;
export type OortyDeviceMigrationManifest = z.infer<typeof oortyDeviceMigrationManifestSchema>;
export type OortyDeviceMigrationConsent = z.infer<typeof oortyDeviceMigrationConsentSchema>;
export type OortyDeviceMigrationConflictRecord = z.infer<
  typeof oortyDeviceMigrationConflictRecordSchema
>;
export type OortyDeviceMigrationReceiptRecord = z.infer<
  typeof oortyDeviceMigrationReceiptRecordSchema
>;
