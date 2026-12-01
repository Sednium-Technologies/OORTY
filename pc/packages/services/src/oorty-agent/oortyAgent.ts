import type { BackgroundBashOutputResult, SessionDebugSnapshot, SystemOneConfig } from "@oorty/shared";
/* eslint-disable max-lines -- Oorty agent service 接口集中声明 protocol/session/workspace 方法，拆分会增加 service descriptor 迁移成本。 */
import type { Event, IDisposable } from "@oorty/rpc";
import { ServiceChannels } from "@oorty/shared";
import type { AppUsageRange, AppUsageSnapshot, OortyTaskTokenUsageResult } from "@oorty/shared";
import type { OortyAutomation, OortyAutomationRun } from "@oorty/shared";
import type {
  OortyStorageStartupState,
  OortyDeliveryKind,
  OortyAgentMcpServer,
  OortyBackgroundTurnAttribution,
  TraceId,
  OortySessionCompactResult,
  OortySessionGoalAction,
  OortySessionGoalResult,
  OortyMessageWithParts,
  ModelSelection,
  OortySessionImportHistory,
  OortyPermissionRequestParams,
  AgentLaneResourceSample,
  OortyMcpTelemetryEvent,
  OortyMcpResourceSample,
  OortyToolExecResource,
  OortyProcessChildProcess,
  OortyMcpListResult,
  OortyPluginsListResult,
  OortyPluginsOverviewResult,
  OortyPluginsMarketplaceMutationResult,
  OortyPluginsInstallResult,
  OortyPluginsReferenceCatalogResult,
  OortySkillsReferenceCatalogResult,
  OortyWorkflowsDeleteResult,
  OortyWorkflowsGetResult,
  OortyWorkflowsListResult,
  OortyWorkflowsMoveResult,
  OortyWorkflowsRunsResult,
  OortyWorkflowsUpdateMetaResult,
  OortyPluginsUninstallResult,
  OortyPluginsRestoreBuiltinResult,
  OortyPluginsConfigureResult,
  OortyPluginsDescribeResult,
  OortyPluginsValidateResult,
  OortyPluginsSetEnabledResult,
  OortyPluginsCancelOperationResult,
  OortyPluginOperationProgressNotification,
  OortyProviderTestModelConnectivityParams,
  OortyProviderTestModelConnectivityResult,
  OortyUserInputRequestParams,
  OortyUserInputResponse,
  OortySessionEvent,
  OortySessionInfo,
  OortySessionMode,
  OortySessionPersistence,
  OortySessionSendResult,
  OortySessionRequestRuntimePreferencesParams,
  OortySessionRuntimePreferencesResult,
  OortySessionStateSnapshot,
  OortySessionSubagentsResult,
  OortyStateUpdatedNotification,
  OortyTaskClientMode,
  OortyBrowserAmbientContext,
  OortyWorkspacePresentation,
  OortyWorkspaceGenerateTextResult,
  OortyWorkspaceGenerateTextParams,
  OortyWorkspaceHookTrustGrantResult,
  OortyAutomationBotDeliveryTarget,
  SystemOneVerdict,
} from "@oorty/shared";
import type {
  ClientHello,
  CommandAck,
  CommandEnvelope,
  CommandKey,
  CommandsQueryResult,
  ConversationTopicWireCandidate,
  ConversationTelemetryFact,
  CuaPermissionObservation,
  ConversationRowTarget,
  HelloMessage,
  SessionsIndexTopicWireCandidate,
  V4AttachmentBeginResult,
  V4AttachmentChunkResult,
  V4AttachmentCommitResult,
  V4AttachmentPreviewSourceResult,
  V4AttachmentReadResult,
  V4ConversationAttachmentReadResult,
  V4ConversationAttachmentStatResult,
  V4ConnectionFlowState,
  V4ConversationFileChangesResult,
  V4ConversationFileRewindPreviewResult,
  V4ConversationPlansResult,
  V4ConversationWorkflowRunEventsResult,
  V4ConversationWorkflowRunArtifactDataResult,
  V4ConversationWorkflowRunArtifactReadResult,
  V4ConversationWorkflowRunArtifactsResult,
  V4ConversationWorkflowRunNodeResultResult,
  V4ConversationWorkflowRunWorkspaceResult,
  V4ConversationWorkflowRunsResult,
  V4ConversationRowsRangeResult,
  V4ConversationResyncResult,
  V4ConversationSubscribeResult,
  V4SessionsIndexSubscribeResult,
  V4WorkspaceConfigSubscribeResult,
  WorkspaceConfigTopicWireCandidate,
} from "@oorty/shared/oorty-protocol-v4";
import { createServiceDescriptor } from "../descriptors.js";

