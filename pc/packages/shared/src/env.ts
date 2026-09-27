import type { OortyRuntimeEnv } from "./runtimeEnv.js";

export type OortyEnv = "test" | "production";
/** 安装包身份：决定应用名、app id、Electron 数据目录与更新策略；与后端环境 `OortyEnv` 是两个轴。 */
export type OortyProductFlavor = "production" | "preview";
export type ArmsRumEnv = "local" | "prod";

// 非构建环境（如 e2e 测试的 mocha）下 define 不存在，用 typeof 检查 + fallback 避免 ReferenceError
declare const __OORTY_ENV__: string;
declare const __OORTY_PRODUCT_FLAVOR__: string;

export function normalizeOortyEnv(value: string | undefined): OortyEnv {
  return value?.trim().toLowerCase() === "production" ? "production" : "test";
}

export const OORTY_ENV = normalizeOortyEnv(
  typeof __OORTY_ENV__ !== "undefined" ? __OORTY_ENV__ : undefined,
);

/**
 * 身份缺省跟随后端环境（test → preview，production → production）。
 * 桌面构建通过 `OORTY_PREVIEW_IDENTITY=1` 显式注入 preview，得到连接生产后端的 Preview 包；
 * 未注入 define 的 bundle（web、CLI、测试）沿用旧的单轴语义。
 */
export function normalizeOortyProductFlavor(
  value: string | undefined,
  oortyEnv: OortyEnv,
): OortyProductFlavor {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "production" || normalized === "preview") {
    return normalized;
  }
  return oortyEnv === "production" ? "production" : "preview";
}

export const OORTY_PRODUCT_FLAVOR = normalizeOortyProductFlavor(
  typeof __OORTY_PRODUCT_FLAVOR__ !== "undefined" ? __OORTY_PRODUCT_FLAVOR__ : undefined,
  OORTY_ENV,
);
export const OORTY_APP_VERSION_ENV = "OORTY_APP_VERSION" as const;
export const OORTY_BUILD_COMMIT_ID_ENV = "OORTY_BUILD_COMMIT_ID" as const;

// ── 运行时环境变量（不经过编译打包，启动时从 process.env 读取） ──
// 启用调试模式，值为 inspect-brk 的端口号，如 OORTY_DEBUG=9230
export const RUNTIME_OORTY_DEBUG =
  typeof process !== "undefined" ? process.env.OORTY_DEBUG : undefined;

// Telemetry permanently disabled for Oorty PC (privacy-first, offline-ready)
export const OORTY_TELEMETRY_ENABLED: boolean = false;

/** 数仓事件上报端点：Oorty PC 禁用所有远程数仓上报 */
export const OORTY_TELEMETRY_REPORT_ENDPOINT = "";

/** ARMS RUM 接入端点：Oorty PC 禁用所有远程监控上报 */
export const OORTY_ARMS_RUM_ENDPOINT = "";

/** 将本地运行态与编译期 OORTY_ENV 映射为 ARMS 控制台识别的上报环境标签 */
export function mapOortyEnvToArmsRumEnv(runtimeEnv: OortyRuntimeEnv): ArmsRumEnv {
  return runtimeEnv !== "development" && OORTY_ENV === "production" ? "prod" : "local";
}
