import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OortyStdioTapDevState } from "@oorty/shared";
import { getAppConfigDir } from "#src/paths.js";
import { isEffectiveDevelopmentNodeEnv } from "#src/runtime-tools/nodeEnv.js";

interface OortyStdioTapStateFile {
  enabled?: boolean;
}

function isOortyStdioTapDevVisible(): boolean {
  return isEffectiveDevelopmentNodeEnv();
}

function getOortyStdioTapDevDir(): string {
  return join(getAppConfigDir(), "dev");
}

export function getOortyStdioTapDevLogDir(): string {
  return join(getOortyStdioTapDevDir(), "stdio-traffic");
}

function getOortyStdioTapDevStatePath(): string {
  return join(getOortyStdioTapDevDir(), "oorty-stdio-tap.json");
}

function readStateFile(path: string): OortyStdioTapStateFile {
  if (!existsSync(path)) {
    return {};
  }

  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as OortyStdioTapStateFile) : {};
  } catch {
    return {};
  }
}

export function readOortyStdioTapDevState(): OortyStdioTapDevState {
  const visible = isOortyStdioTapDevVisible();
  const statePath = getOortyStdioTapDevStatePath();
  const fileState = readStateFile(statePath);
  return {
    enabled: visible && fileState.enabled === true,
    visible,
    logDir: getOortyStdioTapDevLogDir(),
    statePath,
  };
}

export function setOortyStdioTapDevEnabled(enabled: boolean): OortyStdioTapDevState {
  const visible = isOortyStdioTapDevVisible();
  const statePath = getOortyStdioTapDevStatePath();
  mkdirSync(getOortyStdioTapDevDir(), { recursive: true });
  writeFileSync(
    statePath,
    `${JSON.stringify(
      {
        // 开发态 stdio 抓包是高频原始协议帧，只能通过显式开关写旁路文件，避免误进生产日志。
        enabled: visible && enabled,
        updatedAt: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
  );
  return readOortyStdioTapDevState();
}
