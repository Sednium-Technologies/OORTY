export type OortyAgentBinaryKind = "native-binary";

export interface OortyAgentRuntimeDescriptor {
  binaryKind: OortyAgentBinaryKind;
  binaryEnvVar: string;
  bundledResourceDir: string;
  version: string;
  spawnArgs: string[];
  nativeConfigDir: string;
  nativeConfigFileName: string;
  missingBinaryMessage: string;
  resolveEntrySegments(platform: string): string[];
  /**
   * 桌面端把 agent 的 JS bundle（oorty.cjs）打进 resources/glm，由 app 内置的 Electron Node runtime
   * （ELECTRON_RUN_AS_NODE）直接执行，避免再随包内置一份独立 Node 二进制。
   * 这里只放纯 JS 入口文件名，平台无关（与 resolveEntrySegments 的原生二进制路径平行）。
   */
  nodeBundleEntryFile: string;
  resolveNodeBundleSegments(): string[];
}

export function resolvePlatformBinaryName(binaryName: string, platform: string): string {
  return platform === "win32" ? `${binaryName}.exe` : binaryName;
}

export const OORTY_AGENT_RUNTIME: OortyAgentRuntimeDescriptor = {
  binaryKind: "native-binary",
  binaryEnvVar: "GLM_BINARY_PATH",
  bundledResourceDir: "glm",
  version: "0.13.3",
  spawnArgs: ["app-server", "--stdio"],
  nativeConfigDir: ".oorty/cli",
  nativeConfigFileName: "config.json",
  missingBinaryMessage:
    "[Oorty Agent] Agent binary not found. Set OORTY_AGENT_BINARY_PATH or start an external terminal agent (e.g. opencode, commandcode, or oorty app-server).",
  resolveEntrySegments: (platform) => [resolvePlatformBinaryName("oorty-agent", platform)],
  nodeBundleEntryFile: "oorty.cjs",
  resolveNodeBundleSegments() {
    return [this.nodeBundleEntryFile];
  },
};

export function getOortyAgentRuntime(): OortyAgentRuntimeDescriptor {
  return OORTY_AGENT_RUNTIME;
}
