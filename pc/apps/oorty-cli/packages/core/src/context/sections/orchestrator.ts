import type { ModelSelection } from "@oorty/contracts";
import { formatModelCapabilitySummary } from "@oorty/shared";
import type { ContextSection, OrchestratorModelProfile } from "../types.js";
import { estimateTokens } from "../utils.js";

function formatSelection(selection: ModelSelection): string {
  const reasoning = selection.options?.reasoningLevel;
  return `${selection.providerId}/${selection.modelId}${reasoning ? ` (${reasoning})` : ""}`;
}

function profileFor(
  selection: ModelSelection,
  profiles: readonly OrchestratorModelProfile[] | undefined,
): OrchestratorModelProfile | undefined {
  return profiles?.find(
    (entry) =>
      entry.selection.providerId === selection.providerId &&
      entry.selection.modelId === selection.modelId &&
      entry.selection.options?.reasoningLevel === selection.options?.reasoningLevel,
  );
}

export function buildOrchestratorSection(input: {
  leader: ModelSelection;
  maxConcurrency: number;
  profiles?: readonly OrchestratorModelProfile[];
  subagents: readonly ModelSelection[];
}): ContextSection {
  const rows = input.subagents.map((selection) => {
    const entry = profileFor(selection, input.profiles);
    const capability = entry ? formatModelCapabilitySummary(entry.profile) : "capability unknown";
    const availability = entry && !entry.available ? " (temporarily unavailable)" : "";
    const context = entry?.profile.contextWindow
      ? `${Math.round(entry.profile.contextWindow / 1000)}k`
      : "unknown";
    return `| \`${formatSelection(selection)}\` | ${capability}${availability} | ${context} |`;
  });
  const pool =
    rows.length > 0
      ? ["| Model | Strengths | Context |", "| --- | --- | --- |", ...rows].join("\n")
      : "_No subagent pool is configured. Do the work yourself._";

  const content = [
    "# Orchestrator Mode",
    "",
    `You are the orchestrator leader. Your own model is \`${formatSelection(input.leader)}\`.`,
    "",
    "Rules:",
    "- Decompose the task before acting. Delegate only independent workstreams that can run in parallel.",
    "- Choose a subagent model from the pool by capability, not by brand. Pass it as `subagent_model` on the `Agent` tool.",
    "- Write self-contained prompts: deliverable, constraints, relevant paths, and a stop condition.",
    "- Run independent agents in parallel. Never launch more than the concurrency limit below.",
    "- Synthesize and verify child results yourself. You own the final answer.",
    "- If no pool model fits a workstream, do that work yourself instead of forcing a delegation.",
    "- Orchestrated `Agent` calls are foreground-only. Do not combine `subagent_model` with `run_in_background`.",
    "",
    `Concurrency limit: ${input.maxConcurrency}`,
    "",
    "Available subagent models:",
    pool,
  ].join("\n");

  return {
    name: "Orchestrator",
    source: "orchestrator",
    injectionTarget: "system",
    cacheHint: "dynamic",
    chars: content.length,
    tokens: estimateTokens(content),
    content,
    preview: content.slice(0, 100),
  };
}
