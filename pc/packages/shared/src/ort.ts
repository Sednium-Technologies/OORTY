/**
 * @file packages/shared/src/ort.ts
 * Authoritative Type Definitions and Zod Schemas for Ort (Singular Companion)
 * and Oorts (Plural Swarm) Execution Engine.
 *
 * Implements Sednium Sovereign Design tokens (#EC5E27 Orange, #FDFBF7 Milk,
 * #0F0F10 Dark Canvas, #18181B Dark Surface) and full lifecycle state machines.
 */

import { z } from "zod";

// -----------------------------------------------------------------------------
// ORT (SINGULAR COMPANION) ENUMS & SCHEMAS
// -----------------------------------------------------------------------------

export const ortAuraStyleSchema = z.enum([
  // Canonical Sednium v4.1 Tokens
  "subtle_pulse",
  "phosphor_glow",
  "amber_calm",
  "monochrome",
  // Backwards compatibility tokens
  "pulse",
  "starlight",
  "cosmic",
  "neon",
  "pastel",
  "firefly",
]);
export type AuraStyle = z.infer<typeof ortAuraStyleSchema>;
export type OrtAuraStyle = AuraStyle;

export const ortEyeStyleSchema = z.enum([
  // Canonical Sednium v4.1 Tokens
  "attentive",
  "reflective",
  "analytical",
  "dormant",
  // Backwards compatibility tokens
  "curious",
  "sleepy",
  "joyful",
  "sparkle",
  "zen",
  "mischief",
]);
export type EyeStyle = z.infer<typeof ortEyeStyleSchema>;
export type OrtEyeStyle = EyeStyle;

export const ortAccessorySchema = z.enum([
  "none",
  "antenna",
  "halo",
  "leaf",
  "headphones",
  "glasses",
  "stars",
]);
export type OrtAccessory = z.infer<typeof ortAccessorySchema>;

export const ortCompanionVoicePresetSchema = z.enum([
  // Canonical Sednium v4.1 Presets
  "editorial_calm",
  "concise_engineer",
  "reflective_whisper",
  // Backwards compatibility presets
  "gentle",
  "cheerful",
  "calm",
  "curious",
  "whisper",
]);
export type CompanionVoicePreset = z.infer<typeof ortCompanionVoicePresetSchema>;
export type OrtVoicePreset = CompanionVoicePreset;

export const DEFAULT_ORT_APPEARANCE = {
  primaryColor: "#EC5E27",   // Sednium Orange
  secondaryColor: "#FDFBF7", // Milk White
  canvasColor: "#0F0F10",    // Obsidian Dark Canvas Base
  surfaceColor: "#18181B",   // Card Surface
  auraStyle: "subtle_pulse" as const,
  eyeStyle: "attentive" as const,
  hairlineBorder: true,
  accessory: "none" as const,
};

export const ortAppearanceSchema = z.object({
  primaryColor: z.string().default(DEFAULT_ORT_APPEARANCE.primaryColor),
  secondaryColor: z.string().default(DEFAULT_ORT_APPEARANCE.secondaryColor),
  canvasColor: z.string().default(DEFAULT_ORT_APPEARANCE.canvasColor),
  surfaceColor: z.string().default(DEFAULT_ORT_APPEARANCE.surfaceColor),
  auraStyle: ortAuraStyleSchema.default(DEFAULT_ORT_APPEARANCE.auraStyle),
  eyeStyle: ortEyeStyleSchema.default(DEFAULT_ORT_APPEARANCE.eyeStyle),
  hairlineBorder: z.boolean().default(DEFAULT_ORT_APPEARANCE.hairlineBorder),
  accessory: ortAccessorySchema.default(DEFAULT_ORT_APPEARANCE.accessory),
});
export type OrtAppearance = z.infer<typeof ortAppearanceSchema>;

export const DEFAULT_ORT_VOICE = {
  pitch: 1.0,
  speed: 1.0,
  preset: "editorial_calm" as const,
};

export const ortVoiceConfigSchema = z.object({
  pitch: z.number().min(0.5).max(2.0).default(DEFAULT_ORT_VOICE.pitch),
  speed: z.number().min(0.5).max(2.0).default(DEFAULT_ORT_VOICE.speed),
  preset: ortCompanionVoicePresetSchema.default(DEFAULT_ORT_VOICE.preset),
});
export type OrtVoiceConfig = z.infer<typeof ortVoiceConfigSchema>;
export type OrtVoice = OrtVoiceConfig;