export * from "./oortyAgentPluginParams.js";
export * from "./oortyAgentWorkflowParams.js";
import type {
  OortyAgentAddPluginMarketplaceParams,
  OortyAgentAutomationIdParams,
  OortyAgentCancelPluginOperationParams,
  OortyAgentConfigurePluginParams,
  OortyAgentResetPluginConfigParams,
  OortyAgentCreateAutomationParams,
  OortyAgentDeleteAutomationRunParams,
  OortyAgentDescribePluginParams,
  OortyAgentInstallPluginParams,
  OortyAgentListMcpServerStatusesParams,
  OortyAgentPluginViewParams,
  OortyAgentPluginReferenceCatalogParams,
  OortyAgentSkillReferenceCatalogParams,
  OortyAgentResolveSuggestedPluginReferenceParams,
  OortyAgentRemovePluginMarketplaceParams,
  OortyAgentRestoreBuiltinPluginParams,
  OortyAgentSetPluginEnabledParams,
  OortyAgentSetAutomationEnabledParams,
  OortyAgentUninstallPluginParams,
  OortyAgentUpdatePluginMarketplaceParams,
  OortyAgentUpdatePluginParams,
  OortyAgentUpdateAutomationParams,
  OortyAgentValidatePluginParams,
  OortyAgentWorkspaceTarget,
} from "./oortyAgentPluginParams.js";
import type {
  OortyAgentDeleteSavedWorkflowParams,
  OortyAgentGetSavedWorkflowParams,
  OortyAgentListSavedWorkflowRunsParams,
  OortyAgentListSavedWorkflowsParams,
  OortyAgentMoveSavedWorkflowParams,
  OortyAgentUpdateSavedWorkflowMetaParams,
} from "./oortyAgentWorkflowParams.js";

export interface OortyAgentSessionTarget extends OortyAgentWorkspaceTarget {
  sessionId: string;
}

export interface OortyAgentResumeSessionParams extends OortyAgentSessionTarget {
  model?: ModelSelection;
  thoughtLevel?: string;
  mcpServers?: OortyAgentMcpServer[];
  // 冷恢复会重建 runtime，工具面隔离必须和 create 保持同一安全边界（CUA 只放行 oorty-cua 工具、
  // 禁 Bash 等）。否则 resume 后模型可见工具面/执行权限会比创建时更宽。
  toolAllowlist?: string[];
  toolDenylist?: string[];
}

export interface OortyAgentInitializeResult {
  available: boolean;
  workspaceKey: string;
  protocolName?: string;
  protocolVersion?: number;
  transportKind?: "stdio" | "websocket";
  reason?: string;
  reasonCode?: "provider_not_ready";
}

export interface OortyAgentRunAutomationNowResult {
  status: "queued" | "duplicate";
}

export interface OortyAgentWorkspaceRuntimeIdentity {
  generation: number;
  identity: string;
  processId?: number;
  workspaceKey: string;
}

export const OORTY_AGENT_RUNTIME_UNAVAILABLE_CODE = "OORTY_AGENT_RUNTIME_UNAVAILABLE";

export type OortyAgentRuntimePolicy = "start-if-needed" | "existing-only";

export interface OortyAgentRuntimeLifecycleEvent extends OortyAgentWorkspaceTarget {
  workspaceKey: string;
  runtimeIdentity: OortyAgentWorkspaceRuntimeIdentity;
  state: "available" | "unavailable";
}

export type OortyAgentCuaPermissionObservation = CuaPermissionObservation &
  OortyAgentWorkspaceTarget;

export interface OortyAgentCreateSessionParams extends OortyAgentWorkspaceTarget {
  sessionId?: string;
  sessionTraceId?: TraceId;
  parentSessionId?: string;
  mode?: OortySessionMode;
  model?: ModelSelection;
  persistence?: OortySessionPersistence;
  thoughtLevel?: string;
  /** automation 执行会话关闭模型二次命名，保持首条用户 query 作为稳定标题。 */
  titleGenerationEnabled?: boolean;
  mcpServers?: OortyAgentMcpServer[];
  toolAllowlist?: string[];
  toolDenylist?: string[];
  importedHistory?: OortySessionImportHistory;
  systemPrompt?: string;
}

export interface OortyAgentListSessionsParams extends OortyAgentWorkspaceTarget {
  sessionIds?: string[];
  runtimePolicy?: OortyAgentRuntimePolicy;
  includeArchived?: boolean;
  limit?: number;
}

export interface OortyAgentListSessionSubagentsParams extends OortyAgentSessionTarget {
  endedCursor?: string;
  endedLimit?: number;
  /** 远程 workspace 的宿主连接身份；只用于选择现有 Host，不进入 CLI wire query。 */
  remoteSessionId?: string;
}

export interface OortyAgentAppUsageParams {
  range: AppUsageRange;
  timeZone?: string;
}

export interface OortyAgentTaskTokenUsageParams extends OortyAgentSessionTarget {}

export interface OortyAgentReadSessionParams extends OortyAgentSessionTarget {
  deliveryKind?: OortyDeliveryKind;
  messageLimit?: number;
  afterSeq?: number;
  /** 被动索引/观察者只能读取现有 runtime，禁止为了读快照拉起 session。 */
  runtimePolicy?: OortyAgentRuntimePolicy;
}

export interface OortyAgentReadSessionMessagesParams extends OortyAgentSessionTarget {
  afterMessageId?: string;
  limit?: number;
}

export interface OortyAgentReadSessionEventsParams extends OortyAgentSessionTarget {
  afterSeq?: number;
  limit?: number;
}

export type OortyAgentReadWorkspacePresentationParams = OortyAgentWorkspaceTarget;

export interface OortyAgentSetWorkspaceOrchestratorConfigParams extends OortyAgentWorkspaceTarget {
  config: import("@oorty/shared").OrchestratorConfig;
}

export interface OortyAgentGrantWorkspaceHookTrustParams extends OortyAgentWorkspaceTarget {
  bundleDigest: string;
  hookDeclarationDigest: string;
}

