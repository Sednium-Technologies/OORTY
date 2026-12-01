import type { ModelSelection } from "@oorty/shared";

export interface AiSdkModelRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  backoffFactor?: number;
  maxDelayMs?: number;
  jitter?: boolean;
}

export type ResolvedAiSdkModelRetryOptions = Required<AiSdkModelRetryOptions>;

type EnvRecord = Record<string, string | undefined>;

// 修复重试风暴：有界重试，429 最多重试 2 次（共 3 次尝试），402/配额立即 failover
export const DEFAULT_MAX_RETRIES = 2;
export const DEFAULT_RETRY_BASE_DELAY_MS = 2_000;
export const DEFAULT_RETRY_BACKOFF_FACTOR = 2;
export const DEFAULT_RETRY_MAX_DELAY_MS = 30_000;

const ENV_MODEL_RETRY_MAX_RETRIES = "OORTY_MODEL_RETRY_MAX_RETRIES";
const ENV_MODEL_RETRY_BASE_DELAY_MS = "OORTY_MODEL_RETRY_BASE_DELAY_MS";
const ENV_MODEL_RETRY_BACKOFF_FACTOR = "OORTY_MODEL_RETRY_BACKOFF_FACTOR";
const ENV_MODEL_RETRY_MAX_DELAY_MS = "OORTY_MODEL_RETRY_MAX_DELAY_MS";

const DEFAULT_RETRY_OPTIONS: ResolvedAiSdkModelRetryOptions = {
  backoffFactor: DEFAULT_RETRY_BACKOFF_FACTOR,
  baseDelayMs: DEFAULT_RETRY_BASE_DELAY_MS,
  jitter: true,
  // maxAttempts includes the first request; env/config names expose retry count.
  maxAttempts: DEFAULT_MAX_RETRIES + 1,
  maxDelayMs: DEFAULT_RETRY_MAX_DELAY_MS,
};

export function resolveAiSdkModelRetryOptions(
  options: AiSdkModelRetryOptions | undefined,
  env: EnvRecord,
): ResolvedAiSdkModelRetryOptions {
  const envOptions = readRetryOptionsFromEnv(env);
  return {
    backoffFactor: normalizePositiveNumber(
      options?.backoffFactor,
      normalizePositiveNumber(envOptions.backoffFactor, DEFAULT_RETRY_OPTIONS.backoffFactor),
    ),
    baseDelayMs: normalizeNonNegativeInteger(
      options?.baseDelayMs,
      normalizeNonNegativeInteger(envOptions.baseDelayMs, DEFAULT_RETRY_OPTIONS.baseDelayMs),
    ),
    jitter: options?.jitter ?? DEFAULT_RETRY_OPTIONS.jitter,
    maxAttempts: normalizePositiveInteger(
      options?.maxAttempts,
      normalizePositiveInteger(envOptions.maxAttempts, DEFAULT_RETRY_OPTIONS.maxAttempts),
    ),
    maxDelayMs: normalizeNonNegativeInteger(
      options?.maxDelayMs,
      normalizeNonNegativeInteger(envOptions.maxDelayMs, DEFAULT_RETRY_OPTIONS.maxDelayMs),
    ),
  };
}

function readRetryOptionsFromEnv(env: EnvRecord): AiSdkModelRetryOptions {
  const maxRetries = parseNonNegativeInteger(env[ENV_MODEL_RETRY_MAX_RETRIES]);
  return {
    backoffFactor: parsePositiveNumber(env[ENV_MODEL_RETRY_BACKOFF_FACTOR]),
    baseDelayMs: parseNonNegativeInteger(env[ENV_MODEL_RETRY_BASE_DELAY_MS]),
    maxAttempts: maxRetries === undefined ? undefined : maxRetries + 1,
    maxDelayMs: parseNonNegativeInteger(env[ENV_MODEL_RETRY_MAX_DELAY_MS]),
  };
}

function parseNonNegativeInteger(value: string | undefined): number | undefined {
  if (value === undefined || value.trim().length === 0) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.floor(parsed);
}

function parsePositiveNumber(value: string | undefined): number | undefined {
  if (value === undefined || value.trim().length === 0) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return parsed;
}

function normalizePositiveInteger(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(1, Math.floor(value));
}

function normalizePositiveNumber(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return value;
}

