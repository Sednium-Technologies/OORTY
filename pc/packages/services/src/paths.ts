/* path 规则集中维护：旧 task 快照与 provider 配置路径仍在这里收口。 */
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { cp } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, join, win32 } from "node:path";
import { homedir } from "node:os";
import {
  DATA_BASE_DIR_FORBIDDEN_WINDOWS_INSTALL_DIR_ERROR_CODE,
  SEDNIUM_BRAND,
} from "@oorty/shared";

let _dataBaseDir: string | null = null;
export const OORTY_WINDOWS_APP_INSTALL_DIR_ENV = "OORTY_WINDOWS_APP_INSTALL_DIR";
const envDataBaseDir = process.env.OORTY_DATA_BASE_DIR?.trim() || null;
const defaultDataBaseDir = process.env.HOME?.trim() || homedir();

interface DataBaseDirTargetValidationOptions {
  platform?: NodeJS.Platform | string;
  env?: Record<string, string | undefined>;
  appInstallDir?: string | null;
}

type DataBaseDirTargetValidationResult =
  | { ok: true }
  | {
      ok: false;
      code: typeof DATA_BASE_DIR_FORBIDDEN_WINDOWS_INSTALL_DIR_ERROR_CODE;
      forbiddenDir: string;
    };

/** Set the base directory for app data (replaces homedir() prefix). */
export function setDataBaseDir(dir: string | null): void {
  _dataBaseDir = dir?.trim() || null;
}

/** Get the current base directory. Priority: setDataBaseDir() > env OORTY_DATA_BASE_DIR > homedir(). */
export function getDataBaseDir(): string {
  if (_dataBaseDir) return _dataBaseDir;
  if (envDataBaseDir) return envDataBaseDir;
  // 服务实例会启动后台刷新任务；若每次调用都动态读取 HOME，
  // 测试或宿主切换环境变量后，旧实例可能把数据写到新实例目录。
  return defaultDataBaseDir;
}

function shouldCopyLegacyDataEntry(source: string): boolean {
  const sourceName = basename(source);
  if (sourceName === "setting.json.lock" || sourceName.startsWith("setting.json.")) {
    return false;
  }
  try {
    if (lstatSync(source).isSymbolicLink()) return false;
  } catch {
    // Allow cp to handle stat failures.
  }
  return true;
}

/**
 * Silently migrate ~/.zcode -> ~/.oorty once when .oorty is absent or empty,
 * guarded by the .migrated-from-zcode sentinel file.
 */
export function resolveOrMigrateOortyDataRootDir(baseDir: string = getDataBaseDir()): string {
  const primaryDir = join(baseDir, SEDNIUM_BRAND.primaryDataDir);
  const legacyDir = join(baseDir, SEDNIUM_BRAND.legacyDataDir);
  const sentinelPath = join(primaryDir, SEDNIUM_BRAND.migratedSentinelFile);

  if (existsSync(sentinelPath)) {
    return primaryDir;
  }

  let primaryMissingOrEmpty = !existsSync(primaryDir);
  if (!primaryMissingOrEmpty) {
    try {
      primaryMissingOrEmpty = readdirSync(primaryDir).length === 0;
    } catch {
      primaryMissingOrEmpty = false;
    }
  }

  if (primaryMissingOrEmpty && existsSync(legacyDir)) {
    try {
      mkdirSync(primaryDir, { recursive: true });
      cpSync(legacyDir, primaryDir, {
        recursive: true,
        force: false,
        filter: shouldCopyLegacyDataEntry,
      });
      writeFileSync(sentinelPath, `${new Date().toISOString()}\n`, "utf8");
    } catch {
      // Best-effort silent migration; avoid crashing path resolution on read-only FS.
    }
  }

  return primaryDir;
}

/** {dataBaseDir}/.oorty */
export function getOortyDataRootDir(): string {
  return resolveOrMigrateOortyDataRootDir(getDataBaseDir());
}

/** 非项目对话共享的真实工作目录；默认 ~/.oorty/workspace/default。 */
export function getConversationWorkspaceDir(): string {
  return join(getOortyDataRootDir(), "workspace", "default");
}

/** {dataBaseDir}/.oorty/v2 */
export function getAppConfigDir(): string {
  return join(getOortyDataRootDir(), "v2");
}

function readEnvValue(env: Record<string, string | undefined>, key: string): string | undefined {
  const direct = env[key]?.trim();
  if (direct) {
    return direct;
  }

  const lowerKey = key.toLowerCase();
  for (const [candidateKey, value] of Object.entries(env)) {
    if (candidateKey.toLowerCase() !== lowerKey) {
      continue;
    }
    const trimmed = value?.trim();
    if (trimmed) {
      return trimmed;
    }
  }

  return undefined;
}

function normalizeWindowsComparablePath(pathValue: string): string | null {
  const trimmed = pathValue.trim();
  if (!trimmed) {
    return null;
  }

  const normalized = win32.normalize(trimmed).replace(/[\\/]+$/, "");
  if (!normalized) {
    return null;
  }

  return win32
    .resolve(normalized)
    .replace(/[\\/]+$/, "")
    .toLowerCase();
}