export interface OortyAgentSendPromptParamsBase extends OortyAgentSessionTarget {
  modelSelection?: ModelSelection;
  modelExecution?: import("@oorty/shared/oorty-protocol-v4").CommandPayloadMap["sendText"]["modelExecution"];
  inputId?: string;
  queryId?: string;
  messageId?: string;
  sessionTraceId?: TraceId;
  content: string;
  attachments?: Record<string, unknown>[];
  /** provider-only 的当前 IAB 状态；UI/session persistence 仍使用 content 原文。 */
  browserAmbientContext?: OortyBrowserAmbientContext;
  clientMode?: OortyTaskClientMode;
  expectedRevision?: number;
  expectedProviderRevision?: string;
  runtimeProviderHeaders?: Record<string, string>;
  toolDenylist?: string[];
  /** Bot 来源 turn 的稳定回推地址；只在当前 turn 内供 CronCreate 读取。 */
  botDeliveryTarget?: OortyAutomationBotDeliveryTarget;
}

export type OortyAgentSendPromptParams = OortyAgentSendPromptParamsBase &
  OortyBackgroundTurnAttribution;

export interface OortyAgentCompactParams extends OortyAgentSessionTarget {
  inputId?: string;
  instructions?: string;
  expectedRevision?: number;
}

export interface OortyAgentGoalParams extends OortyAgentSessionTarget {
  inputId?: string;
  action: OortySessionGoalAction;
  objective?: string;
  expectedRevision?: number;
}

export interface OortyAgentSetModelParams extends OortyAgentSessionTarget {
  model: ModelSelection;
  expectedRevision?: number;
  persistAsWorkspaceLastUsed?: boolean;
}

export interface OortyAgentSetThoughtLevelParams extends OortyAgentSessionTarget {
  thoughtLevel?: string;
  expectedRevision?: number;
  persistAsWorkspaceLastUsed?: boolean;
}

export interface OortyAgentSetModeParams extends OortyAgentSessionTarget {
  mode: OortySessionMode;
  expectedRevision?: number;
}

export interface OortyAgentGenerateWorkspaceTextParams extends OortyAgentWorkspaceTarget {
  selection: OortyWorkspaceGenerateTextParams["selection"];
  prompt?: string;
  messages?: OortyWorkspaceGenerateTextParams["messages"];
  tools?: OortyWorkspaceGenerateTextParams["tools"];
  querySource: string;
  maxOutputTokens?: number;
  signal?: AbortSignal;
  /**
   * 协议层 RPC 超时。thinking 模型的长请求会超过协议 client 默认的
   * 3 分钟；调用方必须把自身 deadline 透传到这里，否则默认超时先触发、
   * 还会被 onRequestTimeout 误判 stale 杀进程。
   */
  requestTimeoutMs?: number;
}

export interface OortyAgentTestModelConnectivityParams extends OortyAgentWorkspaceTarget {
  selection: OortyProviderTestModelConnectivityParams["selection"];
  signal?: AbortSignal;
}

/** System 1 pre-turn classifier invocation. */
export interface OortyAgentSystemOneClassifyParams extends OortyAgentWorkspaceTarget {
  text: string;
  configOverride?: Partial<SystemOneConfig>;
  signal?: AbortSignal;
}

export interface OortyAgentSystemOneVerdictResult {
  verdict: SystemOneVerdict;
  model: ModelSelection;
  latencyMs: number;
  raw: string;
}

export interface OortyAgentSessionRuntimePreferencesRequest extends OortySessionRequestRuntimePreferencesParams {
  requestId: string;
}

export interface OortyAgentRespondSessionRuntimePreferencesParams {
  requestId: string;
  resolution:
    | { status: "resolved"; preferences: OortySessionRuntimePreferencesResult }
    | { status: "failed"; message: string };
}

export interface OortyAgentSessionSubscribeParams extends OortyAgentSessionTarget {
  deliveryKind: OortyDeliveryKind;
  afterSeq?: number;
  includeSnapshot?: boolean;
  eventCoalescing?: {
    mode: "background-summary";
    intervalMs?: number;
  };
}

// ── v4 conversation 通道（竖切）──
// host 只做转发：subscribe/unsubscribe/command 透传给 CLI v4 gateway，
// v4/conversation/frame 通知按 workspace fan-out 给 renderer。

export interface OortyAgentConversationSubscribeParams extends OortyAgentSessionTarget {
  /** 水位不变量：仅当客户端真持有该时刻一致状态才允许带。 */
  base?: { logEpoch: string; seq: number };
  visibility?: "foreground" | "background";
}

export interface OortyAgentConversationUnsubscribeParams extends OortyAgentWorkspaceTarget {
  subscriptionId: string;
  runtimePolicy?: OortyAgentRuntimePolicy;
}

export interface OortyAgentConversationResyncParams extends OortyAgentWorkspaceTarget {
  subscriptionId: string;
  base: { logEpoch: string; seq: number } | null;
  forceSnapshot?: boolean;
  runtimePolicy?: OortyAgentRuntimePolicy;
}

/** 行分页 query（rows/range）：按游标向上取一窗历史行。 */
export interface OortyAgentConversationRowsRangeParams extends OortyAgentSessionTarget {
  /** 取 rowId < beforeRowId 的行；缺省 = 从当前尾部向前。 */
  beforeRowId?: number;
  /** 1..rowsRangeMaxLimit（200）。 */
  limit: number;
}

/** 当前有效分支里的终态 ExitPlanMode 目录。 */
export type OortyAgentConversationPlansParams = OortyAgentSessionTarget;

/** workflow run 的事件日志分页（详情页审计面）；cursor = journal sequence。 */
export interface OortyAgentConversationWorkflowRunEventsParams extends OortyAgentSessionTarget {
  runId: string;
  afterSequence?: number;
  limit?: number;
}

