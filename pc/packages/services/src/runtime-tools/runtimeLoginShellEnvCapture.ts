import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { accessSync, constants, readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getOortyDataRootDir } from "../paths.js";
import { prependPathEntries } from "./runtimeToolResolver.js";

const LOGIN_ENV_CAPTURE_PREFIX = "__OORTY_LOGIN_ENV_START__";
const LOGIN_ENV_CAPTURE_SUFFIX = "__OORTY_LOGIN_ENV_END__";
export const DEFAULT_BACKGROUND_LOGIN_ENV_TIMEOUT_MS = 1_500;
const DEFAULT_POSIX_BOOTSTRAP_PATH =
  process.platform === "darwin"
    ? "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    : "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

let cachedLoginShellEnvSnapshot: Record<string, string> | null | undefined;
let pendingBackgroundRefreshPromise: Promise<Record<string, string> | null> | null = null;

interface LoginShellExecutionOptions {
  encoding: "utf8";
  windowsHide: boolean;
  timeout: number;
  maxBuffer: number;
  env: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

export type LoginShellExecutor = (
  shellPath: string,
  shellArgs: string[],
  options: LoginShellExecutionOptions,
) => Promise<string>;

function isExecutableFile(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveShellPathForLoginEnv(baseEnv: NodeJS.ProcessEnv): string | null {
  const candidates = [baseEnv.SHELL, "/bin/zsh", "/bin/bash", "/bin/sh"];
  for (const candidate of candidates) {
    if (candidate && isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function buildShellBootstrapPath(currentPath: string | undefined): string {
  return prependPathEntries(currentPath, DEFAULT_POSIX_BOOTSTRAP_PATH.split(":"));
}

function buildLoginShellArgs(shellPath: string): string[] {
  const command = `printf '%s\\0' '${LOGIN_ENV_CAPTURE_PREFIX}'; env -0; printf '%s\\0' '${LOGIN_ENV_CAPTURE_SUFFIX}'`;
  return shellPath.endsWith("/zsh") || shellPath.endsWith("/bash")
    ? ["-ilc", command]
    : ["-lc", command];
}

function buildLoginShellExecutionOptions(baseEnv: NodeJS.ProcessEnv): LoginShellExecutionOptions {
  return {
    encoding: "utf8",
    windowsHide: true,
    timeout: 4_000,
    maxBuffer: 2 * 1024 * 1024,
    env: {
      ...baseEnv,
      // GUI / remote service 进程的 PATH 往往不经过 login shell 初始化。
      // 给探测 shell 一个最小系统 PATH，再由 profile 回放用户自己的命令路径。
      PATH: buildShellBootstrapPath(baseEnv.PATH),
      TERM: "dumb",
      CI: "1",
    },
  };
}

function killLoginShellProcessTree(child: ChildProcess): void {
  if (process.platform !== "win32" && child.pid) {
    try {
      process.kill(-child.pid, "SIGKILL");
      return;
    } catch {
      // 进程可能已在 close 前退出；继续尝试直接 kill，避免留下采集后代。
    }
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // 超时与自然退出可能竞争，进程已经不存在时无需额外处理。
  }
}

const executeLoginShell: LoginShellExecutor = (shellPath, shellArgs, options) =>
  new Promise((resolve, reject) => {
    const child = spawn(shellPath, shellArgs, {
      env: options.env,
      windowsHide: options.windowsHide,
      stdio: ["ignore", "pipe", "pipe"],
      // login profile 可能启动继承 stdout/stderr 的后代进程；只 kill shell 会让
      // execFile 一直等 pipe close。POSIX 下独立进程组才能在 deadline 时完整终止采集树。
      detached: process.platform !== "win32",
    });
    let stdout = "";
    let outputBytes = 0;
    let settled = false;

    const killProcessTree = () => {
      killLoginShellProcessTree(child);
      child.stdout.destroy();
      child.stderr.destroy();
    };
    const handleAbort = () => {
      killProcessTree();
      settle(new Error(`login shell environment capture timed out after ${options.timeout}ms`));
    };
    const settle = (error?: Error) => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener("abort", handleAbort);
      if (error) reject(error);
      else resolve(stdout);
    };
    const appendOutput = (chunk: Buffer | string, includeInStdout: boolean) => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      outputBytes += Buffer.byteLength(text);
      if (outputBytes > options.maxBuffer) {
        killProcessTree();
        settle(new Error(`login shell environment capture exceeded ${options.maxBuffer} bytes`));
      } else if (includeInStdout) {
        stdout += text;
      }
    };

    child.stdout.on("data", (chunk: Buffer | string) => appendOutput(chunk, true));
    child.stderr.on("data", (chunk: Buffer | string) => appendOutput(chunk, false));
    child.once("error", (error) => settle(error));
    child.once("close", (code, signal) => {
      if (code === 0) settle();
      else {
        settle(
          new Error(
            `login shell environment capture exited with code ${code ?? "null"}, signal ${signal ?? "none"}`,
          ),
        );
      }
    });
    options.signal?.addEventListener("abort", handleAbort, { once: true });
    if (options.signal?.aborted) handleAbort();
  });

function extractCapturedEnvSnapshot(rawOutput: string): Record<string, string> | null {
  const startMarker = `${LOGIN_ENV_CAPTURE_PREFIX}\0`;
  const endMarker = `${LOGIN_ENV_CAPTURE_SUFFIX}\0`;
  const startIndex = rawOutput.lastIndexOf(startMarker);
  const endIndex = rawOutput.lastIndexOf(endMarker);
  if (startIndex < 0 || endIndex <= startIndex) return null;
  return parseNullSeparatedEnvSnapshot(rawOutput.slice(startIndex + startMarker.length, endIndex));
}

function parseNullSeparatedEnvSnapshot(rawOutput: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const entry of rawOutput.split("\0")) {
    if (!entry) continue;
    const separatorIndex = entry.indexOf("=");
    if (separatorIndex <= 0) continue;
    const key = entry.slice(0, separatorIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    result[key] = entry.slice(separatorIndex + 1);
  }
  return result;
}

export async function captureLoginShellEnvSnapshot(
  options: {
    baseEnv?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    shellPath?: string | null;
    executeShell?: LoginShellExecutor;
    timeoutMs?: number;
  } = {},
): Promise<Record<string, string> | null> {
  const baseEnv = options.baseEnv ?? process.env;
  const platform = options.platform ?? process.platform;
  if (platform === "win32" || baseEnv.VITEST) return null;

  const shellPath =
    options.shellPath === undefined ? resolveShellPathForLoginEnv(baseEnv) : options.shellPath;
  if (!shellPath) return null;

  const timeoutMs = options.timeoutMs ?? 4_000;
  const abortController = new AbortController();
  let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
  try {
    const executionPromise = (options.executeShell ?? executeLoginShell)(
      shellPath,
      buildLoginShellArgs(shellPath),
      {
        ...buildLoginShellExecutionOptions(baseEnv),
        timeout: timeoutMs,
        signal: abortController.signal,
      },
    );
    // Node execFile 的 timeout 仍会等待所有继承 pipe 的后代关闭。
    // 外层 deadline 独立结算 API；默认 executor 同时通过 AbortSignal 杀完整 POSIX 进程组。
    const deadlinePromise = new Promise<never>((_resolve, reject) => {
      deadlineTimer = setTimeout(() => {
        abortController.abort();
        reject(new Error(`login shell environment capture timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });
    const output = await Promise.race([executionPromise, deadlinePromise]);
    return extractCapturedEnvSnapshot(output);
  } catch {
    return null;
  } finally {
    if (deadlineTimer) clearTimeout(deadlineTimer);
  }
}

interface ShellEnvCacheFilePayload {
  version: 1;
  updatedAt: number;
  env: Record<string, string>;
}

export function getDefaultShellEnvCacheFilePath(): string {
  return join(getOortyDataRootDir(), "cache", "shell-env.json");
}

function normalizeCachedEnvRecord(candidate: unknown): Record<string, string> | null {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return null;
  }

  const record = candidate as Record<string, unknown>;
  const rawEnv =
    "env" in record &&
    record.env &&
    typeof record.env === "object" &&
    !Array.isArray(record.env)
      ? (record.env as Record<string, unknown>)
      : record;

  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawEnv)) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && typeof value === "string") {
      normalized[key] = value;
    }
  }

  return Object.keys(normalized).length > 0 ? normalized : null;
}

export function readCachedLoginShellEnvSnapshotSync(
  cacheFilePath: string = getDefaultShellEnvCacheFilePath(),
): Record<string, string> | null {
  try {
    const raw = readFileSync(cacheFilePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return normalizeCachedEnvRecord(parsed);
  } catch {
    return null;
  }
}

export async function writeCachedLoginShellEnvSnapshot(
  env: Record<string, string>,
  cacheFilePath: string = getDefaultShellEnvCacheFilePath(),
): Promise<void> {
  const dir = dirname(cacheFilePath);
  await mkdir(dir, { recursive: true });
  const payload: ShellEnvCacheFilePayload = {
    version: 1,
    updatedAt: Date.now(),
    env,
  };
  const tmpPath = `${cacheFilePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmpPath, JSON.stringify(payload), "utf8");
  await rename(tmpPath, cacheFilePath);
}

export function refreshCachedLoginShellEnvSnapshotInBackground(
  options: {
    baseEnv?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    shellPath?: string | null;
    executeShell?: LoginShellExecutor;
    timeoutMs?: number;
    cacheFilePath?: string;
  } = {},
): Promise<Record<string, string> | null> {
  const baseEnv = options.baseEnv ?? process.env;
  const platform = options.platform ?? process.platform;
  if (platform === "win32" || baseEnv.VITEST || process.env.VITEST) {
    return Promise.resolve(null);
  }

  if (pendingBackgroundRefreshPromise) {
    return pendingBackgroundRefreshPromise;
  }

  const cacheFilePath = options.cacheFilePath ?? getDefaultShellEnvCacheFilePath();
  const refreshPromise = captureLoginShellEnvSnapshot({
    baseEnv,
    platform,
    shellPath: options.shellPath,
    executeShell: options.executeShell,
    timeoutMs: options.timeoutMs ?? DEFAULT_BACKGROUND_LOGIN_ENV_TIMEOUT_MS,
  })
    .then(async (snapshot) => {
      if (!snapshot) {
        return null;
      }
      cachedLoginShellEnvSnapshot = snapshot;
      try {
        await writeCachedLoginShellEnvSnapshot(snapshot, cacheFilePath);
      } catch {
        // 缓存写入失败（如只读目录）不阻断后台刷新结果返回。
      }
      return snapshot;
    })
    .catch(() => null)
    .finally(() => {
      if (pendingBackgroundRefreshPromise === refreshPromise) {
        pendingBackgroundRefreshPromise = null;
      }
    });

  pendingBackgroundRefreshPromise = refreshPromise;
  return refreshPromise;
}

export function captureLoginShellEnvSnapshotSync(
  baseEnv: NodeJS.ProcessEnv,
  options: {
    cacheFilePath?: string;
    platform?: NodeJS.Platform;
    skipBackgroundRefresh?: boolean;
    timeoutMs?: number;
    executeShell?: LoginShellExecutor;
    shellPath?: string | null;
  } = {},
): Record<string, string> | null {
  if (cachedLoginShellEnvSnapshot !== undefined) return cachedLoginShellEnvSnapshot;
  const platform = options.platform ?? process.platform;
  if (platform === "win32" || process.env.VITEST || baseEnv.VITEST) {
    cachedLoginShellEnvSnapshot = null;
    return cachedLoginShellEnvSnapshot;
  }

  const cacheFilePath = options.cacheFilePath ?? getDefaultShellEnvCacheFilePath();
  // 启动路径不再同步 execFileSync(4s)，改为立即读取 ~/.oorty/cache/shell-env.json，
  // 并以 1500ms 超时在后台异步刷新缓存，避免阻塞 createLocalServices / entry-http。
  cachedLoginShellEnvSnapshot = readCachedLoginShellEnvSnapshotSync(cacheFilePath);
  if (!options.skipBackgroundRefresh) {
    void refreshCachedLoginShellEnvSnapshotInBackground({
      baseEnv,
      platform,
      cacheFilePath,
      timeoutMs: options.timeoutMs,
      executeShell: options.executeShell,
      shellPath: options.shellPath,
    });
  }
  return cachedLoginShellEnvSnapshot;
}

export function resetLoginShellEnvCacheForTest(): void {
  cachedLoginShellEnvSnapshot = undefined;
  pendingBackgroundRefreshPromise = null;
}
