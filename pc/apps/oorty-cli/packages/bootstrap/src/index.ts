// Bootstrap public API surface.

export * from "./app/create-app.js";
export type {
  ListOortySessionsOptions,
  PromptInput,
  ResolveLatestSessionOptions,
  ResumeOptions,
  RunOortyProtocolAgentOptions,
  SendInputOptions,
  SendInputResult,
  SetLocaleResult,
  SteerTurnOptions,
  SubmitPromptOptions,
  UserPromptInput,
  OortyApp,
  OortyAppOptions,
  OortyModelOption,
} from "./app/types.js";
export * from "./auth-login.js";
export {
  inspectOortyCustomCommand,
  listOortyCustomCommands,
  loadOortyCustomCommand,
} from "./custom-commands.js";
export type {
  InspectOortyCustomCommandOptions,
  ListOortyCustomCommandsOptions,
  OortyCustomCommandInspection,
} from "./custom-commands.js";
export { createModelAdapter } from "./model-factory.js";
export type { CreateModelAdapterOptions } from "./model-factory.js";
export { startProcessProviderRegistryRuntime } from "./app/process-provider-registry-runtime.js";
export type { ProcessProviderRegistryRuntimeOptions } from "./app/process-provider-registry-runtime.js";
export {
  addOortyPluginMarketplace,
  getOortyPluginsOverview,
  installOortyMarketplacePlugin,
  listOortyPlugins,
  removeOortyPluginMarketplace,
  resolveOortyPlugins,
  setOortyPluginEnabled,
  uninstallOortyMarketplacePlugin,
  updateOortyMarketplacePlugin,
  updateOortyPluginMarketplace,
  validateOortyPluginPath,
} from "./plugins.js";
export type {
  AddOortyMarketplaceOptions,
  InstallOortyMarketplacePluginOptions,
  ListOortyPluginsOptions,
  RemoveOortyMarketplaceOptions,
  ResolveOortyPluginsOptions,
  SetOortyPluginEnabledOptions,
  SetOortyPluginEnabledResult,
  UninstallOortyMarketplacePluginOptions,
  UpdateOortyMarketplaceOptions,
  UpdateOortyMarketplacePluginOptions,
  ValidateOortyPluginPathOptions,
  OortyAvailablePluginData,
  OortyInstalledPluginData,
  OortyMarketplaceSummaryData,
  OortyMarketplaceUpdateData,
  OortyPluginInstallData,
  OortyPluginUpdateData,
  OortyPluginsOverviewData,
} from "./plugins.js";
export { runOortyProtocolAgent } from "./oorty-protocol-entrypoint.js";
// Exposed for the CLI's --output-format stream-json: it needs the same event
// shape the protocol server emits, rather than inventing a second one.
export { mapSessionEvent } from "./oorty-protocol/session-mapper.js";
export { prepareOortyTelemetryEnv, shutdownOortyTelemetry } from "./telemetry-bootstrap.js";
export type { SessionTranscriptMessage, SessionTranscriptPart } from "./session-transcript.js";
export { listOortySessions, resolveLatestSession } from "./sessions.js";
export { inspectOortySkill, listOortySkills } from "./skills.js";
export type {
  InspectOortySkillOptions,
  ListOortySkillsOptions,
  OortySkillInspection,
} from "./skills.js";
// Exposed for the CLI's headless slash routing: it must decide "is this a real
// custom command?" with the *same* reserved-name gate the app facade's
// customCommandPromptResolver applies, or the two disagree and a reserved name
// reaches the model as literal prompt text. See prompt-command.ts.
export { isReservedOortySlashCommandName } from "./slash-command-surface.js";
export {
  grantWorkspaceHookTrust,
  inspectWorkspaceHookTrust,
  revokeWorkspaceHookTrustCli,
} from "./workspace-hook-trust-cli.js";
export type {
  WorkspaceHookTrustCliItem,
  WorkspaceHookTrustCliStatus,
  WorkspaceHookTrustCliTarget,
} from "./workspace-hook-trust-cli.js";