function normalizeNonNegativeInteger(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.floor(value));
}

export function isFailoverEligible(failure: {
  statusCode?: number;
  reason?: string;
  message?: string;
}): { eligible: boolean; immediate: boolean; reason: string } {
  const status = failure.statusCode;
  const reason = failure.reason ?? "";
  const reasonLower = reason.toLowerCase();
  const message = failure.message ?? "";
  const messageLower = message.toLowerCase();

  // 1. Immediate failover (0 retries): 402 Payment Required, Quota, Billing, Balance
  if (
    status === 402 ||
    reasonLower.includes("quota") ||
    reasonLower.includes("payment") ||
    reasonLower.includes("billing") ||
    reasonLower.includes("credit") ||
    messageLower.includes("402") ||
    messageLower.includes("insufficient_quota") ||
    messageLower.includes("credit_balance_exhausted") ||
    messageLower.includes("exceeded_current_quota") ||
    messageLower.includes("quota exceeded") ||
    messageLower.includes("payment required") ||
    messageLower.includes("insufficient quota") ||
    messageLower.includes("balance") ||
    messageLower.includes("billing")
  ) {
    return {
      eligible: true,
      immediate: true,
      reason: reason || (status === 402 ? "payment_required" : "quota_exhausted"),
    };
  }

  // 2. Immediate failover: Auth & Model Not Found
  if (
    status === 401 ||
    status === 403 ||
    reasonLower.includes("auth") ||
    reasonLower.includes("unauthorized") ||
    reasonLower.includes("forbidden") ||
    messageLower.includes("unauthorized") ||
    messageLower.includes("forbidden")
  ) {
    return {
      eligible: true,
      immediate: true,
      reason: reason || "auth_failure",
    };
  }

  if (
    status === 404 ||
    reasonLower.includes("not_found") ||
    messageLower.includes("not found") ||
    messageLower.includes("model unavailable")
  ) {
    return {
      eligible: true,
      immediate: true,
      reason: reason || "model_not_found",
    };
  }

  // 3. Rate Limit (429): Bounded retries, then failover
  if (
    status === 429 ||
    reasonLower.includes("rate_limit") ||
    reasonLower.includes("rate_limited") ||
    reasonLower.includes("concurrency_limit") ||
    messageLower.includes("429") ||
    messageLower.includes("rate limit") ||
    messageLower.includes("too many requests")
  ) {
    return {
      eligible: true,
      immediate: false,
      reason: reason || "rate_limited",
    };
  }

  // 4. Server Errors (5xx): Bounded retries, then failover
  if (
    (status !== undefined && status >= 500 && status < 600) ||
    reasonLower.includes("service_unavailable") ||
    reasonLower.includes("server_error") ||
    reasonLower.includes("timeout") ||
    messageLower.includes("service unavailable") ||
    messageLower.includes("bad gateway") ||
    messageLower.includes("gateway timeout")
  ) {
    return {
      eligible: true,
      immediate: false,
      reason: reason || (status === 503 ? "service_unavailable" : "server_error"),
    };
  }

  if (reason || message) {
    return {
      eligible: true,
      immediate: false,
      reason: reason || "unknown_failure",
    };
  }

  return {
    eligible: false,
    immediate: false,
    reason: "none",
  };
}

export function extractErrorInfo(err: unknown): {
  statusCode?: number;
  reason?: string;
  message?: string;
} {
  if (err === null || err === undefined) {
    return {};
  }
  if (typeof err === "number") {
    return { statusCode: err };
  }
  if (typeof err === "string") {
    return { message: err };
  }
  if (typeof err === "object") {
    const e = err as Record<string, unknown>;
    const statusCode =
      typeof e.statusCode === "number"
        ? e.statusCode
        : typeof e.status === "number"
          ? e.status
          : typeof (e.response as any)?.status === "number"
            ? (e.response as any).status
            : typeof (e.context as any)?.statusCode === "number"
              ? (e.context as any).statusCode
              : typeof (e.context as any)?.responseStatus === "number"
                ? (e.context as any).responseStatus
                : undefined;
    const reason =
      typeof e.reason === "string"
        ? e.reason
        : typeof e.code === "string"
          ? e.code
          : typeof (e.context as any)?.reason === "string"
            ? (e.context as any).reason
            : undefined;
    const message = typeof e.message === "string" ? e.message : undefined;
    return { statusCode, reason, message };
  }
  return { message: String(err) };
}

