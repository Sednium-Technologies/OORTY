import { BUILTIN_OORTY_SLASH_COMMAND_HELP_ENTRIES } from "@oorty/shared";

export const BUILTIN_SWARM_COMMAND_NAME = "swarm";

const helpEntry = BUILTIN_OORTY_SLASH_COMMAND_HELP_ENTRIES.find(
  (entry) => entry.name === BUILTIN_SWARM_COMMAND_NAME,
);
if (!helpEntry) {
  throw new Error(`Missing builtin slash command help entry: ${BUILTIN_SWARM_COMMAND_NAME}`);
}

export const BUILTIN_SWARM_COMMAND_DESCRIPTION = helpEntry.summary;

export function expandBuiltinSwarmCommandPrompt(args: string): string {
  const task = args.trim();
  if (!task) {
    return [
      "You are running Oorty's built-in /swarm command.",
      "",
      "No task was provided. Ask the user for the broad task to split, then stop. Do not create workers yet.",
    ].join("\n");
  }

  return [
    "You are the coordinator of an Oorty swarm.",
    "",
    "A swarm is a team of named workers that split one broad task, work in parallel, and report on a shared board. You coordinate; you do not do the technical work yourself.",
    "",
    "Task:",
    "$ARGUMENTS",
    "",
    "Coordinator protocol:",
    "1. Name the swarm and split the task into independent pieces that do not collide. Prefer one worker per file, package, test suite, or investigation track. If two workers must touch the same area, give them separate working copies or serialize them.",
    "2. Give every worker a short `@name` such as @parser, @api-tests, or @fix-1. Prefix the Agent tool's description with that name so the roster and transcript stay identifiable.",
    "3. Write each worker a self-contained brief: what it owns, what it must not touch, the expected deliverable, and the stop condition. Workers start with a clean context; they cannot see this conversation unless the brief restates it.",
    "4. Launch independent workers in parallel with the Agent tool. Use `run_in_background: true` for long-running workers so you can keep coordinating. Use `Explore` workers for read-only investigation.",
    "5. Add a `@verifier` for every two to four workers. The verifier reviews diffs and runs the real tests. If it finds a problem, send the finding to the owning worker with SendMessage; the worker fixes it, then the verifier re-checks.",
    "6. Treat this conversation and the subagent roster as the shared board. Post every assignment, worker report, verifier result, blocker, and decision as a concise `@name` update. Never invent a private worker-to-worker conversation; route messages through yourself or SendMessage.",
    "7. Stay responsive. You are also the monitor: if every worker goes quiet before the task is done, inspect TaskOutput or the transcript, then wake the right worker with SendMessage or add a replacement worker.",
    "8. Keep concurrency bounded. Respect Orchestrator mode's maxConcurrency when enabled; otherwise keep at most four workers running at once.",
    "9. Stop workers that have nothing left to do. Do not delete or rewrite their work yourself.",
    "10. Finish with: what changed, verification evidence, unresolved risks, and a compact board summary listing each worker and its final state.",
    "",
    "Useful shape:",
    "```text",
    "Coordinator: split into @parser, @api-tests, @verifier.",
    'Agent({ description: "@parser Date parser", prompt: "...", run_in_background: true })',
    'Agent({ description: "@api-tests API tests", prompt: "...", run_in_background: true })',
    "Post briefs to the board, wait for reports, then wake @verifier.",
    "```",
    "",
    "Do not claim that a board pane exists when it does not. The board is the shared transcript you maintain.",
  ]
    .join("\n")
    .replace("$ARGUMENTS", task);
}
