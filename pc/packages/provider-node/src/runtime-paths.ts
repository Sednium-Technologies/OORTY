export const OORTY_BUILTIN_PROVIDER_CONFIG_FILE_ENV = "OORTY_BUILTIN_PROVIDER_CONFIG_FILE";
export const OORTY_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE_ENV =
  "OORTY_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE";
export const OORTY_PERSONAL_PROVIDER_CONFIG_FILE_ENV = "OORTY_PERSONAL_PROVIDER_CONFIG_FILE";
export const PERSONAL_PROVIDER_CONFIG_FILE_NAME = "provider_config.json";

export interface NodeProviderRuntimePaths {
  readonly oortyBuiltinFilePath: string;
  readonly personalFilePath: string;
}

export function createNodeProviderRuntimePathEnv(
  paths: NodeProviderRuntimePaths,
): Record<string, string> {
  return {
    [OORTY_BUILTIN_PROVIDER_CONFIG_FILE_ENV]: paths.oortyBuiltinFilePath,
    [OORTY_PERSONAL_PROVIDER_CONFIG_FILE_ENV]: paths.personalFilePath,
  };
}

export function resolveNodeProviderRuntimePaths(
  env: Readonly<Record<string, string | undefined>>,
): NodeProviderRuntimePaths | null {
  const oortyBuiltinFilePath = env[OORTY_BUILTIN_PROVIDER_CONFIG_FILE_ENV]?.trim();
  const personalFilePath = env[OORTY_PERSONAL_PROVIDER_CONFIG_FILE_ENV]?.trim();
  if (!oortyBuiltinFilePath && !personalFilePath) return null;
  if (!oortyBuiltinFilePath || !personalFilePath) {
    throw new Error("Oorty Built-in 与 Personal Provider Config 路径必须同时提供");
  }
  return Object.freeze({ oortyBuiltinFilePath, personalFilePath });
}
