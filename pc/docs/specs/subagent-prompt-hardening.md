# Subagent Prompt Hardening

## Goal

Reduce subagent overthinking and scope drift. Subagents must behave as bounded workers, not as planners or secondary orchestrators.

## Rules

- A subagent is a worker, not a planner. It must not spawn other subagents.
- The assigned task is the full scope. Do not expand into adjacent work, refactors, or unrelated cleanup.
- Prefer enough evidence to complete the task. Do not keep searching for perfect certainty.
- Stop when the requested deliverable exists, the task is answered, or a good-faith attempt is blocked.
- Final output is concise: result, evidence, files changed (if any), verification, blockers.
- Do not create report files unless the task explicitly asks for one.
- Explore subagents are read-only and breadth-first; they stop once the question is answered.
- General-purpose subagents complete the assigned scope, not the whole repository.

## Interfaces

- Common notes in `core/src/subagent/system-prompt.ts`.
- General-purpose prompt in `core/src/subagent/general-purpose.ts`.
- Explore prompt in `core/src/subagent/explore.ts`.

## Acceptance

- Every subagent profile inherits the worker/scope/stop rules.
- General-purpose no longer says “be thorough” without a scope boundary.
- Explore states read-only and stop conditions.
- Prompt snapshot/unit tests cover the new rules.