export const DEFAULT_ORT_PERSONA = {
  name: "Ort",
  title: "Chief of Staff",
  customPrompt:
    "You are Ort, a calm, deslopped, highly capable systems companion and digital Chief of Staff.",
  warmth: 0.6,
  rigor: 0.95,
  verbosity: 0.4,
  humor: 0.4,
  chattiness: 0.4,
};

export const ortPersonaSchema = z.object({
  name: z.string().min(1).max(64).default(DEFAULT_ORT_PERSONA.name),
  title: z.string().max(64).default(DEFAULT_ORT_PERSONA.title),
  customPrompt: z.string().max(4096).default(DEFAULT_ORT_PERSONA.customPrompt),
  warmth: z.number().min(0).max(1).default(DEFAULT_ORT_PERSONA.warmth),
  rigor: z.number().min(0).max(1).default(DEFAULT_ORT_PERSONA.rigor),
  verbosity: z.number().min(0).max(1).default(DEFAULT_ORT_PERSONA.verbosity),
  humor: z.number().min(0).max(1).default(DEFAULT_ORT_PERSONA.humor),
  chattiness: z.number().min(0).max(1).default(DEFAULT_ORT_PERSONA.chattiness),
});
export type OrtPersona = z.infer<typeof ortPersonaSchema>;

export const DEFAULT_ORT_MODEL = {
  provider: "local_gguf",
  modelId: "qwen2.5-coder-7b",
  isVisionCapable: false,
  allowDesktopAutomation: false,
  temperature: 0.2,
};

export const ortModelSelectionSchema = z.object({
  provider: z.string().default(DEFAULT_ORT_MODEL.provider),
  modelId: z.string().default(DEFAULT_ORT_MODEL.modelId),
  isVisionCapable: z.boolean().default(DEFAULT_ORT_MODEL.isVisionCapable),
  allowDesktopAutomation: z.boolean().default(DEFAULT_ORT_MODEL.allowDesktopAutomation),
  temperature: z.number().min(0).max(2).default(DEFAULT_ORT_MODEL.temperature),
});
export type OrtModelSelection = z.infer<typeof ortModelSelectionSchema>;
export type OrtModelConfig = OrtModelSelection;

export const DEFAULT_ORT_MEMORY = {
  enableAifPersistence: true,
  enableRagMemory: true,
  vaultTag: "oorty_vault",
  coreRingWeightThreshold: 0.70,
};

export const ortMemoryConfigSchema = z.object({
  enableAifPersistence: z.boolean().default(DEFAULT_ORT_MEMORY.enableAifPersistence),
  enableRagMemory: z.boolean().default(DEFAULT_ORT_MEMORY.enableRagMemory),
  vaultTag: z.string().default(DEFAULT_ORT_MEMORY.vaultTag),
  coreRingWeightThreshold: z.number().min(0).max(1).default(DEFAULT_ORT_MEMORY.coreRingWeightThreshold),
});
export type OrtMemoryConfig = z.infer<typeof ortMemoryConfigSchema>;

export const ortConfigSchema = z.object({
  id: z.string().default("ort_default"),
  version: z.string().default("4.1.0"),
  appearance: ortAppearanceSchema.default(DEFAULT_ORT_APPEARANCE),
  voice: ortVoiceConfigSchema.default(DEFAULT_ORT_VOICE),
  persona: ortPersonaSchema.default(DEFAULT_ORT_PERSONA),
  model: ortModelSelectionSchema.default(DEFAULT_ORT_MODEL),
  memory: ortMemoryConfigSchema.default(DEFAULT_ORT_MEMORY),
  updatedAt: z.number().default(() => Date.now()),
});
export type OrtConfig = z.infer<typeof ortConfigSchema>;

export const ortMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "ort", "system"]),
  content: z.string(),
  thoughtReflection: z.string().optional(),
  timestamp: z.number().default(() => Date.now()),
  swarmForkId: z.string().optional(),
  aifBlockId: z.string().optional(),
});
export type OrtMessage = z.infer<typeof ortMessageSchema>;

export const ortReminderPrioritySchema = z.enum(["low", "medium", "high", "critical"]);
export type OrtReminderPriority = z.infer<typeof ortReminderPrioritySchema>;

