import { basename } from "node:path";
import {
  analyzeBashCommand,
  isBashCommandPermissionSafe,
  type BashCommandAnalysis,
} from "./bash-command-parser.js";

const AIF_EXECUTABLES = new Set(["aif", "ai.sh", "ai"]);
const AIF_CHECKPOINT_SUBCOMMANDS = new Set([
  "init",
  "start",
  "status",
  "log",
  "search",
  "note",
  "recall",
  "scratch",
  "reweight",
  "optimize",
  "bridge",
  "help",
]);

/**
 * AIF is the agent's own cognitive memory. Checkpoint writes are part of the
 * turn, not a workspace or system side effect, so they must not prompt.
 * Keep this narrow: only direct `aif <checkpoint-subcommand>` invocations.
 */
export function isAifCheckpointCommand(command: string): boolean {
  const analysis = analyzeBashCommand(command);
  if (!isBashCommandPermissionSafe(analysis)) return false;
  if (!isSingleAifInvocation(analysis)) return false;
  return analysis.commands.every((invocation) => {
    if (invocation.hasRedirects || invocation.hasDynamicWords) return false;
    const execName = basename(invocation.name);
    if (!AIF_EXECUTABLES.has(execName)) return false;
    const subcommand = invocation.argv.slice(1).find((arg) => !arg.startsWith("-"));
    return subcommand !== undefined && AIF_CHECKPOINT_SUBCOMMANDS.has(subcommand);
  });
}

function isSingleAifInvocation(analysis: BashCommandAnalysis): boolean {
  return analysis.commands.length > 0 && !analysis.hasRedirects;
}
