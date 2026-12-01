import { z } from "zod";
import { modelSelectionSchema, type ModelSelection } from "../model-selection.js";

export const ORCHESTRATOR_MAX_CONCURRENCY_DEFAULT = 3;
export const ORCHESTRATOR_MAX_CONCURRENCY_LIMIT = 8;

function modelSelectionKey(selection: ModelSelection): string {
  return [selection.providerId, selection.modelId, selection.options?.reasoningLevel ?? ""].join(
    "\u0000",
  );
}

export const orchestratorConfigSchema = z
  .object({
    enabled: z.boolean(),
    leader: modelSelectionSchema.nullable(),
    subagents: z.array(modelSelectionSchema).max(64),
    maxConcurrency: z.number().int().min(1).max(ORCHESTRATOR_MAX_CONCURRENCY_LIMIT),
  })
  .strict()
  .superRefine((config, context) => {
    if (config.enabled && !config.leader) {
      context.addIssue({
        code: "custom",
        message: "Orchestrator requires a leader model when enabled",
        path: ["leader"],
      });
    }
    const seen = new Set<string>();
    for (const [index, selection] of config.subagents.entries()) {
      const key = modelSelectionKey(selection);
      if (seen.has(key)) {
        context.addIssue({
          code: "custom",
          message: "Orchestrator subagent pool entries must be unique",
          path: ["subagents", index],
        });
      }
      seen.add(key);
    }
  });

export type OrchestratorConfig = z.infer<typeof orchestratorConfigSchema>;

export const DEFAULT_ORCHESTRATOR_CONFIG: OrchestratorConfig = {
  enabled: false,
  leader: null,
  maxConcurrency: ORCHESTRATOR_MAX_CONCURRENCY_DEFAULT,
  subagents: [],
};

export function parseOrchestratorConfig(value: unknown): OrchestratorConfig | undefined {
  const parsed = orchestratorConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function isOrchestratorConfigured(
  config: OrchestratorConfig | undefined,
): config is OrchestratorConfig & { leader: ModelSelection } {
  return Boolean(config?.enabled && config.leader);
}