export const ortReminderSchema = z.object({
  id: z.string(),
  title: z.string().min(1).max(1024).default(""),
  description: z.string().max(2048).default(""),
  triggerTimestamp: z.number().default(() => Date.now()),
  isCompleted: z.boolean().default(false),
  linkedProject: z.string().optional(),
  priority: ortReminderPrioritySchema.default("medium"),
  // Legacy backwards-compatibility aliases
  text: z.string().optional(),
  triggerAt: z.number().optional(),
  channel: z.enum(["mobile", "pc", "both"]).default("both"),
  completed: z.boolean().optional(),
  createdAt: z.number().default(() => Date.now()),
}).transform((val) => {
  // Normalize legacy fields to canonical schema
  const title = val.title || val.text || "Untitled Reminder";
  const triggerTimestamp = val.triggerTimestamp || val.triggerAt || Date.now();
  const isCompleted = val.isCompleted ?? val.completed ?? false;
  return {
    ...val,
    title,
    text: val.text ?? title,
    triggerTimestamp,
    triggerAt: val.triggerAt ?? triggerTimestamp,
    isCompleted,
    completed: isCompleted,
  };
});
export type OrtReminder = z.infer<typeof ortReminderSchema>;

// -----------------------------------------------------------------------------
// OORTS (PLURAL SWARM) ENUMS & SCHEMAS
// -----------------------------------------------------------------------------

export const oortsRoleSchema = z.enum([
  "explorer",
  "architect",
  "coder",
  "auditor",
  "coordinator",
]);
export type OortsRole = z.infer<typeof oortsRoleSchema>;

export const missionCardStateSchema = z.enum([
  "ready",
  "working",
  "needs_you",
  "review",
  "verified",
  "failed",
  "cancelled",
]);
export type MissionCardState = z.infer<typeof missionCardStateSchema>;

export const riskLevelSchema = z.enum([
  "read_only",
  "low",
  "medium",
  "high",
  "critical",
]);
export type RiskLevel = z.infer<typeof riskLevelSchema>;

export const verificationReceiptSchema = z.object({
  taskId: z.string(),
  command: z.string(),
  exitCode: z.number(),
  durationMs: z.number(),
  stdoutDigest: z.string(),
  timestamp: z.number().default(() => Date.now()),
  verifiedBy: z.string(),
  status: z.enum(["verified", "failed"]),
});
export type VerificationReceipt = z.infer<typeof verificationReceiptSchema>;

export const permissionRequestStatusSchema = z.enum([
  "pending",
  "allowed_once",
  "allowed_session",
  "denied",
]);
export type PermissionRequestStatus = z.infer<typeof permissionRequestStatusSchema>;

export const permissionRequestSchema = z.object({
  requestId: z.string(),
  taskId: z.string(),
  agentId: z.string(),
  toolName: z.string(),
  parameters: z.record(z.string(), z.unknown()).default({}),
  riskLevel: riskLevelSchema.default("medium"),
  justification: z.string().default(""),
  timestamp: z.number().default(() => Date.now()),
  status: permissionRequestStatusSchema.default("pending"),
});
export type PermissionRequest = z.infer<typeof permissionRequestSchema>;

export const oortsMissionCardSchema = z.object({
  id: z.string(),
  swarmId: z.string(),
  title: z.string(),
  description: z.string().default(""),
  assignedRole: oortsRoleSchema,
  assignedAgentId: z.string().optional(),
  state: missionCardStateSchema.default("ready"),
  dependencies: z.array(z.string()).default([]),
  verificationCommand: z.string().default(""),
  receipt: verificationReceiptSchema.optional(),
  permissionRequests: z.array(permissionRequestSchema).default([]),
  turnCount: z.number().int().min(0).default(0),
  maxTurns: z.number().int().min(1).default(8),
  worktreePath: z.string().optional(),
  createdAt: z.number().default(() => Date.now()),
  updatedAt: z.number().default(() => Date.now()),
});
export type OortsMissionCard = z.infer<typeof oortsMissionCardSchema>;

export const swarmManifestTopologySchema = z.enum([
  "supervised_isolation",
  "competitive_arena",
  "parallel_sweep",
]);
export type SwarmManifestTopology = z.infer<typeof swarmManifestTopologySchema>;

