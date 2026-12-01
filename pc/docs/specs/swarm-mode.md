# Swarm mode

Status: implemented as a built-in prompt command.

## Command

`/swarm <task>` expands into a coordinator prompt before the turn reaches the model. It is
available in the CLI resolver and the desktop App slash-command surface, with a composer quick
action and a Built-in modes settings row.

`/swarm` without a task only asks the user for the task and does not create workers.

## Behavior

The expanded prompt instructs the coordinator to:

- split broad work into non-colliding pieces;
- name workers with `@name` descriptions and give each a self-contained brief;
- launch independent workers through the Agent tool, using background mode for long work;
- add one verifier for every two to four workers and route fixes through SendMessage;
- maintain the shared board as coordinator transcript updates (`@name` assignments, reports,
  blockers, verifier results, decisions);
- act as monitor when workers go quiet, and keep concurrency bounded by Orchestrator mode's
  `maxConcurrency` or four otherwise;
- finish with changes, verification evidence, risks, and each worker's final state.

## Scope limits

This is prompt-level orchestration. Oorty has no separate swarm board pane, worker groups,
per-worker workspace isolation, or token-free idle/wake runtime yet. The transcript and subagent
roster are the board, and the coordinator is the only router between workers.