export interface ProviderConcurrencyLimiterOptions {
  defaultCap?: number;
  caps?: Record<string, number>;
}

export class ProviderConcurrencyLimiter {
  private readonly defaultCap: number;
  private readonly caps = new Map<string, number>();
  private readonly running = new Map<string, number>();
  private readonly queues = new Map<
    string,
    Array<{
      resolve: (handle: { release: () => void }) => void;
      reject: (err: unknown) => void;
      signal?: AbortSignal;
    }>
  >();

  constructor(options?: ProviderConcurrencyLimiterOptions) {
    this.defaultCap = options?.defaultCap ?? 2;
    if (options?.caps) {
      for (const [providerId, cap] of Object.entries(options.caps)) {
        this.setCap(providerId, cap);
      }
    }
  }

  getCap(providerId: string): number {
    return this.caps.get(providerId) ?? this.defaultCap;
  }

  setCap(providerId: string, cap: number): void {
    const normalizedCap = Math.max(1, Math.floor(cap));
    this.caps.set(providerId, normalizedCap);
    this.processQueue(providerId);
  }

  getRunningCount(providerId: string): number {
    return this.running.get(providerId) ?? 0;
  }

  tryAcquire(providerId: string): { release: () => void } | undefined {
    const current = this.getRunningCount(providerId);
    const cap = this.getCap(providerId);
    if (current < cap) {
      this.running.set(providerId, current + 1);
      let released = false;
      return {
        release: () => {
          if (!released) {
            released = true;
            this.releaseSlot(providerId);
          }
        },
      };
    }
    return undefined;
  }

  acquire(
    providerId: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ release: () => void }> {
    if (options?.signal?.aborted) {
      return Promise.reject(options.signal.reason ?? new Error("Aborted"));
    }

    const immediate = this.tryAcquire(providerId);
    if (immediate) {
      return Promise.resolve(immediate);
    }

    return new Promise<{ release: () => void }>((resolve, reject) => {
      const signal = options?.signal;
      let waiter: {
        resolve: (handle: { release: () => void }) => void;
        reject: (err: unknown) => void;
        signal?: AbortSignal;
      };

      const onAbort = () => {
        const queue = this.queues.get(providerId);
        if (queue) {
          const idx = queue.indexOf(waiter);
          if (idx !== -1) {
            queue.splice(idx, 1);
          }
        }
        reject(signal?.reason ?? new Error("Aborted"));
      };

      waiter = {
        resolve: (handle) => {
          if (signal) {
            signal.removeEventListener("abort", onAbort);
          }
          resolve(handle);
        },
        reject: (err) => {
          if (signal) {
            signal.removeEventListener("abort", onAbort);
          }
          reject(err);
        },
        signal,
      };

      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }

      let queue = this.queues.get(providerId);
      if (!queue) {
        queue = [];
        this.queues.set(providerId, queue);
      }
      queue.push(waiter);
    });
  }

  private releaseSlot(providerId: string): void {
    const current = this.getRunningCount(providerId);
    this.running.set(providerId, Math.max(0, current - 1));
    this.processQueue(providerId);
  }

  private processQueue(providerId: string): void {
    const cap = this.getCap(providerId);
    const queue = this.queues.get(providerId);
    if (!queue || queue.length === 0) return;

    while (queue.length > 0 && this.getRunningCount(providerId) < cap) {
      const waiter = queue.shift()!;
      if (waiter.signal?.aborted) {
        continue;
      }
      const current = this.getRunningCount(providerId);
      this.running.set(providerId, current + 1);
      let released = false;
      waiter.resolve({
        release: () => {
          if (!released) {
            released = true;
            this.releaseSlot(providerId);
          }
        },
      });
    }
  }
}

export const globalProviderConcurrencyLimiter = new ProviderConcurrencyLimiter();

function calculateBackoffDelay(
  retry: ResolvedAiSdkModelRetryOptions,
  attempt: number,
  retryAfterMs?: number,
): number {
  const uncapped = retry.baseDelayMs * retry.backoffFactor ** Math.max(0, attempt - 1);
  const capped = Math.min(uncapped, retry.maxDelayMs);
  if (retryAfterMs !== undefined && retryAfterMs > 0 && retryAfterMs <= 5 * 60_000) {
    return retryAfterMs;
  }
  if (!retry.jitter || capped === 0) {
    return capped;
  }
  return Math.round(capped * (0.5 + Math.random() * 0.5));
}

