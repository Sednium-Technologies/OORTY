import { ServiceChannels } from "@oorty/shared";
import type {
  TraceId,
  OortyAgentMcpServer,
  OortyDeliveryKind,
  OortyMessageWithParts,
  ModelSelection,
  OortyPermissionRequestParams,
  OortyUserInputRequestParams,
  OortyUserInputResponse,
  OortySessionInfo,
  OortySessionImportHistory,
  OortySessionEvent,
  OortySessionMode,
  OortySessionPersistence,
  OortySessionStateSnapshot,
  OortyStateUpdatedNotification,
  OortyWorkspacePresentation,
} from "@oorty/shared";
import { createServiceDescriptor } from "#src/descriptors.js";

export interface OortySessionWorkspaceTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
}

export type OortySessionReadWorkspacePresentationParams = OortySessionWorkspaceTarget;

export interface OortySessionSetWorkspaceOrchestratorConfigParams extends OortySessionWorkspaceTarget {
  config: import("@oorty/shared").OrchestratorConfig;
}

export interface OortyTaskTarget extends OortySessionWorkspaceTarget {
  sessionId: string;
}

export interface OortySessionCreateParams extends OortySessionWorkspaceTarget {
  /** 仅导入事务使用的预分配 ID；普通新会话继续由 Agent 分配。 */
  sessionId?: string;
  sessionTraceId?: TraceId;
  parentSessionId?: string;
  mode?: OortySessionMode;
  model?: ModelSelection;
  persistence?: OortySessionPersistence;
  thoughtLevel?: string;
  mcpServers?: OortyAgentMcpServer[];
  importedHistory?: OortySessionImportHistory;
}

export interface OortySessionResumeParams extends OortyTaskTarget {
  model?: ModelSelection;
  thoughtLevel?: string;
  mcpServers?: OortyAgentMcpServer[];
  /**
   * 默认广播 resume 得到的历史快照，并让 shadow 订阅请求初始 snapshot。
   * 续聊发送前的 runtime 预恢复会关闭它，避免旧终态快照覆盖本地已开始的新输入运行态。
   */
  broadcastSnapshot?: boolean;
}

export interface OortySessionListParams extends OortySessionWorkspaceTarget {
  includeArchived?: boolean;
  limit?: number;
}

export interface OortySessionReadParams extends OortyTaskTarget {
  deliveryKind?: OortyDeliveryKind;
  messageLimit?: number;
  afterSeq?: number;
}

export interface OortySessionMessagesParams extends OortyTaskTarget {
  afterMessageId?: string;
  limit?: number;
}

export interface OortySessionEventsParams extends OortyTaskTarget {
  afterSeq?: number;
  limit?: number;
}

export interface OortySessionSetModelParams extends OortyTaskTarget {
  model: ModelSelection;
  expectedRevision?: number;
  persistAsWorkspaceLastUsed?: boolean;
}

export interface OortySessionSetThoughtLevelParams extends OortyTaskTarget {
  thoughtLevel?: string;
  expectedRevision?: number;
  persistAsWorkspaceLastUsed?: boolean;
}

export interface OortySessionSetModeParams extends OortyTaskTarget {
  mode: OortySessionMode;
  expectedRevision?: number;
}

export interface OortySessionSubscribeParams extends OortyTaskTarget {
  deliveryKind: OortyDeliveryKind;
  afterSeq?: number;
  includeSnapshot?: boolean;
  eventCoalescing?: {
    mode: "background-summary";
    intervalMs?: number;
  };
}

export type OortySessionServiceEvent =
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

export interface OortySessionInitializeResult {
  available: boolean;
  workspaceKey: string;
  protocolName?: string;
  protocolVersion?: number;
  transportKind?: "stdio" | "websocket";
  reason?: string;
  reasonCode?: "provider_not_ready";
}

export interface OortySessionWorkspaceRuntimeIdentity {
  generation: number;
  identity: string;
  processId?: number;
  workspaceKey: string;
}

export interface IOortySessionService {
  initializeWorkspace(params: OortySessionWorkspaceTarget): Promise<OortySessionInitializeResult>;
  getWorkspaceRuntimeIdentity(
    params: OortySessionWorkspaceTarget,
  ): Promise<OortySessionWorkspaceRuntimeIdentity>;
  readWorkspacePresentation(
    params: OortySessionReadWorkspacePresentationParams,
  ): Promise<OortyWorkspacePresentation>;
  setWorkspaceOrchestratorConfig(
    params: OortySessionSetWorkspaceOrchestratorConfigParams,
  ): Promise<import("@oorty/shared").OortyWorkspaceSetOrchestratorConfigResult>;
  createSession(params: OortySessionCreateParams): Promise<OortySessionStateSnapshot>;
  resumeSession(params: OortySessionResumeParams): Promise<OortySessionStateSnapshot>;
  listSessions(params: OortySessionListParams): Promise<OortySessionInfo[]>;
  readSession(params: OortySessionReadParams): Promise<OortySessionStateSnapshot>;
  readSessionMessages(params: OortySessionMessagesParams): Promise<OortyMessageWithParts[]>;
  readSessionEvents(params: OortySessionEventsParams): Promise<OortySessionEvent[]>;
  promoteDeferredDraftSession(params: OortyTaskTarget): Promise<void>;
  closeSession(params: OortyTaskTarget): Promise<void>;
  closeDeferredDraftSession(params: OortyTaskTarget): Promise<boolean>;
  setModel(params: OortySessionSetModelParams): Promise<OortySessionStateSnapshot>;
  setThoughtLevel(params: OortySessionSetThoughtLevelParams): Promise<OortySessionStateSnapshot>;
  setMode(params: OortySessionSetModeParams): Promise<OortySessionStateSnapshot>;
  // renderer 订阅面走 agentService 的 conversation/sessions-index 帧通道。
}

export const IOortySessionService = createServiceDescriptor<IOortySessionService>(
  ServiceChannels.OortySession,
);
