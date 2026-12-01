import type { ModelSelection } from "@oorty/contracts";
import { isOrchestratorConfigured } from "@oorty/shared";
import type { AgentRuntimeInternal } from "../internal.js";

/** Main-turn model: leader while Orchestrator is enabled, otherwise the session model. */
export function resolveOrchestratorTurnSelection(
  runtime: AgentRuntimeInternal,
): ModelSelection | undefined {
  const orchestrator = runtime.config.orchestrator;
  if (isOrchestratorConfigured(orchestrator)) {
    return orchestrator.leader;
  }
  return runtime.getSessionModelSelection();
}