/** dwf run 的枚举（重启后的发现查询）。 */
export interface OortyAgentConversationWorkflowRunsParams extends OortyAgentSessionTarget {
  limit?: number;
}

// ── dwf 用户面产物──
// ⚠ 术语：artifact = 脚本经 `artifact.*` 发布给**用户**看的产出（文件 / markdown / 预置看板），
// 不是 run 的顶层返回值（引擎内部对后者的同名叫法）。

/** 产物清单；UI 冷恢复与中枢详情的 durable 读法。 */
export interface OortyAgentConversationWorkflowRunArtifactsParams extends OortyAgentSessionTarget {
  runId: string;
}

/** 预置看板的取数面；cursor = journal sequence（严格大于）。 */
export interface OortyAgentConversationWorkflowRunArtifactDataParams extends OortyAgentSessionTarget {
  runId: string;
  artifactId: string;
  afterSequence?: number;
  limit?: number;
}

/** 内容产物的字节，一次一块（≤ 512 KiB，形状逐字照 attachmentRead）。 */
export interface OortyAgentConversationWorkflowRunArtifactReadParams extends OortyAgentSessionTarget {
  runId: string;
  artifactId: string;
  version: number;
  offset: number;
  limit: number;
}

// ── dwf 工作区 transcript──
/** 轻行清单：一个 run 的 files.* / git.* / world.run 行，不带正文。 */
export interface OortyAgentConversationWorkflowRunWorkspaceParams extends OortyAgentSessionTarget {
  runId: string;
}

/** 一个工作区节点的正文，按 maxBytes 保形有界化（缺省与上限在 CLI 网关侧）。 */
export interface OortyAgentConversationWorkflowRunNodeResultParams extends OortyAgentSessionTarget {
  runId: string;
  siteId: string;
  ordinal: number;
  maxBytes?: number;
}

export interface OortyAgentBackgroundBashOutputParams extends OortyAgentSessionTarget {
  workId: string;
}

export interface OortyAgentConversationFileChangesParams extends OortyAgentSessionTarget {
  target: ConversationRowTarget;
  baseRevision: number;
  baseLogEpoch: string;
}

export interface OortyAgentConversationFileRewindPreviewParams extends OortyAgentSessionTarget {
  target: ConversationRowTarget;
  baseRevision: number;
  baseLogEpoch: string;
}

export interface OortyAgentConversationCommandParams extends OortyAgentWorkspaceTarget {
  envelope: CommandEnvelope;
  /** 仅 host 内部用于 Browser Use runtime 边界，不进入 v4 wire envelope。 */
  clientMode?: OortyTaskClientMode;
}

export interface OortyAgentCommandsQueryParams extends OortyAgentWorkspaceTarget {
  clock?: true;
  commands: CommandKey[];
}

/** UI 不携带 connectionId；connection scope 以 trusted carrier 注入 wire identity。 */
export interface OortyAgentAttachmentBeginParams extends OortyAgentSessionTarget {
  uploadId: string;
  fileName: string;
  mime: string;
  totalBytes: number;
  totalChunks: number;
  checksum: string;
}

export interface OortyAgentAttachmentChunkParams extends OortyAgentSessionTarget {
  uploadId: string;
  chunkIndex: number;
  dataBase64: string;
}

export interface OortyAgentAttachmentTerminalParams extends OortyAgentSessionTarget {
  uploadId: string;
}

export interface OortyAgentAttachmentReadParams extends OortyAgentSessionTarget {
  ref: string;
  target?: ConversationRowTarget;
  attachmentIndex?: number;
  offset: number;
  limit: number;
}

export interface OortyAgentConversationAttachmentReadParams extends OortyAgentSessionTarget {
  ref: string;
  target: ConversationRowTarget;
  attachmentIndex: number;
  offset: number;
  limit: number;
}

export interface OortyAgentConversationAttachmentStatParams extends OortyAgentSessionTarget {
  ref: string;
  target: ConversationRowTarget;
  attachmentIndex: number;
}

export interface OortyAgentAttachmentPreviewSourceParams extends OortyAgentSessionTarget {
  ref: string;
  target?: ConversationRowTarget;
  attachmentIndex?: number;
}

/** host scope 内部 transport 控制面；connectionId 只能经 trusted carrier 注入。 */
export interface OortyAgentConnectionFlowParams extends OortyAgentWorkspaceTarget {
  state: V4ConnectionFlowState;
}

/** sessions-index：workspace 级列表订阅（无 sessionId 维度）。 */
export interface OortyAgentSessionsIndexSubscribeParams extends OortyAgentWorkspaceTarget {
  base?: { logEpoch: string; seq: number };
  visibility?: "foreground" | "background";
  /**
   * 订阅者作用域后缀：CLI 侧重订阅替换按 (connectionId, topic) 判定，
   * host 进程内多个独立消费者（renderer 侧栏 / task-index syncer）订阅同一 topic 时
   * 必须用不同 connectionId，否则互相替换对方的订阅代际。缺省共享 host 连接 id。
   */
  subscriberScope?: string;
  /**
   * task-list 等被动观察者必须使用 existing-only；runtime 不存在时返回稳定 unavailable，
   * 禁止为了建立列表订阅而启动 Agent。缺省保持显式会话入口的旧行为。
   */
  runtimePolicy?: OortyAgentRuntimePolicy;
}

/** workspace-config：workspace 级配置目录订阅（config options + slash 目录）。 */
export interface OortyAgentWorkspaceConfigSubscribeParams extends OortyAgentWorkspaceTarget {
  base?: { logEpoch: string; seq: number };
  visibility?: "foreground" | "background";
  subscriberScope?: string;
  runtimePolicy?: OortyAgentRuntimePolicy;
}

