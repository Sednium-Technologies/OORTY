const PERF_TRACE_ENABLED = process.env.OORTY_PERF_TRACE === "1";

export function isPerfTraceEnabled(): boolean {
  return PERF_TRACE_ENABLED;
}

export function tracePerfPhase(
  phase: string,
  durationMs: number,
  details?: Record<string, unknown>,
): void {
  if (!PERF_TRACE_ENABLED) return;
  process.stderr.write(
    `${JSON.stringify({
      event: "oorty_perf",
      phase,
      durationMs: Math.round(durationMs * 100) / 100,
      ...details,
    })}\n`,
  );
}

export async function withPerfPhase<T>(
  phase: string,
  task: () => Promise<T> | T,
  details?: Record<string, unknown>,
): Promise<T> {
  if (!PERF_TRACE_ENABLED) return task();
  const startedAt = performance.now();
  try {
    return await task();
  } finally {
    tracePerfPhase(phase, performance.now() - startedAt, details);
  }
}
