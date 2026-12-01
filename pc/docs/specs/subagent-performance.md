# Subagent Performance

## Goal

Measure and reduce subagent startup and directory-query latency. Fix only measured bottlenecks.

## Instrumentation

- Enable structured phase traces with `OORTY_PERF_TRACE=1`.
- Runtime phases:
  - profile resolution,
  - model creation,
  - MCP access,
  - tool allowlist resolution,
  - child runtime construction,
  - context initialization,
  - first model token,
  - completion.
- Directory query phases:
  - parent session read,
  - parent message read,
  - parent event read,
  - child session reads,
  - child message reads,
  - projection,
  - pagination.

## Initial Suspects

- `listSessionSubagents` reads every child session and all child messages eagerly.
- `readSubagents` does the same for the TUI observation path.
- Child outcome derivation only needs the final assistant message, not the entire child transcript.

## Optimization Order

1. Instrument both directory-query callers and the child runtime.
2. Add a deterministic benchmark with N child sessions and M messages.
3. Fetch child sessions first; skip child message reads for running children.
4. Fetch child messages lazily only for ended candidates without a decisive status/summary.
5. If still hot, add an optional `lastAssistantMessage` session-store method with an efficient SQL query.

## Acceptance

- Trace output shows phase durations only when enabled.
- Benchmark reports median and p95 for the directory query.
- Before/after numbers are recorded in the spec or PR description.
- No behavioral regression in running/ended subagent projection.

## Measured Result

Projection benchmark with 40 ended children and 30 messages per child:

```bash
cd apps/oorty-cli/packages/bootstrap
../../../../node_modules/.bin/tsx scripts/bench-subagent-directory.ts
```

Result: median `9.74 ms`, p95 `28 ms`, 15 iterations after 3 warmup runs. Running children no longer load their message history for the subagent directory; only ended children are projected from messages.