export type OortyAgentServiceEvent =
  | { type: "session.event"; event: OortySessionEvent }
  | { type: "state.updated"; notification: OortyStateUpdatedNotification }
  | { type: "permission.request"; request: OortyPermissionRequestParams }
  | { type: "userInput.request"; request: OortyUserInputRequestParams }
  | {
      type: "userInput.response";
      requestId: string;
      response: OortyUserInputResponse;
    }
  | { type: "snapshot"; snapshot: OortySessionStateSnapshot };

export interface OortyAgentAppRuntimePreferences {
  askUserQuestionAutoResolutionEnabled: boolean;
  modelIoFullRetentionEnabled?: boolean;
  harness2?: import("@oorty/shared").Harness2Settings;
}

export interface OortyAgentLocalRuntimeChildProcesses {
  pid: number;
  provider: string;
  workspacePath: string;
  lane?: string;
  children: OortyProcessChildProcess[];
}

export interface OortyAgentStorageStartupSnapshot {
  generation: number;
  state: OortyStorageStartupState | null;
}

export interface IOortyAgentService {
  /** 控制面不需要账号或模型，且不发送普通协议请求。 */
  prepareStorage(params: OortyAgentWorkspaceTarget): Promise<void>;
  getStorageStartupState(
    params: OortyAgentWorkspaceTarget,
  ): Promise<OortyAgentStorageStartupSnapshot | null>;
  onDynamicStorageStartupState(
    params: OortyAgentWorkspaceTarget,
  ): Event<OortyAgentStorageStartupSnapshot>;
  initialize(params: OortyAgentWorkspaceTarget): Promise<OortyAgentInitializeResult>;
  /**
   * 同步 App 全局运行时偏好到所有已活动 workspace；不得为此启动空闲 Agent。
   */
  syncAppRuntimePreferences(preferences: OortyAgentAppRuntimePreferences): Promise<void>;
  getWorkspaceRuntimeIdentity(
    params: OortyAgentWorkspaceTarget,
  ): Promise<OortyAgentWorkspaceRuntimeIdentity>;
  createSession(params: OortyAgentCreateSessionParams): Promise<OortySessionStateSnapshot>;
  resumeSession(params: OortyAgentResumeSessionParams): Promise<OortySessionStateSnapshot>;
  listSessions(params: OortyAgentListSessionsParams): Promise<OortySessionInfo[]>;
  listSessionSubagents(
    params: OortyAgentListSessionSubagentsParams,
  ): Promise<OortySessionSubagentsResult>;
  getAppUsageStats(params: OortyAgentAppUsageParams): Promise<AppUsageSnapshot>;
  getTaskTokenUsage(params: OortyAgentTaskTokenUsageParams): Promise<OortyTaskTokenUsageResult>;
  readSession(params: OortyAgentReadSessionParams): Promise<OortySessionStateSnapshot>;
  readSessionMessages(
    params: OortyAgentReadSessionMessagesParams,
  ): Promise<OortyMessageWithParts[]>;
  readSessionDebug(params: OortyAgentSessionTarget): Promise<SessionDebugSnapshot>;
  readSessionEvents(params: OortyAgentReadSessionEventsParams): Promise<OortySessionEvent[]>;
  readWorkspacePresentation(
    params: OortyAgentReadWorkspacePresentationParams,
  ): Promise<OortyWorkspacePresentation>;
  setWorkspaceOrchestratorConfig(
    params: OortyAgentSetWorkspaceOrchestratorConfigParams,
  ): Promise<import("@oorty/shared").OortyWorkspaceSetOrchestratorConfigResult>;
  /** 无 task/session 的 Settings 预信任；Agent 会重新发现并校验 canonical snapshot。 */
  grantWorkspaceHookTrust(
    params: OortyAgentGrantWorkspaceHookTrustParams,
  ): Promise<OortyWorkspaceHookTrustGrantResult>;
  listMcpServerStatuses(params: OortyAgentListMcpServerStatusesParams): Promise<OortyMcpListResult>;
  listPlugins(params: OortyAgentPluginViewParams): Promise<OortyPluginsListResult>;
  /**
   * Plugin 对话引用 catalog：session-scoped 只读投影。
   * 走 workspace 级 agent client（session 记录只存在于该进程），不走独立插件管理进程。
   */
  getPluginReferenceCatalog(
    params: OortyAgentPluginReferenceCatalogParams,
  ): Promise<OortyPluginsReferenceCatalogResult>;
  /** Composer Skill 引用 catalog；带 sessionId 时读取该 runtime 的冻结快照。 */
  getSkillReferenceCatalog(
    params: OortyAgentSkillReferenceCatalogParams,
  ): Promise<OortySkillsReferenceCatalogResult>;
  // 已保存工作流的 GUI 中枢：workspace 级、无会话，每次调用现扫 `<cwd>/.zcode/workflows/`。
  // 全局档传 `scope: "global"`：带 workspace 就用它当载体，不带则由 services 层自选本机载体运行时。
  listSavedWorkflows(params: OortyAgentListSavedWorkflowsParams): Promise<OortyWorkflowsListResult>;
  getSavedWorkflow(params: OortyAgentGetSavedWorkflowParams): Promise<OortyWorkflowsGetResult>;
  updateSavedWorkflowMeta(
    params: OortyAgentUpdateSavedWorkflowMetaParams,
  ): Promise<OortyWorkflowsUpdateMetaResult>;
  deleteSavedWorkflow(
    params: OortyAgentDeleteSavedWorkflowParams,
  ): Promise<OortyWorkflowsDeleteResult>;
  listSavedWorkflowRuns(
    params: OortyAgentListSavedWorkflowRunsParams,
  ): Promise<OortyWorkflowsRunsResult>;
  // 在项目档 / 全局档之间移动同名文件：
  // `workspace` 是载体（移到项目传目标项目、移到全局传源项目），`to` 是落点档；不覆盖已存在的目标。
  moveSavedWorkflow(params: OortyAgentMoveSavedWorkflowParams): Promise<OortyWorkflowsMoveResult>;
  resolveSuggestedPluginReference(
    params: OortyAgentResolveSuggestedPluginReferenceParams,
  ): Promise<import("@oorty/shared").OortyPluginsResolveSuggestedReferenceResult>;
  /** 推荐项 Plugin 首次本地检查缺失后的 operation-scoped 刷新进度。 */
  onDynamicPluginOperationProgress(
    operationId: string,
  ): Event<OortyPluginOperationProgressNotification>;
  getPluginsOverview(params: OortyAgentPluginViewParams): Promise<OortyPluginsOverviewResult>;
  /**
   * 资源管理器：枚举本 Host 内全部本地 Agent 进程（含 plugin / mcp-status 泳道），
   * 并向每个存活 runtime 请求 `process/childProcesses`；单个 runtime 失败只让它的 children 为空。
   */
  collectLocalRuntimeChildProcesses(
    signal?: AbortSignal,
  ): Promise<OortyAgentLocalRuntimeChildProcesses[]>;
  addPluginMarketplace(
    params: OortyAgentAddPluginMarketplaceParams,
  ): Promise<OortyPluginsMarketplaceMutationResult>;
  removePluginMarketplace(
    params: OortyAgentRemovePluginMarketplaceParams,
  ): Promise<OortyPluginsMarketplaceMutationResult>;
  updatePluginMarketplace(
    params: OortyAgentUpdatePluginMarketplaceParams,
  ): Promise<OortyPluginsMarketplaceMutationResult>;
  installPlugin(params: OortyAgentInstallPluginParams): Promise<OortyPluginsInstallResult>;
  cancelPluginOperation(
    params: OortyAgentCancelPluginOperationParams,
  ): Promise<OortyPluginsCancelOperationResult>;
  uninstallPlugin(params: OortyAgentUninstallPluginParams): Promise<OortyPluginsUninstallResult>;
  updatePlugin(params: OortyAgentUpdatePluginParams): Promise<OortyPluginsInstallResult>;
  restoreBuiltinPlugin(
    params: OortyAgentRestoreBuiltinPluginParams,
  ): Promise<OortyPluginsRestoreBuiltinResult>;
  configurePlugin(params: OortyAgentConfigurePluginParams): Promise<OortyPluginsConfigureResult>;
  resetPluginConfig(
    params: OortyAgentResetPluginConfigParams,
  ): Promise<OortyPluginsConfigureResult>;
  validatePlugin(params: OortyAgentValidatePluginParams): Promise<OortyPluginsValidateResult>;
  describePlugin(params: OortyAgentDescribePluginParams): Promise<OortyPluginsDescribeResult>;
  setPluginEnabled(params: OortyAgentSetPluginEnabledParams): Promise<OortyPluginsSetEnabledResult>;
  // ---- 定时任务(automation)管理 ----
  listAutomations(params: OortyAgentWorkspaceTarget): Promise<OortyAutomation[]>;
  listAllAutomations(): Promise<OortyAutomation[]>;
  createAutomation(params: OortyAgentCreateAutomationParams): Promise<OortyAutomation>;
  updateAutomation(params: OortyAgentUpdateAutomationParams): Promise<OortyAutomation | null>;
  deleteAutomation(params: OortyAgentAutomationIdParams): Promise<void>;
  setAutomationEnabled(params: OortyAgentSetAutomationEnabledParams): Promise<void>;
  restartAutomation(params: OortyAgentAutomationIdParams): Promise<void>;
  runAutomationNow(params: OortyAgentAutomationIdParams): Promise<OortyAgentRunAutomationNowResult>;
  listAutomationRuns(params: OortyAgentAutomationIdParams): Promise<OortyAutomationRun[]>;
  deleteAutomationRun(params: OortyAgentDeleteAutomationRunParams): Promise<void>;
  generateWorkspaceText(
    params: OortyAgentGenerateWorkspaceTextParams,
  ): Promise<OortyWorkspaceGenerateTextResult>;
  testModelConnectivity(
    params: OortyAgentTestModelConnectivityParams,
  ): Promise<OortyProviderTestModelConnectivityResult>;
  /** Run the configured System 1 classifier against a single user turn. */
  classifySystemOneTurn(
    params: OortyAgentSystemOneClassifyParams,
  ): Promise<OortyAgentSystemOneVerdictResult>;
  /**
   * @deprecated：send 主路径已收敛 v4 sendText 命令。仅剩两个消费点——
   * adapter 带附件输入回退（待附件命令面落地后移除）与 oortySessionService
   * pass-through；新代码禁止回用。
   */
  sendPrompt(params: OortyAgentSendPromptParams): Promise<OortySessionSendResult>;
  compactSession(params: OortyAgentCompactParams): Promise<OortySessionCompactResult>;
  goalSession(params: OortyAgentGoalParams): Promise<OortySessionGoalResult>;
  closeSession(
    params: OortyAgentSessionTarget & { expectedPersistence?: "deferred" | "immediate" },
  ): Promise<boolean>;
  setModel(params: OortyAgentSetModelParams): Promise<OortySessionStateSnapshot>;
  setThoughtLevel(params: OortyAgentSetThoughtLevelParams): Promise<OortySessionStateSnapshot>;
  setMode(params: OortyAgentSetModeParams): Promise<OortySessionStateSnapshot>;
  respondSessionRuntimePreferences(
    params: OortyAgentRespondSessionRuntimePreferencesParams,
  ): Promise<void>;
  onDynamicSessionRuntimePreferencesRequest(): Event<OortyAgentSessionRuntimePreferencesRequest>;
  /**
   * CLI 进程级资源样本，带 services 打的 lane 标签（CLI 自己不知道 lane）。
   * 使用 dynamic event 避免 RPC 服务在无人订阅时缓冲周期事件；
   * 该事件不属于 session/conversation continuous 或 replayable 状态。
   */
  onDynamicProcessResourceSample(): Event<AgentLaneResourceSample>;
  /** MCP 进程生命周期与低频内存事件，仅供可信 Host relay 上报 ARMS。 */
  onDynamicMcpTelemetry(): Event<OortyMcpTelemetryEvent>;
  /** MCP 进程树资源事实，只供可信 Host 汇总上报。 */
  onDynamicMcpResourceSamples(): Event<OortyMcpResourceSample[]>;
  /** Bash 完成事实，仅可信 Host 资源旁路订阅。 */
  onDynamicToolExecResource(): Event<OortyToolExecResource>;
  /**
   * @deprecated 旧协议订阅面（session/subscribe + session/event + state.updated）。
   * task-index syncer 已迁 v4 sessions-index/workspace-config 帧；
   * 仅剩 oortyTaskServiceAdapter.onDynamicTaskEvent（replayable 读路径）消费。
   * 写路径已收敛 v4 命令面；本订阅是读路径投影源。
   */
  onDynamicSessionEvent(params: OortyAgentSessionSubscribeParams): Event<OortyAgentServiceEvent>;
  // ── v4 conversation 通道（竖切）──
  /** RPC attachment 建立后先读取 host 可信 hello。 */
  helloConversationV4(): Promise<HelloMessage>;
  /** hello 校验后回送 clientHello；metadata 不能覆盖 connection mode/profile。 */
  initializeConversationV4(clientHello: ClientHello): Promise<void>;
  /** 仅供 trusted host relay/facade；terminal RPC caller 必须被 connection scope 拒绝。 */
  setConnectionFlowStateV4(params: OortyAgentConnectionFlowParams): Promise<void>;
  subscribeConversationV4(
    params: OortyAgentConversationSubscribeParams,
  ): Promise<V4ConversationSubscribeResult>;
  resyncConversationV4(
    params: OortyAgentConversationResyncParams,
  ): Promise<V4ConversationResyncResult>;
  unsubscribeConversationV4(params: OortyAgentConversationUnsubscribeParams): Promise<void>;
  /** rows/range 行分页 query（loadOlder 游标向上补历史）。 */
  conversationRowsRangeV4(
    params: OortyAgentConversationRowsRangeParams,
  ): Promise<V4ConversationRowsRangeResult>;
  conversationPlansV4(
    params: OortyAgentConversationPlansParams,
  ): Promise<V4ConversationPlansResult>;
  /** workflow run 事件日志分页；与 plans 同族（只读、无状态、超时重发安全）。 */
  conversationWorkflowRunEventsV4(
    params: OortyAgentConversationWorkflowRunEventsParams,
  ): Promise<V4ConversationWorkflowRunEventsResult>;
  /** workflow run 枚举；journal-backed 的重启后发现面。 */
  conversationWorkflowRunsV4(
    params: OortyAgentConversationWorkflowRunsParams,
  ): Promise<V4ConversationWorkflowRunsResult>;
  /** workflow run 的用户面产物清单；与 plans 同族（只读、无状态、超时重发安全）。 */
  conversationWorkflowRunArtifactsV4(
    params: OortyAgentConversationWorkflowRunArtifactsParams,
  ): Promise<V4ConversationWorkflowRunArtifactsResult>;
  /** 预置看板的条目分页；hook 以 itemCount 变化为信号增量拉取。 */
  conversationWorkflowRunArtifactDataV4(
    params: OortyAgentConversationWorkflowRunArtifactDataParams,
  ): Promise<V4ConversationWorkflowRunArtifactDataResult>;
  /** 内容产物的字节，一次一块；授权在 CLI 侧（journal 行才是取字节的依据）。 */
  conversationWorkflowRunArtifactReadV4(
    params: OortyAgentConversationWorkflowRunArtifactReadParams,
  ): Promise<V4ConversationWorkflowRunArtifactReadResult>;
  /** dwf 工作区 transcript 的清单。 */
  conversationWorkflowRunWorkspaceV4(
    params: OortyAgentConversationWorkflowRunWorkspaceParams,
  ): Promise<V4ConversationWorkflowRunWorkspaceResult>;
  /** 一个工作区节点的有界正文。 */
  conversationWorkflowRunNodeResultV4(
    params: OortyAgentConversationWorkflowRunNodeResultParams,
  ): Promise<V4ConversationWorkflowRunNodeResultResult>;
  backgroundBashOutputV4(
    params: OortyAgentBackgroundBashOutputParams,
  ): Promise<BackgroundBashOutputResult>;
  conversationFileChangesV4(
    params: OortyAgentConversationFileChangesParams,
  ): Promise<V4ConversationFileChangesResult>;
  conversationFileRewindPreviewV4(
    params: OortyAgentConversationFileRewindPreviewParams,
  ): Promise<V4ConversationFileRewindPreviewResult>;
  sendConversationCommandV4(params: OortyAgentConversationCommandParams): Promise<CommandAck>;
  queryConversationCommandsV4(params: OortyAgentCommandsQueryParams): Promise<CommandsQueryResult>;
  attachmentBeginV4(params: OortyAgentAttachmentBeginParams): Promise<V4AttachmentBeginResult>;
  attachmentChunkV4(params: OortyAgentAttachmentChunkParams): Promise<V4AttachmentChunkResult>;
  attachmentCommitV4(params: OortyAgentAttachmentTerminalParams): Promise<V4AttachmentCommitResult>;
  attachmentAbortV4(params: OortyAgentAttachmentTerminalParams): Promise<void>;
  /** Desktop local 已发送视频 source query；远端与 Web 返回 chunked。 */
  attachmentPreviewSourceV4(
    params: OortyAgentAttachmentPreviewSourceParams,
  ): Promise<V4AttachmentPreviewSourceResult>;
  /** 已发送 image/video 只读分块查询；connection scope 注入可信 workspace 连接。 */
  attachmentReadV4(params: OortyAgentAttachmentReadParams): Promise<V4AttachmentReadResult>;
  /** Share 读取 userInput 附件，允许 text/plain 等非媒体类型。 */
  conversationAttachmentReadV4(
    params: OortyAgentConversationAttachmentReadParams,
  ): Promise<V4ConversationAttachmentReadResult>;
  /** Share 选择阶段只读 userInput 附件元数据，不读取完整内容。 */
  conversationAttachmentStatV4(
    params: OortyAgentConversationAttachmentStatParams,
  ): Promise<V4ConversationAttachmentStatResult>;
  /** workspace 级下行帧流（v4/conversation/frame），renderer 侧按 topic 自行路由。 */
  onDynamicConversationFrame(
    params: OortyAgentWorkspaceTarget,
  ): Event<ConversationTopicWireCandidate>;
  /** workspace 级 live telemetry 事实；connection facade 仅向可信 desktop-continuous 下游暴露。 */
  onDynamicLocalTtftFacts(
    params: OortyAgentWorkspaceTarget,
  ): Event<import("@oorty/shared").LocalTtftFacts>;
  onDynamicConversationTelemetryFact(
    params: OortyAgentWorkspaceTarget,
  ): Event<ConversationTelemetryFact>;
  /** 当前窗口全部本地 live task 的 CUA 权限观察；历史、远程与 replayable 不在此事件面。 */
  onDynamicCuaPermissionObservation(): Event<OortyAgentCuaPermissionObservation>;
  // ── sessions-index 通道（列表活性）──
  subscribeSessionsIndexV4(
    params: OortyAgentSessionsIndexSubscribeParams,
  ): Promise<V4SessionsIndexSubscribeResult>;
  resyncSessionsIndexV4(
    params: OortyAgentConversationResyncParams,
  ): Promise<V4ConversationResyncResult>;
  unsubscribeSessionsIndexV4(params: OortyAgentConversationUnsubscribeParams): Promise<void>;
  /** workspace 级 sessions-index 下行帧流（与 conversation 同一通知，按 topic 前缀分流）。 */
  onDynamicSessionsIndexFrame(
    params: OortyAgentWorkspaceTarget,
  ): Event<SessionsIndexTopicWireCandidate>;
  // ── workspace-config 通道（配置目录活性；task-index syncer 消费）──
  subscribeWorkspaceConfigV4(
    params: OortyAgentWorkspaceConfigSubscribeParams,
  ): Promise<V4WorkspaceConfigSubscribeResult>;
  resyncWorkspaceConfigV4(
    params: OortyAgentConversationResyncParams,
  ): Promise<V4ConversationResyncResult>;
  unsubscribeWorkspaceConfigV4(params: OortyAgentConversationUnsubscribeParams): Promise<void>;
  /** workspace 级 workspace-config 下行帧流（与 conversation 同一通知，按 topic 前缀分流）。 */
  onDynamicWorkspaceConfigFrame(
    params: OortyAgentWorkspaceTarget,
  ): Event<WorkspaceConfigTopicWireCandidate>;
  /**
   * （CLI 重连重订）：agent 进程换代通知（超时回收/崩溃后重新拉起）。
   * v4 订阅活在 CLI 进程内存，进程换代即失效；订阅方（task-index syncer 等）
   * 收到后必须对该 workspaceKey 重发 subscribe，否则帧流静默中断。
   */
  onAgentRuntimeRestarted(listener: (event: { workspaceKey: string }) => void): IDisposable;
  /**
   * Agent client 在 service 内完成登记后发布 available，当前 client 关闭后发布 unavailable。
   * 这是被动 observer attach/detach 的唯一生命周期信号，不表达用户使用租约。
   */
  onAgentRuntimeLifecycle?: (
    listener: (event: OortyAgentRuntimeLifecycleEvent) => void,
  ) => IDisposable;
  /** 当前 desktop-local CUA turn 是否仍在执行，用于 Helper recovery 避免中途回收 Agent。 */
  hasActiveCuaOperationTurn(): boolean;
  disposeWorkspace(params: OortyAgentWorkspaceTarget): Promise<void>;
  disposeAll(): void;
}

export const IOortyAgentService = createServiceDescriptor<IOortyAgentService>(
  ServiceChannels.OortyAgent,
);
