import type {
  OortyAgentMcpServer,
  OortyAutomationScheduleRule,
  OortyMcpListMode,
  ModelSelection,
} from "@oorty/shared";

export interface OortyAgentWorkspaceTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  /** 远程 workspace 的运行时会话身份；只用于隔离/路由，不能替代 workspacePath。 */
  remoteSessionId?: string;
}

export interface OortyAgentPluginViewParams extends OortyAgentWorkspaceTarget {
  configScope?: "user" | "workspace";
}

export interface OortyAgentListMcpServerStatusesParams extends OortyAgentWorkspaceTarget {
  mcpServers?: OortyAgentMcpServer[];
  mode?: OortyMcpListMode;
}

export interface OortyAgentAddPluginMarketplaceParams extends OortyAgentWorkspaceTarget {
  dryRun?: boolean;
  operationId?: string;
  source: string;
}

export interface OortyAgentRemovePluginMarketplaceParams extends OortyAgentWorkspaceTarget {
  marketplace: string;
}

export interface OortyAgentUpdatePluginMarketplaceParams extends OortyAgentWorkspaceTarget {
  marketplace?: string;
  operationId?: string;
}

export interface OortyAgentInstallPluginParams extends OortyAgentWorkspaceTarget {
  dryRun?: boolean;
  marketplace: string;
  operationId?: string;
  pluginName: string;
  scope?: "user" | "workspace";
}

export interface OortyAgentCancelPluginOperationParams {
  operationId: string;
}

export interface OortyAgentUninstallPluginParams extends OortyAgentWorkspaceTarget {
  marketplace?: string;
  pluginId?: string;
  pluginName?: string;
  removeCache?: boolean;
}

export interface OortyAgentUpdatePluginParams extends OortyAgentWorkspaceTarget {
  pluginId?: string;
  marketplace?: string;
}

export interface OortyAgentRestoreBuiltinPluginParams extends OortyAgentWorkspaceTarget {
  pluginId: string;
}

export interface OortyAgentConfigurePluginParams extends OortyAgentWorkspaceTarget {
  clearOptionKeys?: string[];
  dryRun?: boolean;
  options: Record<string, unknown>;
  pluginId: string;
  scope?: "user" | "workspace";
}

export interface OortyAgentResetPluginConfigParams extends OortyAgentWorkspaceTarget {
  pluginId: string;
  scope?: "user" | "workspace";
}

export interface OortyAgentValidatePluginParams extends OortyAgentWorkspaceTarget {
  marketplace?: string;
  pluginName?: string;
  source?: string;
}

export interface OortyAgentDescribePluginParams extends OortyAgentWorkspaceTarget {
  marketplace: string;
  pluginName: string;
}

export interface OortyAgentSetPluginEnabledParams extends OortyAgentWorkspaceTarget {
  enabled: boolean;
  operationId?: string;
  pluginId: string;
  scope?: "user" | "workspace";
}

// Plugin 对话引用 catalog：
// 带 sessionId → session-owned 冻结 catalog（必须路由到持有该 session 的 workspace client）；
// 不带 → workspace 当前 catalog（新建草稿 Picker）。
export interface OortyAgentPluginReferenceCatalogParams extends OortyAgentWorkspaceTarget {
  sessionId?: string;
}

// Composer Skill catalog：与 Plugin 引用相同，以 sessionId 区分 workspace 当前目录和
// resident Session runtime 快照；不参与 Settings 管理目录。
export interface OortyAgentSkillReferenceCatalogParams extends OortyAgentWorkspaceTarget {
  sessionId?: string;
}
export interface OortyAgentResolveSuggestedPluginReferenceParams extends OortyAgentWorkspaceTarget {
  stableId: string;
  operationId: string;
  clientMode: "desktop-continuous" | "web-remote-replayable";
  deliveryKind: "desktop-continuous" | "web-remote-replayable";
}

// ---- 定时任务(automation)管理参数 ----

export interface OortyAgentCreateAutomationParams extends OortyAgentWorkspaceTarget {
  title: string;
  cronExpr: string;
  relativeDelayMinutes?: number;
  prompt: string;
  modelSelection?: ModelSelection;
  mode?: string;
  recurring?: boolean;
  maxRuns?: number;
  endAt?: number;
  scheduleRule?: OortyAutomationScheduleRule;
}

export interface OortyAgentUpdateAutomationParams extends OortyAgentWorkspaceTarget {
  automationId: string;
  title?: string;
  cronExpr?: string;
  prompt?: string;
  modelSelection?: ModelSelection | null;
  mode?: string | null;
  recurring?: boolean;
  maxRuns?: number | null;
  endAt?: number | null;
  scheduleRule?: OortyAutomationScheduleRule | null;
  scheduleEditedByUser?: boolean;
}

export interface OortyAgentAutomationIdParams extends OortyAgentWorkspaceTarget {
  automationId: string;
}

export interface OortyAgentSetAutomationEnabledParams extends OortyAgentWorkspaceTarget {
  automationId: string;
  enabled: boolean;
}

export interface OortyAgentDeleteAutomationRunParams extends OortyAgentWorkspaceTarget {
  runId: string;
}
