# Zen Mode

## Goal

Add a built-in `/zen-mode` command that produces an independent, adversarial, plan-only analysis. Zen mode never edits files and never implements until the user explicitly approves the plan.

## Product Rules

- Zen mode is a built-in prompt command, not a bundled skill.
- The command is always available and reserved; custom/plugin commands cannot shadow it.
- The command appears in the visible built-in slash-command list.
- The composer offers a dedicated Zen quick action.
- Settings shows a dedicated “Built-in modes” row for Zen without listing the bundled skill pack.
- Zen mode is plan-only. It must not edit files or run mutating commands.
- Zen mode uses `Explore` subagents for independent derivations so the derivations remain read-only.

## Protocol

1. Restate the problem, constraints, and success criteria.
2. Launch exactly three independent derivation agents with distinct framings:
   - first-principles,
   - adversarial / failure-first,
   - pragmatic implementation.
3. Synthesize with a judge step: record convergences, divergences, and the chosen merge.
4. Launch a red-team audit of the synthesized plan.
5. Revise once.
6. Present the final plan with recommendation, alternatives, risks, and verification.
7. Ask for approval. Do not implement.

## Interfaces

- `BUILTIN_OORTY_SLASH_COMMAND_HELP_ENTRIES` gains a `zen-mode` entry.
- `APP_PROTOCOL_VISIBLE_BUILTIN_SLASH_COMMAND_NAMES` gains `zen-mode`.
- `resolveOortyBuiltinPromptCommand` expands `zen-mode` using `$ARGUMENTS`.
- UI composer quick command inserts `/zen-mode `.
- Settings built-in modes row displays the Zen entry.

## Acceptance

- `/zen-mode <task>` expands into the full protocol with the task substituted.
- `zen-mode` is reserved and listed in the App slash-command catalog.
- The quick action inserts the command into the composer.
- The settings row does not expose other bundled skills.
- The prompt explicitly forbids edits and implementation before approval.
