import type { PocketServerConfig, SystemOneConfig } from "./protocol.js";

/**
 * Role description for the local companion (Oorty Pocket Server / Laya Partner).
 * This is NOT the System 1 classifier; it describes what the companion endpoint is for.
 */
export function resolveSystemOneRoleDescription(
  config: Pick<PocketServerConfig, "partnerRole" | "modelName">,
): string {
  if (
    config.partnerRole === "needle3_toolcalling" ||
    config.modelName.toLowerCase().includes("needle")
  ) {
    return "specialized agentic tool-calling, function argument schema validation, and tool dispatch powered by Cactus Compute";
  }
  if (
    config.partnerRole === "embedding_gemma2" ||
    config.modelName.toLowerCase().includes("gemma") ||
    config.modelName.toLowerCase().includes("embed")
  ) {
    return "dense text embeddings, vector similarity search, and semantic RAG retrieval";
  }
  if (
    config.partnerRole === "laya_system1" ||
    config.modelName.toLowerCase().includes("laya")
  ) {
    return "fast judgment, candidate evaluation, and assigning confidence percentages/probabilities to options or actions proposed by the primary model (non-autoregressive evaluator)";
  }
  return "local model offloading, low-latency background classification, and auxiliary companion computation";
}

/** Prompt contribution for the phone-hosted / local companion endpoint. */
export function buildPocketServerPromptContribution(config?: PocketServerConfig): string {
  if (!config || !config.enabled) {
    return "";
  }

  const endpoint = config.endpointUrl || "http://localhost:8000";
  const model = config.modelName || "laya-multilingual-fp16";
  const roleDescription = resolveSystemOneRoleDescription(config);

  return (
    `\n\n[Local Server / Laya Partner Active]:\n` +
    `A companion server (Laya Partner) is enabled and listening at ${endpoint} running '${model}'.\n` +
    `Companion capabilities: ${roleDescription}.\n` +
    `Be aware that this local companion handles these tasks and coordinate your tool use and execution decisions accordingly.`
  );
}

/**
 * Prompt contribution for the System 1 classifier.
 *
 * System 1 is a real pre-turn classifier: the host calls a cheap model with the
 * user's turn and receives a structured JSON verdict. This contribution only tells
 * the primary model what that screening layer is doing, so it can trust the
 * fast-path routing decision instead of re-deriving it.
 */
export function buildSystemOnePromptContribution(config?: SystemOneConfig): string {
  if (!config || !config.enabled) {
    return "";
  }

  const classifierModel =
    config.modelId?.trim() || config.providerId?.trim() || "the configured classifier model";
  const responsibilities: string[] = [];
  if (config.enableRiskScreening !== false) responsibilities.push("risk screening");
  if (config.enableLogPruning !== false) responsibilities.push("context pruning");
  if (config.enableFastPathRouting) responsibilities.push("fast-path routing for trivial turns");
  if (responsibilities.length === 0) return "";

  return (
    `\n\n[System 1 Classifier Active]:\n` +
    `A lightweight classifier ('${classifierModel}') screens each turn before the primary model runs.\n` +
    `System 1 responsibilities: ${responsibilities.join(", ")}.\n` +
    `Do not duplicate its screening work; trust its fast-path routing decisions and keep responses focused on execution.`
  );
}

/** Combined prompt contribution for both companion capabilities. */
export function buildCompanionPromptContribution(
  systemOne?: SystemOneConfig,
  pocketServer?: PocketServerConfig,
): string {
  return [buildSystemOnePromptContribution(systemOne), buildPocketServerPromptContribution(pocketServer)]
    .filter(Boolean)
    .join("");
}
