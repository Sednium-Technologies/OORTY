export type ModelReasoningCapability = "light" | "standard" | "deep";

export interface ModelCapabilityInput {
  readonly providerId?: string;
  readonly modelId: string;
  readonly contextWindow?: number;
  readonly supportsImage?: boolean;
  readonly supportsVideo?: boolean;
  readonly supportsAudio?: boolean;
  readonly supportsPdf?: boolean;
  readonly supportsToolCall?: boolean;
  readonly reasoningLevels?: readonly string[];
}

export interface ModelCapabilityProfile {
  readonly reasoning: ModelReasoningCapability;
  readonly coding: boolean;
  readonly longContext: boolean;
  readonly vision: boolean;
  readonly multimodal: boolean;
  readonly fast: boolean;
  readonly supportsTools: boolean;
  readonly contextWindow?: number;
  readonly labels: readonly string[];
}

const CODING_PATTERN = /(?:^|[-_/])(code|coder|codestral|devstral)(?:$|[-_/])|qwen.*coder/u;
const DEEP_REASONING_PATTERN =
  /(?:^|[-_/])(o3|o4|o5|r1|reasoner|thinking|qwq|deepseek-r)(?:$|[-_/])/u;
const STANDARD_REASONING_PATTERN = /(?:^|[-_/])(o1)(?:$|[-_/])/u;
const FAST_PATTERN = /(?:^|[-_/])(flash|mini|nano|haiku|lite|turbo|small)(?:$|[-_/])/u;

function hasHighReasoningLevel(levels: readonly string[] | undefined): boolean {
  return (levels ?? []).some((level) => {
    const normalized = level.trim().toLowerCase();
    return normalized === "high" || normalized === "xhigh" || normalized === "max";
  });
}

function deriveReasoning(input: ModelCapabilityInput): ModelReasoningCapability {
  const id = input.modelId.toLowerCase();
  if (hasHighReasoningLevel(input.reasoningLevels) || DEEP_REASONING_PATTERN.test(id)) {
    return "deep";
  }
  if ((input.reasoningLevels?.length ?? 0) > 0 || STANDARD_REASONING_PATTERN.test(id)) {
    return "standard";
  }
  return "light";
}

/**
 * Derive a coarse capability profile from registry facts and model-id heuristics.
 * This is intentionally qualitative: no benchmark scores, price, or invented rankings.
 */
export function deriveModelCapabilities(input: ModelCapabilityInput): ModelCapabilityProfile {
  const id = input.modelId.toLowerCase();
  const reasoning = deriveReasoning(input);
  const longContext = (input.contextWindow ?? 0) >= 200_000;
  const vision = input.supportsImage === true;
  const multimodal =
    vision ||
    input.supportsVideo === true ||
    input.supportsAudio === true ||
    input.supportsPdf === true;
  const coding = CODING_PATTERN.test(id);
  const fast = FAST_PATTERN.test(id) || (reasoning === "light" && !coding && !longContext);
  const supportsTools = input.supportsToolCall !== false;
  const labels = [
    reasoning === "deep" ? "deep reasoning" : reasoning === "standard" ? "balanced" : "fast",
    ...(coding ? ["coding"] : []),
    ...(longContext ? ["long context"] : []),
    ...(vision ? ["vision"] : []),
    ...(multimodal && !vision ? ["multimodal"] : []),
    ...(fast && reasoning !== "light" ? ["fast"] : []),
  ];

  return {
    reasoning,
    coding,
    longContext,
    vision,
    multimodal,
    fast,
    supportsTools,
    ...(input.contextWindow === undefined ? {} : { contextWindow: input.contextWindow }),
    labels,
  };
}

export function formatModelCapabilitySummary(profile: ModelCapabilityProfile): string {
  return profile.labels.length > 0 ? profile.labels.join(", ") : "general";
}