export const swarmManifestSchema = z.object({
  swarmId: z.string(),
  parentConversationId: z.string(),
  goal: z.string(),
  topology: swarmManifestTopologySchema.default("supervised_isolation"),
  cards: z.array(oortsMissionCardSchema).default([]),
  globalTurnBudget: z.number().int().min(2).default(32),
  watchdogTimeoutSeconds: z.number().int().min(10).default(300),
  createdAt: z.number().default(() => Date.now()),
});
export type SwarmManifest = z.infer<typeof swarmManifestSchema>;

// -----------------------------------------------------------------------------
// HELPER CONSTRUCTORS & MIGRATION PIPELINE
// -----------------------------------------------------------------------------

export function createDefaultOrtConfig(): OrtConfig {
  return ortConfigSchema.parse({});
}

/**
 * Deterministic Migration Pipeline from Legacy v3.x to Sednium v4.1 OrtConfig
 * (Blueprint Section 5.3)
 */
export function migrateOrtConfig(rawJson: Record<string, unknown>): OrtConfig {
  const version = typeof rawJson.version === "string" ? rawJson.version : "3.0.0";

  // Return directly if already at v4.1 schema with required sub-objects
  if (version === "4.1.0" && rawJson.appearance && rawJson.persona && rawJson.memory) {
    try {
      return ortConfigSchema.parse(rawJson);
    } catch {
      // Fall through to migration if parse fails
    }
  }

  const legacy = rawJson;

  // 1. AuraStyle Token Migration
  let mappedAura: AuraStyle = "subtle_pulse";
  const legacyAura = (legacy.auraStyle ?? (legacy.appearance as Record<string, unknown> | undefined)?.auraStyle) as string | undefined;
  if (legacyAura === "phosphor_glow" || legacyAura === "amber_calm" || legacyAura === "monochrome") {
    mappedAura = legacyAura;
  } else if (legacyAura === "neon" || legacyAura === "neon_pulse" || legacyAura === "cyber") {
    mappedAura = "phosphor_glow";
  } else {
    // Legacy "cosmic", "aurora", "pulse", or missing defaults to Sednium subtle_pulse
    mappedAura = "subtle_pulse";
  }

  // 2. Personality Deslopping: Convert humor/chattiness into rigor/warmth/verbosity
  const legacyPersona = (legacy.persona as Record<string, unknown> | undefined) ?? {};
  const rawHumor = typeof legacyPersona.humor === "number" ? legacyPersona.humor : (typeof legacy.humor === "number" ? legacy.humor : 0.6);
  const rawChattiness = typeof legacyPersona.chattiness === "number" ? legacyPersona.chattiness : (typeof legacy.chattiness === "number" ? legacy.chattiness : 0.5);

  const warmth = Math.max(0.0, Math.min(1.0, rawHumor));
  const verbosity = Math.max(0.1, Math.min(0.6, rawChattiness));
  const rigor = 0.95; // Default high rigor for v4.1

  // 3. Assemble Grounded v4.1 Canonical Schema
  return {
    id: typeof legacy.id === "string" ? legacy.id : "ort_default",
    version: "4.1.0",
    appearance: {
      primaryColor: "#EC5E27",   // Sednium Orange (replaces legacy violet)
      secondaryColor: "#FDFBF7", // Milk White (replaces legacy sky blue)
      canvasColor: "#0F0F10",    // Dark Canvas Base
      surfaceColor: "#18181B",   // Card Surface
      auraStyle: mappedAura,
      eyeStyle: "attentive",
      hairlineBorder: true,
      accessory: "none",
    },
    voice: {
      pitch: 1.0,
      speed: 1.0,
      preset: "editorial_calm",
    },
    persona: {
      name: typeof legacyPersona.name === "string" ? legacyPersona.name : "Ort",
      title: "Chief of Staff",
      customPrompt: typeof legacyPersona.customPrompt === "string" ? legacyPersona.customPrompt : "",
      warmth,
      rigor,
      verbosity,
      humor: warmth,
      chattiness: verbosity,
    },
    model: {
      provider: "local_gguf",
      modelId: "qwen2.5-coder-7b",
      isVisionCapable: false,
      allowDesktopAutomation: false,
      temperature: 0.2,
    },
    memory: {
      enableAifPersistence: true,
      enableRagMemory: true,
      vaultTag: "oorty_vault",
      coreRingWeightThreshold: 0.70,
    },
    updatedAt: Date.now(),
  };
}
