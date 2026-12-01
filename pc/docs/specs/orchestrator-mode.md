# Orchestrator Mode

## Goal

Add a workspace-scoped Orchestrator mode to the model-selection surface. When enabled, each main turn is executed by a user-selected leader model, and the leader can delegate independent work to a configured pool of subagent models.

## Product Rules

- Orchestrator config is workspace-scoped and applies to the current workspace and new sessions.
- The leader is a **per-turn override**. Enabling Orchestrator does not change or persist the session/chat model. Disabling Orchestrator immediately resumes the session/chat model on the next turn.
- The leader picker is independent from the ordinary model picker.
- The subagent pool is assigned automatically by capability. There are no manual roles, priorities, or numeric scores.
- Capability labels are derived from registry facts (`contextWindow`, reasoning levels, input formats) and model-id heuristics. Unknown families get a minimal profile.
- The pool may be empty; the UI warns that delegation is unavailable and the leader does all work.
- `maxConcurrency` is an integer from 1 to 8 and applies to foreground Orchestrator `Agent` launches.
- `Agent.subagent_model` is accepted only while Orchestrator is enabled. It must exactly match a pool entry. Combining it with `run_in_background` is rejected.
- When Orchestrator is disabled, any `subagent_model` value is ignored so stale historical tool calls cannot override current configuration.

## State Ownership

| Fact | Owner | Storage |
| --- | --- | --- |
| Workspace Orchestrator config | Local Host / workspace | SQLite `local_setting` (`namespace=orchestrator`, `key=config`, `scope=project`, `scopeID=projectID`) |
| Live session Orchestrator config | `AgentRuntime.config.orchestrator` | In-memory, seeded from workspace config and updated by workspace RPC |
| Chat/session model selection | Existing session model selection | Unchanged |
| Main-turn execution model | Core runtime | Derived per turn: leader when enabled, otherwise session model |
| UI display | UI workspace store | Seeded by workspace presentation; updated after save |

## Interfaces

- Shared:
  - `orchestratorConfigSchema` / `OrchestratorConfig`
  - `deriveModelCapabilities(...)`
  - `OortyWorkspacePresentation.orchestrator?`
  - `workspace/setOrchestratorConfig`
- Persistence:
  - `LocalSettingStorePort.getProjectOrchestratorConfig(projectID)`
  - `LocalSettingStorePort.saveProjectOrchestratorConfig({ projectID, config })`
- App/runtime:
  - `OortyApp.setOrchestratorConfig(config)`
  - `AgentRuntimeConfig.orchestrator`
- Agent tool:
  - `AgentInputSchema.subagent_model?: ModelSelection`

## Runtime Order

1. Workspace RPC validates the config against the live registry.
2. RPC persists the config to the project local setting.
3. RPC applies the config to every live session in the workspace.
4. Each session updates `runtime.config.orchestrator`.
5. At the next turn admission, the runtime freezes the leader selection.
6. The leader may call `Agent` with `subagent_model`; the handler validates pool membership and acquires the concurrency gate.
7. The child runtime runs with the selected pool model override in the foreground.

## Acceptance

- Enabling Orchestrator in draft mode persists the config before a session exists.
- A new session reads the persisted config at app creation.
- A live session receives the updated config without restarting.
- Main turns use the leader while enabled and the chat model after disabling.
- The model picker still edits the chat model; the Orchestrator trigger shows an active badge.
- Invalid or unavailable leader blocks save.
- `Agent` rejects unknown pool models with a tool error listing allowed selections.
- `Agent` rejects `run_in_background` together with `subagent_model`.
- Concurrent foreground Orchestrator agents never exceed `maxConcurrency`.
- Orchestrator prompt sections are present only for main sessions, never for subagent children.
