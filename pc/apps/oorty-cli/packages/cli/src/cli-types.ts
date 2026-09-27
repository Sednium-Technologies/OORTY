import type { TuiReadClipboardImage, TuiWriteClipboardText } from "@oorty/tui";
import type { UiLocale } from "@oorty/i18n";
import type { Logger } from "@oorty/contracts";
import type {
  createManagedCdpBrowserRuntime,
  ManagedCdpBrowserRuntimeOptions,
} from "@oorty/adapters/browser";
import type {
  createModelAdapter,
  createOortyApp,
  CreateModelAdapterOptions,
  configureCodingPlanApiKey,
  ConfigureCodingPlanApiKeyOptions,
  inspectOortySkill,
  inspectWorkspaceHookTrust,
  grantWorkspaceHookTrust,
  revokeWorkspaceHookTrustCli,
  inspectOortyCustomCommand,
  InspectOortyCustomCommandOptions,
  InspectOortySkillOptions,
  loginOortyCli,
  loginBigmodelCodingPlan,
  LoginBigmodelCodingPlanOptions,
  LoginOortyCliOptions,
  listOortyCustomCommands,
  ListOortyCustomCommandsOptions,
  loadOortyCustomCommand,
  listOortySessions,
  listOortySkills,
  ListOortySessionsOptions,
  ListOortySkillsOptions,
  logoutOortyCli,
  LogoutOortyCliOptions,
  resolveLatestSession,
  ResolveLatestSessionOptions,
  RunOortyProtocolAgentOptions,
  prepareOortyTelemetryEnv,
  startProcessProviderRegistryRuntime,
  shutdownOortyTelemetry,
  OortyAppOptions,
} from "@oorty/bootstrap";
import type { CliEnv, DotenvLoadResult, LoadCliDotenvOptions } from "./env.js";
import type { PluginsCommandOverrides } from "./plugins-command.js";
import type { CliShutdownProcess } from "./shutdown.js";
import type { resolveWorkspaceGitBranch } from "./tui-workspace-git.js";

export type BootstrapModule = typeof import("@oorty/bootstrap");

export interface RunDependencies extends PluginsCommandOverrides {
  protocolLifecycle?: RunOortyProtocolAgentOptions["lifecycle"];
  protocolInput?: NodeJS.ReadableStream;
  createManagedCdpBrowserRuntime?: (
    options?: ManagedCdpBrowserRuntimeOptions,
  ) => ReturnType<typeof createManagedCdpBrowserRuntime>;
  createModelAdapter?: (
    options?: CreateModelAdapterOptions,
  ) => ReturnType<typeof createModelAdapter>;
  createOortyApp?: (
    options?: OortyAppOptions,
  ) => Awaited<ReturnType<typeof createOortyApp>> | ReturnType<typeof createOortyApp>;
  /**
   * Session-event shaper for --output-format stream-json. Defaults to the
   * bootstrap module's, which is also what the protocol server uses; injectable
   * so a caller that supplies its own `createOortyApp` (tests, embedders) can
   * still stream, since the bootstrap module is not loaded on that path.
   */
  mapSessionEvent?: BootstrapModule["mapSessionEvent"];
  cwd?: () => string;
  env?: CliEnv;
  inspectSkill?: (options: InspectOortySkillOptions) => ReturnType<typeof inspectOortySkill>;
  inspectWorkspaceHookTrust?: typeof inspectWorkspaceHookTrust;
  grantWorkspaceHookTrust?: typeof grantWorkspaceHookTrust;
  revokeWorkspaceHookTrustCli?: typeof revokeWorkspaceHookTrustCli;
  inspectCustomCommand?: (
    options: InspectOortyCustomCommandOptions,
  ) => ReturnType<typeof inspectOortyCustomCommand>;
  loginOortyCli?: (options?: LoginOortyCliOptions) => ReturnType<typeof loginOortyCli>;
  loginBigmodelCodingPlan?: (
    options?: LoginBigmodelCodingPlanOptions,
  ) => ReturnType<typeof loginBigmodelCodingPlan>;
  configureCodingPlanApiKey?: (
    options: ConfigureCodingPlanApiKeyOptions,
  ) => ReturnType<typeof configureCodingPlanApiKey>;
  loadDotenv?: (options?: LoadCliDotenvOptions) => DotenvLoadResult;
  prepareOortyTelemetryEnv?: typeof prepareOortyTelemetryEnv;
  projectConfigPath?: string;
  listSessions?: (options: ListOortySessionsOptions) => ReturnType<typeof listOortySessions>;
  listCustomCommands?: (
    options: ListOortyCustomCommandsOptions,
  ) => ReturnType<typeof listOortyCustomCommands>;
  loadCustomCommand?: (
    options: InspectOortyCustomCommandOptions,
  ) => ReturnType<typeof loadOortyCustomCommand>;
  // headless slash 路由要和 app facade 的保留名 gate 用同一个判据；默认取 bootstrap 的，
  // 注入点只为让单测不必拉起整个 bootstrap 模块。见 prompt-command.ts。
  isReservedSlashCommandName?: BootstrapModule["isReservedOortySlashCommandName"];
  listSkills?: (options: ListOortySkillsOptions) => ReturnType<typeof listOortySkills>;
  logger?: Logger;
  readClipboardImage?: TuiReadClipboardImage;
  writeClipboardText?: TuiWriteClipboardText;
  resolveLatestSession?: (
    options: ResolveLatestSessionOptions,
  ) => ReturnType<typeof resolveLatestSession>;
  resolveWorkspaceGitBranch?: typeof resolveWorkspaceGitBranch;
  logoutOortyCli?: (options?: LogoutOortyCliOptions) => ReturnType<typeof logoutOortyCli>;
  runOortyProtocolAgent?: (options?: RunOortyProtocolAgentOptions) => Promise<void>;
  runTui?: typeof import("@oorty/tui").runTui;
  skipUserConfig?: boolean;
  userConfigPath?: string;
  exitProcess?: (code: number) => void;
  shutdownCleanupTimeoutMs?: number;
  shutdownProcess?: CliShutdownProcess;
  startProcessProviderRegistryRuntime?: typeof startProcessProviderRegistryRuntime;
  shutdownOortyTelemetry?: typeof shutdownOortyTelemetry;
}

export type CliPermissionMode = "build" | "plan" | "edit" | "yolo";
export type CliRuntimeMode = CliPermissionMode | "auto";

export interface CliModeState {
  current?: CliRuntimeMode;
  override?: CliPermissionMode;
}

export interface CliTargetRequest {
  objective: string;
  replaceExisting: boolean;
}

export type ModeCapableApp = Awaited<ReturnType<typeof createOortyApp>> & {
  getMode?: () => CliRuntimeMode;
  setLocale?: (locale: UiLocale) => Promise<{ locale: "en-US" | "zh-CN" }>;
  setMode?: (mode: CliRuntimeMode) => Promise<{ mode: CliRuntimeMode }>;
};

export interface CliResumeRequest {
  continueSession: boolean;
  resumeSessionId?: string;
}
