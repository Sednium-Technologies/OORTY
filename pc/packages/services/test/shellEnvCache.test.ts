import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { setDataBaseDir } from "../src/paths.js";
import {
  DEFAULT_BACKGROUND_LOGIN_ENV_TIMEOUT_MS,
  captureLoginShellEnvSnapshotSync,
  getDefaultShellEnvCacheFilePath,
  refreshCachedLoginShellEnvSnapshotInBackground,
  resetLoginShellEnvCacheForTest,
} from "../src/runtime-tools/runtimeLoginShellEnvCapture.js";

test("DEFAULT_BACKGROUND_LOGIN_ENV_TIMEOUT_MS is 1500ms", () => {
  assert.equal(DEFAULT_BACKGROUND_LOGIN_ENV_TIMEOUT_MS, 1500);
});

test("captureLoginShellEnvSnapshotSync immediately loads ~/.oorty/cache/shell-env.json without spawning", async () => {
  const baseDir = await mkdtemp(join(tmpdir(), "oorty-shell-env-cache-"));
  try {
    setDataBaseDir(baseDir);
    resetLoginShellEnvCacheForTest();

    const cachePath = getDefaultShellEnvCacheFilePath();
    assert.equal(cachePath, join(baseDir, ".oorty", "cache", "shell-env.json"));
    await mkdir(dirname(cachePath), { recursive: true });
    await writeFile(
      cachePath,
      JSON.stringify({
        version: 1,
        updatedAt: Date.now(),
        env: {
          PATH: "/opt/homebrew/bin:/usr/bin:/bin",
          NVM_DIR: "/Users/test/.nvm",
        },
      }),
      "utf8",
    );

    let executorCalled = false;
    const startedAt = performance.now();
    const snapshot = captureLoginShellEnvSnapshotSync(
      { PATH: "/usr/bin:/bin", SHELL: "/bin/zsh" },
      {
        platform: "darwin",
        skipBackgroundRefresh: true,
        executeShell: async () => {
          executorCalled = true;
          return "";
        },
      },
    );
    const elapsedMs = performance.now() - startedAt;

    assert.equal(executorCalled, false);
    assert.ok(elapsedMs < 100, `Expected non-blocking cache read, took ${elapsedMs}ms`);
    assert.deepEqual(snapshot, {
      PATH: "/opt/homebrew/bin:/usr/bin:/bin",
      NVM_DIR: "/Users/test/.nvm",
    });
  } finally {
    resetLoginShellEnvCacheForTest();
    setDataBaseDir(null);
    await rm(baseDir, { recursive: true, force: true });
  }
});

test("captureLoginShellEnvSnapshotSync returns null immediately on missing or corrupt cache", async () => {
  const baseDir = await mkdtemp(join(tmpdir(), "oorty-shell-env-miss-"));
  try {
    setDataBaseDir(baseDir);
    resetLoginShellEnvCacheForTest();

    const missing = captureLoginShellEnvSnapshotSync(
      { PATH: "/usr/bin:/bin" },
      { platform: "linux", skipBackgroundRefresh: true },
    );
    assert.equal(missing, null);

    resetLoginShellEnvCacheForTest();
    const cachePath = getDefaultShellEnvCacheFilePath();
    await mkdir(dirname(cachePath), { recursive: true });
    await writeFile(cachePath, "{not-valid-json", "utf8");

    const corrupt = captureLoginShellEnvSnapshotSync(
      { PATH: "/usr/bin:/bin" },
      { platform: "linux", skipBackgroundRefresh: true },
    );
    assert.equal(corrupt, null);
  } finally {
    resetLoginShellEnvCacheForTest();
    setDataBaseDir(null);
    await rm(baseDir, { recursive: true, force: true });
  }
});

test("refreshCachedLoginShellEnvSnapshotInBackground persists shell-env.json and enforces timeout", async () => {
  const baseDir = await mkdtemp(join(tmpdir(), "oorty-shell-env-bg-"));
  try {
    setDataBaseDir(baseDir);
    resetLoginShellEnvCacheForTest();

    const cachePath = getDefaultShellEnvCacheFilePath();
    let capturedTimeout: number | undefined;

    const refreshed = await refreshCachedLoginShellEnvSnapshotInBackground({
      baseEnv: { PATH: "/usr/bin:/bin" },
      platform: "linux",
      shellPath: "/bin/bash",
      cacheFilePath: cachePath,
      executeShell: async (_shellPath, _shellArgs, options) => {
        capturedTimeout = options.timeout;
        return "__OORTY_LOGIN_ENV_START__\0PATH=/custom/bin:/usr/bin\0CARGO_HOME=/tmp/.cargo\0__OORTY_LOGIN_ENV_END__\0";
      },
    });

    assert.equal(capturedTimeout, 1500);
    assert.deepEqual(refreshed, {
      PATH: "/custom/bin:/usr/bin",
      CARGO_HOME: "/tmp/.cargo",
    });

    const diskPayload = JSON.parse(await readFile(cachePath, "utf8")) as {
      version: number;
      env: Record<string, string>;
    };
    assert.equal(diskPayload.version, 1);
    assert.deepEqual(diskPayload.env, {
      PATH: "/custom/bin:/usr/bin",
      CARGO_HOME: "/tmp/.cargo",
    });

    // Clear in-memory cache and confirm sync capture picks up the persisted cache file
    resetLoginShellEnvCacheForTest();
    const loadedFromDisk = captureLoginShellEnvSnapshotSync(
      { PATH: "/usr/bin:/bin" },
      { platform: "linux", skipBackgroundRefresh: true },
    );
    assert.deepEqual(loadedFromDisk, {
      PATH: "/custom/bin:/usr/bin",
      CARGO_HOME: "/tmp/.cargo",
    });

    // Timeout path returns null cleanly without throwing
    resetLoginShellEnvCacheForTest();
    const timedOut = await refreshCachedLoginShellEnvSnapshotInBackground({
      baseEnv: { PATH: "/usr/bin:/bin" },
      platform: "linux",
      shellPath: "/bin/bash",
      cacheFilePath: cachePath,
      timeoutMs: 30,
      executeShell: (_shellPath, _shellArgs, options) =>
        new Promise((_resolve, reject) => {
          options.signal?.addEventListener(
            "abort",
            () => reject(new Error("aborted")),
            { once: true },
          );
        }),
    });
    assert.equal(timedOut, null);
  } finally {
    resetLoginShellEnvCacheForTest();
    setDataBaseDir(null);
    await rm(baseDir, { recursive: true, force: true });
  }
});
