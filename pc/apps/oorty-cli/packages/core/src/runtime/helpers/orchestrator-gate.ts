export interface OrchestratorGate {
  run<T>(task: () => Promise<T>): Promise<T>;
}

interface Waiter {
  resolve: () => void;
}

/**
 * Dynamic semaphore for foreground Orchestrator Agent launches.
 * The limit is read on every admission so workspace config changes apply without recreating the gate.
 */
export function createOrchestratorGate(getLimit: () => number): OrchestratorGate {
  let active = 0;
  const waiters: Waiter[] = [];

  const limit = (): number => Math.max(1, Math.trunc(getLimit()));

  const wake = (): void => {
    while (waiters.length > 0 && active < limit()) {
      active += 1;
      waiters.shift()?.resolve();
    }
  };

  const acquire = async (): Promise<void> => {
    if (active < limit()) {
      active += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      waiters.push({ resolve });
    });
  };

  return {
    async run<T>(task: () => Promise<T>): Promise<T> {
      await acquire();
      try {
        return await task();
      } finally {
        active = Math.max(0, active - 1);
        wake();
      }
    },
  };
}
