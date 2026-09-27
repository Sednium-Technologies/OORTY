import { z } from "zod";
import type { CommandAgentSource } from "./command-types.js";
import type { OortyProvider } from "./oorty-task-types-core.js";

export const OORTY_AGENT_PROVIDER = "glm" satisfies OortyProvider;
export const OORTY_AGENT_PROVIDER_LABEL = "Oorty Agent";
export const OORTY_COMMAND_AGENT_SOURCE = "oortyAgent" satisfies CommandAgentSource;

export const oortyAgentProviderSchema = z.literal(OORTY_AGENT_PROVIDER);

export const OORTY_COMMAND_AGENT_SOURCES = [
  OORTY_COMMAND_AGENT_SOURCE,
] as const satisfies readonly CommandAgentSource[];

export function normalizeAgentProviderToOortyAgent(
  _provider?: OortyProvider | null,
): OortyProvider {
  return OORTY_AGENT_PROVIDER;
}

export function isOortyAgentProvider(
  provider: OortyProvider | null | undefined,
): provider is typeof OORTY_AGENT_PROVIDER {
  return provider === OORTY_AGENT_PROVIDER;
}
