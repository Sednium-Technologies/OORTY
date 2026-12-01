import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SEDNIUM_BRAND } from "@oorty/shared";
import {
  getAppConfigDir,
  getOortyDataRootDir,
  resolveOrMigrateOortyDataRootDir,
  setDataBaseDir,
} from "../src/paths.js";

test("paths resolves .oorty root and migrates legacy .zcode idempotently", async () => {
  const baseDir = await mkdtemp(join(tmpdir(), "oorty-paths-test-"));
  try {
    // Fresh directory resolves to .oorty without creating a migration sentinel.
    setDataBaseDir(baseDir);
    const freshRoot = getOortyDataRootDir();
    assert.equal(freshRoot, join(baseDir, SEDNIUM_BRAND.primaryDataDir));
    assert.equal(getAppConfigDir(), join(baseDir, SEDNIUM_BRAND.primaryDataDir, "v2"));
    assert.equal(existsSync(join(freshRoot, SEDNIUM_BRAND.migratedSentinelFile)), false);

    // Populate legacy .zcode directory (including a lock file that must be skipped).
    const legacyDir = join(baseDir, SEDNIUM_BRAND.legacyDataDir);
    mkdirSync(join(legacyDir, "v2"), { recursive: true });
    writeFileSync(join(legacyDir, "v2", "config.json"), '{"theme":"dark"}', "utf8");
    writeFileSync(join(legacyDir, "setting.json.lock"), "locked", "utf8");

    const migratedRoot = resolveOrMigrateOortyDataRootDir(baseDir);
    assert.equal(migratedRoot, freshRoot);
    assert.equal(
      readFileSync(join(migratedRoot, "v2", "config.json"), "utf8"),
      '{"theme":"dark"}',
    );
    assert.equal(existsSync(join(migratedRoot, "setting.json.lock")), false);
    const sentinelPath = join(migratedRoot, SEDNIUM_BRAND.migratedSentinelFile);
    assert.equal(existsSync(sentinelPath), true);
    const firstSentinelContent = readFileSync(sentinelPath, "utf8");

    // Mutate .zcode and .oorty; calling resolveOrMigrateOortyDataRootDir again must be a no-op.
    writeFileSync(join(legacyDir, "v2", "config.json"), '{"theme":"legacy-new"}', "utf8");
    writeFileSync(join(legacyDir, "v2", "late-file.txt"), "should-not-copy", "utf8");
    writeFileSync(join(migratedRoot, "v2", "config.json"), '{"theme":"oorty-edited"}', "utf8");

    const secondPassRoot = resolveOrMigrateOortyDataRootDir(baseDir);
    assert.equal(secondPassRoot, migratedRoot);
    assert.equal(
      readFileSync(join(migratedRoot, "v2", "config.json"), "utf8"),
      '{"theme":"oorty-edited"}',
    );
    assert.equal(existsSync(join(migratedRoot, "v2", "late-file.txt")), false);
    assert.equal(readFileSync(sentinelPath, "utf8"), firstSentinelContent);
  } finally {
    setDataBaseDir(null);
    await rm(baseDir, { recursive: true, force: true });
  }
});

test("paths does not overwrite an existing non-empty .oorty directory from .zcode", async () => {
  const baseDir = await mkdtemp(join(tmpdir(), "oorty-paths-existing-test-"));
  try {
    const primaryDir = join(baseDir, SEDNIUM_BRAND.primaryDataDir);
    const legacyDir = join(baseDir, SEDNIUM_BRAND.legacyDataDir);
    mkdirSync(join(primaryDir, "v2"), { recursive: true });
    mkdirSync(join(legacyDir, "v2"), { recursive: true });
    writeFileSync(join(primaryDir, "v2", "config.json"), '{"origin":"oorty"}', "utf8");
    writeFileSync(join(legacyDir, "v2", "config.json"), '{"origin":"zcode"}', "utf8");
    writeFileSync(join(legacyDir, "v2", "extra.txt"), "legacy-only", "utf8");

    const resolved = resolveOrMigrateOortyDataRootDir(baseDir);
    assert.equal(resolved, primaryDir);
    assert.equal(
      readFileSync(join(primaryDir, "v2", "config.json"), "utf8"),
      '{"origin":"oorty"}',
    );
    assert.equal(existsSync(join(primaryDir, "v2", "extra.txt")), false);
    assert.equal(existsSync(join(primaryDir, SEDNIUM_BRAND.migratedSentinelFile)), false);
  } finally {
    await rm(baseDir, { recursive: true, force: true });
  }
});