function sleepWait(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    if (signal?.aborted) {
      return Promise.reject(signal.reason ?? new Error("Aborted"));
    }
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      return reject(signal.reason ?? new Error("Aborted"));
    }
    const timer = setTimeout(() => {
      if (signal) {
        signal.removeEventListener("abort", onAbort);
      }
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("Aborted"));
    };
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

export async function executeWithFailoverChain<T>(
  chain: readonly ModelSelection[],
  executor: (model: ModelSelection, attemptInModel: number) => Promise<T>,
  options?: {
    retryOptions?: AiSdkModelRetryOptions;
    limiter?: ProviderConcurrencyLimiter;
    signal?: AbortSignal;
    onFailover?: (event: {
      from: ModelSelection;
      to: ModelSelection;
      error: unknown;
      reason: string;
      attempt: number;
    }) => void | Promise<void>;
  },
): Promise<{
  result: T;
  effectiveModel: ModelSelection;
  attempts: number;
  failoverHistory: Array<{
    model: ModelSelection;
    error: unknown;
    statusCode?: number;
    reason: string;
    attempts: number;
  }>;
}> {
  if (!chain || chain.length === 0) {
    throw new Error("executeWithFailoverChain: empty model chain");
  }

  const limiter = options?.limiter ?? globalProviderConcurrencyLimiter;
  const env: EnvRecord = typeof process !== "undefined" && process.env ? process.env : {};
  const resolvedRetry = resolveAiSdkModelRetryOptions(options?.retryOptions, env);
  const maxAttempts = resolvedRetry.maxAttempts;

  const failoverHistory: Array<{
    model: ModelSelection;
    error: unknown;
    statusCode?: number;
    reason: string;
    attempts: number;
  }> = [];

  let totalAttempts = 0;
  let lastError: unknown;

  for (let modelIndex = 0; modelIndex < chain.length; modelIndex++) {
    const currentModel = chain[modelIndex];
    let attemptInModel = 0;

    while (attemptInModel < maxAttempts) {
      if (options?.signal?.aborted) {
        throw options.signal.reason ?? new Error("Aborted");
      }

      attemptInModel++;
      totalAttempts++;

      const slot = await limiter.acquire(currentModel.providerId, { signal: options?.signal });
      try {
        const result = await executor(currentModel, attemptInModel);
        return {
          result,
          effectiveModel: currentModel,
          attempts: totalAttempts,
          failoverHistory,
        };
      } catch (error) {
        lastError = error;
        const errInfo = extractErrorInfo(error);
        const failover = isFailoverEligible(errInfo);

        if (options?.signal?.aborted) {
          throw options.signal.reason ?? error;
        }

        if (failover.eligible) {
          if (failover.immediate) {
            failoverHistory.push({
              model: currentModel,
              error,
              statusCode: errInfo.statusCode,
              reason: failover.reason,
              attempts: attemptInModel,
            });

            const nextModel = chain[modelIndex + 1];
            if (nextModel && options?.onFailover) {
              await options.onFailover({
                from: currentModel,
                to: nextModel,
                error,
                reason: failover.reason,
                attempt: totalAttempts,
              });
            }
            break;
          }

          if (attemptInModel < maxAttempts) {
            const delay = calculateBackoffDelay(resolvedRetry, attemptInModel);
            if (delay > 0) {
              await sleepWait(delay, options?.signal);
            }
            continue;
          } else {
            failoverHistory.push({
              model: currentModel,
              error,
              statusCode: errInfo.statusCode,
              reason: failover.reason,
              attempts: attemptInModel,
            });

            const nextModel = chain[modelIndex + 1];
            if (nextModel && options?.onFailover) {
              await options.onFailover({
                from: currentModel,
                to: nextModel,
                error,
                reason: failover.reason,
                attempt: totalAttempts,
              });
            }
            break;
          }
        }

        throw error;
      } finally {
        slot.release();
      }
    }
  }

  throw (
    lastError ??
    new Error(`All ${chain.length} models in failover chain exhausted without successful execution`)
  );
}
