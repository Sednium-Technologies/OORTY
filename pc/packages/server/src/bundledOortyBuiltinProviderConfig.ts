import { materializeOortyBuiltinProviderConfig } from "@oorty/services/node";

declare const __OORTY_BUILTIN_PROVIDER_CONFIG_JSON__: string | undefined;

interface MaterializeBundledOortyBuiltinProviderConfigOptions {
  readonly environmentConfigRoot: string;
  readonly content: string;
}

/** 返回构建时嵌入远端 Server 的 Oorty Built-in Provider Config。 */
export function readBundledOortyBuiltinProviderConfig(): string {
  if (typeof __OORTY_BUILTIN_PROVIDER_CONFIG_JSON__ !== "string") {
    throw new Error("当前构建未嵌入 Oorty Built-in Provider Config");
  }
  return __OORTY_BUILTIN_PROVIDER_CONFIG_JSON__;
}

/**
 * 将 Oorty Built-in Config 原子物化到所属环境的固定资源副本。
 * 升级前退出旧进程；不保留按内容 hash 增长的历史文件。
 */
export async function materializeBundledOortyBuiltinProviderConfig(
  options: MaterializeBundledOortyBuiltinProviderConfigOptions,
): Promise<string> {
  return materializeOortyBuiltinProviderConfig(options);
}
