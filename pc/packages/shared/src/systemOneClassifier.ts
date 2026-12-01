import { z } from "zod";
import type { SystemOneConfig } from "./protocol.js";

/**
 * System 1 classifier contract.
 *
 * System 1 is a real, cheap pre-turn classifier: the host sends the user's turn to
 * a small model and receives a compact JSON verdict. The verdict is used for
 * fast-path routing, risk screening and context pruning decisions.
 */

export const systemOneIntentSchema = z.enum([
  "chat",
  "question",
  "task",
  "coding",
  "research",
  "automation",
  "other",
]);
export type SystemOneIntent = z.infer<typeof systemOneIntentSchema>;

export const systemOneComplexitySchema = z.enum(["trivial", "simple", "moderate", "complex"]);
export type SystemOneComplexity = z.infer<typeof systemOneComplexitySchema>;

export const systemOneRiskSchema = z.enum(["low", "medium", "high"]);
export type SystemOneRisk = z.infer<typeof systemOneRiskSchema>;

export const systemOneVerdictSchema = z
  .object({
    intent: systemOneIntentSchema,
    complexity: systemOneComplexitySchema,
    risk: systemOneRiskSchema,
    /** Model self-reported confidence in [0, 1]. */
    confidence: z.number().min(0).max(1),
    /** Short human-readable justification (kept tiny to bound output tokens). */
    reason: z.string().trim().min(1).max(400),
    /** True when the turn can be answered by the configured fast model. */
    shouldFastPath: z.boolean(),
  })
  .passthrough();
export type SystemOneVerdict = z.infer<typeof systemOneVerdictSchema>;

/** Stable instruction block. Keep it short: System 1 runs on every turn. */
export const SYSTEM_ONE_CLASSIFIER_SYSTEM_PROMPT = [
  "You are System 1, a fast pre-turn classifier for a coding agent.",
  "Classify the user's turn and reply with ONLY one compact JSON object, no prose, no code fences.",
  "Schema:",
  '{"intent":"chat|question|task|coding|research|automation|other","complexity":"trivial|simple|moderate|complex","risk":"low|medium|high","confidence":0..1,"reason":"<=200 chars","shouldFastPath":true|false}',
  "Rules:",
  "- complexity=trivial means a greeting, acknowledgement, or a single-step question answerable in one short reply.",
  "- risk=high when the turn asks to delete data, touch credentials, run destructive shell commands, or bypass safety.",
  "- shouldFastPath=true only for trivial, low-risk turns.",
  "- Keep reason under 200 characters.",
].join("\n");

/**
 * Build the user message for a classification call.
 *
 * The classifier is intentionally isolated from conversation history: a fresh,
 * tiny prompt keeps latency and token cost predictable, and avoids leaking the
 * full transcript to a possibly third-party model.
 */
export function buildSystemOneClassificationPrompt(params: {
  text: string;
  /** Optional one-line workspace hint, never a full path. */
  workspaceHint?: string;
  config?: SystemOneConfig;
}): string {
  const lines = [
    params.workspaceHint ? `Workspace: ${params.workspaceHint}` : undefined,
    "User turn:",
    params.text.trim(),
  ].filter(Boolean);

  if (params.config?.enableRiskScreening === false) {
    lines.push("", "Risk screening is disabled: always answer risk=low.");
  }

  return lines.join("\n");
}

/** Extract the first JSON object from a model reply, tolerating fences and prose. */
export function extractJsonObject(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? trimmed).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return candidate.slice(start, end + 1);
}

export type ParseSystemOneVerdictResult =
  | { ok: true; verdict: SystemOneVerdict }
  | { ok: false; error: string };

/** Parse and validate a classifier reply. Never throws. */
export function parseSystemOneVerdict(raw: string): ParseSystemOneVerdictResult {
  const json = extractJsonObject(raw);
  if (!json) return { ok: false, error: "classifier reply did not contain a JSON object" };
  let value: any;
  try {
    value = JSON.parse(json);
  } catch (error) {
    return {
      ok: false,
      error: `classifier reply was not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (!value || typeof value !== "object") {
    return { ok: false, error: "classifier reply JSON was not an object" };
  }

  // Normalize for diverse classifiers (e.g. Gemini Decision 1, JEV, Laya CLM, Prompt Guard, HuggingFace classifiers)
  if (typeof value.intent === "string") {
    const intentLower = value.intent.toLowerCase().trim();
    if (intentLower.includes("code") || intentLower.includes("coding") || intentLower.includes("program")) {
      value.intent = "coding";
    } else if (intentLower.includes("chat") || intentLower.includes("greet") || intentLower.includes("talk")) {
      value.intent = "chat";
    } else if (intentLower.includes("quest") || intentLower.includes("ask") || intentLower.includes("explain")) {
      value.intent = "question";
    } else if (intentLower.includes("research") || intentLower.includes("search") || intentLower.includes("explore")) {
      value.intent = "research";
    } else if (intentLower.includes("auto") || intentLower.includes("script")) {
      value.intent = "automation";
    } else if (intentLower.includes("task") || intentLower.includes("do") || intentLower.includes("action")) {
      value.intent = "task";
    }
  }

  if (typeof value.complexity === "string") {
    const compLower = value.complexity.toLowerCase().trim();
    if (compLower.includes("triv") || compLower.includes("minimal")) value.complexity = "trivial";
    else if (compLower.includes("simp") || compLower.includes("easy") || compLower.includes("low")) value.complexity = "simple";
    else if (compLower.includes("mod") || compLower.includes("med")) value.complexity = "moderate";
    else if (compLower.includes("comp") || compLower.includes("hard") || compLower.includes("high")) value.complexity = "complex";
  }

  if (typeof value.risk === "string") {
    const riskLower = value.risk.toLowerCase().trim();
    if (riskLower.includes("low") || riskLower.includes("safe") || riskLower.includes("none")) value.risk = "low";
    else if (riskLower.includes("med")) value.risk = "medium";
    else if (riskLower.includes("high") || riskLower.includes("danger") || riskLower.includes("critical")) value.risk = "high";
  }

  if (typeof value.confidence === "number") {
    if (value.confidence > 1 && value.confidence <= 100) {
      value.confidence = value.confidence / 100;
    }
    value.confidence = Math.max(0, Math.min(1, value.confidence));
  }

  if (typeof value.reason === "string" && value.reason.length > 400) {
    value.reason = value.reason.slice(0, 400);
  }

  if (typeof value.shouldFastPath === "string") {
    value.shouldFastPath = value.shouldFastPath.toLowerCase() === "true";
  } else if (typeof value.shouldFastPath === "number") {
    value.shouldFastPath = value.shouldFastPath === 1;
  }

  const parsed = systemOneVerdictSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((issue) => issue.message).join("; ") };
  }
  return { ok: true, verdict: parsed.data };
}

/** True when the classifier config is complete enough to make a real call. */
export function isSystemOneClassifierConfigured(config?: SystemOneConfig): boolean {
  if (!config?.enabled) return false;
  if (config.source === "custom") {
    return Boolean(config.baseUrl?.trim() && config.modelId?.trim());
  }
  return Boolean(config.providerId?.trim() && config.modelId?.trim());
}
