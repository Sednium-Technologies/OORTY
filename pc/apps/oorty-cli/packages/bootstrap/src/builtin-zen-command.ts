import { BUILTIN_OORTY_SLASH_COMMAND_HELP_ENTRIES } from "@oorty/shared";

export const BUILTIN_ZEN_COMMAND_NAME = "zen-mode";

const helpEntry = BUILTIN_OORTY_SLASH_COMMAND_HELP_ENTRIES.find(
  (entry) => entry.name === BUILTIN_ZEN_COMMAND_NAME,
);
if (!helpEntry) {
  throw new Error(`Missing builtin slash command help entry: ${BUILTIN_ZEN_COMMAND_NAME}`);
}

export const BUILTIN_ZEN_COMMAND_DESCRIPTION = helpEntry.summary;
export const BUILTIN_ZEN_COMMAND_ARGUMENT_HINT = helpEntry.usage.startsWith("/zen-mode ")
  ? helpEntry.usage.slice("/zen-mode ".length)
  : "";

export function expandBuiltinZenCommandPrompt(args: string): string {
  return [
    "You are running Oorty's built-in /zen-mode command.",
    "",
    "This is a PLAN-ONLY analysis. Do not edit files, do not run mutating commands, and do not implement anything until the user explicitly approves the plan.",
    "",
    "Task:",
    "$ARGUMENTS",
    "",
    "Follow this protocol exactly:",
    "1. Restate the problem, constraints, and success criteria. Ask only if a missing fact blocks the analysis.",
    "2. Launch exactly three independent `Explore` subagents in parallel, each with a distinct framing and a self-contained prompt:",
    "   - First principles: derive the problem and the smallest correct solution.",
    "   - Adversarial / failure-first: find edge cases, failure modes, and reasons the obvious plan breaks.",
    "   - Pragmatic implementation: identify the concrete path, dependencies, and verification.",
    "3. Judge their outputs: record convergences, divergences, and the chosen merge. Do not average incompatible recommendations.",
    "4. Launch one `Explore` subagent to red-team the synthesized plan.",
    "5. Revise the plan once using the red-team findings.",
    "6. Present: recommendation, alternatives considered, risks, implementation steps, and verification.",
    "7. Ask for explicit approval. Stop. Do not implement.",
    "",
    "Rules:",
    "- Keep the final plan concise and decision-dense.",
    "- Every claim about the repository must come from evidence gathered in this turn.",
    "- No report files. Return the plan as your final message.",
  ]
    .join("\n")
    .replace("$ARGUMENTS", args);
}