function isWindowsPathEqualOrInside(pathValue: string, rootValue: string): boolean {
  const normalizedPath = normalizeWindowsComparablePath(pathValue);
  const normalizedRoot = normalizeWindowsComparablePath(rootValue);
  if (!normalizedPath || !normalizedRoot) {
    return false;
  }

  return normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}\\`);
}

function collectWindowsForbiddenAppInstallDirs(
  options: Required<Pick<DataBaseDirTargetValidationOptions, "env">> &
    Pick<DataBaseDirTargetValidationOptions, "appInstallDir">,
): string[] {
  const env = options.env;
  const programFiles = readEnvValue(env, "ProgramFiles");
  const programFilesX86 = readEnvValue(env, "ProgramFiles(x86)");
  const programW6432 = readEnvValue(env, "ProgramW6432");
  const localAppData = readEnvValue(env, "LOCALAPPDATA");
  const candidates = [
    options.appInstallDir,
    readEnvValue(env, OORTY_WINDOWS_APP_INSTALL_DIR_ENV),
    programFiles ? win32.join(programFiles, "Oorty") : null,
    programFilesX86 ? win32.join(programFilesX86, "Oorty") : null,
    programW6432 ? win32.join(programW6432, "Oorty") : null,
    localAppData ? win32.join(localAppData, "Programs", "Oorty") : null,
  ];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const candidate of candidates) {
    const normalized =
      typeof candidate === "string" ? normalizeWindowsComparablePath(candidate) : null;
    if (!candidate || !normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(candidate);
  }

  return result;
}

export function validateDataBaseDirTarget(
  targetBaseDir: string,
  options: DataBaseDirTargetValidationOptions = {},
): DataBaseDirTargetValidationResult {
  if ((options.platform ?? process.platform) !== "win32") {
    return { ok: true };
  }

  for (const forbiddenDir of collectWindowsForbiddenAppInstallDirs({
    env: options.env ?? process.env,
    appInstallDir: options.appInstallDir ?? null,
  })) {
    if (isWindowsPathEqualOrInside(targetBaseDir, forbiddenDir)) {
      return {
        ok: false,
        code: DATA_BASE_DIR_FORBIDDEN_WINDOWS_INSTALL_DIR_ERROR_CODE,
        forbiddenDir,
      };
    }
  }

  return { ok: true };
}

export function getExportLogStageDir(): string {
  return join(getOortyDataRootDir(), "export-log-stage");
}

export function getExportLogDir(): string {
  return join(getOortyDataRootDir(), "export-log");
}

export function getFeedbackRootDir(): string {
  return join(getOortyDataRootDir(), "feedback");
}

export function getFeedbackAttachmentDir(): string {
  return join(getFeedbackRootDir(), "attachments");
}

export function getFeedbackLogArchiveDir(): string {
  return join(getFeedbackRootDir(), "logs");
}

export function getGitCheckpointIndexRootDir(): string {
  return join(getOortyDataRootDir(), "git-checkpoint-index");
}

/** ~/.oorty/v2/tasks-index.sqlite */
export function getTasksIndexDatabasePath(): string {
  return join(getAppConfigDir(), "tasks-index.sqlite");
}

/** workspace 级身份键：远程优先使用 workspaceIdentity，本地回退 workspacePath。 */
function getWorkspaceKey(workspacePath: string, workspaceIdentity?: string): string {
  return workspaceIdentity?.trim() || workspacePath;
}

/** 与 Oorty session 持久化一致：使用 workspaceKey 的 SHA-256 前 12 位 */
export function getWorkspaceHash(workspacePath: string, workspaceIdentity?: string): string {
  return createHash("sha256")
    .update(getWorkspaceKey(workspacePath, workspaceIdentity))
    .digest("hex")
    .slice(0, 12);
}

/** ~/.oorty/v2/sessions/{workspaceHash} */
function getTaskSessionDir(workspacePath: string, workspaceIdentity?: string): string {
  return join(getAppConfigDir(), "sessions", getWorkspaceHash(workspacePath, workspaceIdentity));
}

/** ~/.oorty/v2/sessions/{workspaceHash}/{taskId}.json */
export function getLegacyTaskSessionSnapshotPath(
  workspacePath: string,
  taskId: string,
  workspaceIdentity?: string,
): string {
  return join(getTaskSessionDir(workspacePath, workspaceIdentity), `${taskId}.json`);
}

/** ~/.oorty/v2/sessions/{workspaceHash}/{taskId}.deleted.json */
export function getLegacyDeletedTaskSessionSnapshotPath(
  workspacePath: string,
  taskId: string,
  workspaceIdentity?: string,
): string {
  return join(getTaskSessionDir(workspacePath, workspaceIdentity), `${taskId}.deleted.json`);
}

/**
 * Copy the .oorty/v2 data directory (or legacy .zcode/v2 if .oorty/v2 is absent)
 * from one base dir to another.
 * Excludes setting.json and its transient atomic-write siblings — bootstrap
 * state must only live at the default homedir location.
 */
export async function copyDataDirectory(oldBaseDir: string, newBaseDir: string): Promise<void> {
  const primaryOldDir = join(oldBaseDir, SEDNIUM_BRAND.primaryDataDir, "v2");
  const legacyOldDir = join(oldBaseDir, SEDNIUM_BRAND.legacyDataDir, "v2");
  const oldDir = existsSync(primaryOldDir) || !existsSync(legacyOldDir) ? primaryOldDir : legacyOldDir;
  const newDir = join(newBaseDir, SEDNIUM_BRAND.primaryDataDir, "v2");
  await cp(oldDir, newDir, {
    recursive: true,
    force: false,
    filter: (source) => {
      const sourceName = basename(source);
      if (sourceName === "setting.json" || sourceName.startsWith("setting.json.")) {
        return false;
      }
      try {
        if (lstatSync(source).isSymbolicLink()) return false;
      } catch {
        // Allow cp to handle lstat errors.
      }
      return true;
    },
  });
}

export const copyZcodeDataDir = copyDataDirectory;
