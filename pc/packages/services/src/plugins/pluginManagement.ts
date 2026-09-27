// 平台能力面收敛：设置页「插件管理」的薄服务接口。
//
// 背景：pluginManagementStore / usePluginUninstall 过去直接注入 IOortyAgentService，
// UI 层因此散布 13 个 plugins/* 旧协议词的消费点。收敛为独立薄 service 后，UI 只依赖
// 本接口；plugins/* 词表的 host 侧消费点收拢到 pluginManagementService 一处（插件的
// 事实源在 oorty-cli 进程，服务实现仍经 agent 协议往返——plugins 词表的收口归属
// 插件能力面自身的协议演进，不在会话 v4 词表范围内）。
// 注意与既有 IPluginsService（已 retired 的 marketplace pluginStore 通道）区分：
// 那套接口按 pluginName+marketplace 寻址且方法语义过时，不复用避免签名冲突。
import type { Event } from "@oorty/rpc";
import type {
  OortyPluginOperationProgressNotification,
  OortyPluginsConfigureResult,
  OortyPluginsCancelOperationResult,
  OortyPluginsDescribeResult,
  OortyPluginsInstallResult,
  OortyPluginsListResult,
  OortyPluginsMarketplaceMutationResult,
  OortyPluginsOverviewResult,
  OortyPluginsReferenceCatalogResult,
  OortyPluginsRestoreBuiltinResult,
  OortyPluginsSetEnabledResult,
  OortyPluginsUninstallResult,
  OortyPluginsValidateResult,
} from "@oorty/shared";
import { ServiceChannels } from "@oorty/shared";
import { createServiceDescriptor } from "../descriptors.js";
import type {
  OortyAgentAddPluginMarketplaceParams,
  OortyAgentConfigurePluginParams,
  OortyAgentCancelPluginOperationParams,
  OortyAgentDescribePluginParams,
  OortyAgentInstallPluginParams,
  OortyAgentPluginReferenceCatalogParams,
  OortyAgentResolveSuggestedPluginReferenceParams,
  OortyAgentResetPluginConfigParams,
  OortyAgentPluginViewParams,
  OortyAgentRemovePluginMarketplaceParams,
  OortyAgentRestoreBuiltinPluginParams,
  OortyAgentSetPluginEnabledParams,
  OortyAgentUninstallPluginParams,
  OortyAgentUpdatePluginMarketplaceParams,
  OortyAgentUpdatePluginParams,
  OortyAgentValidatePluginParams,
} from "../oorty-agent/oortyAgentPluginParams.js";

export interface IPluginManagementService {
  listPlugins(params: OortyAgentPluginViewParams): Promise<OortyPluginsListResult>;
  /**
   * Plugin 对话引用 catalog：
   * 带 sessionId → session-owned 冻结 catalog；不带 → workspace 当前 catalog。
   * 实现路由到 workspace 级 agent client，不走插件管理独立进程。
   */
  getPluginReferenceCatalog(
    params: OortyAgentPluginReferenceCatalogParams,
  ): Promise<OortyPluginsReferenceCatalogResult>;
  resolveSuggestedPluginReference(
    params: OortyAgentResolveSuggestedPluginReferenceParams,
  ): Promise<import("@oorty/shared").OortyPluginsResolveSuggestedReferenceResult>;
  onDynamicPluginOperationProgress(
    operationId: string,
  ): Event<OortyPluginOperationProgressNotification>;
  getPluginsOverview(params: OortyAgentPluginViewParams): Promise<OortyPluginsOverviewResult>;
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
}

export const IPluginManagementService = createServiceDescriptor<IPluginManagementService>(
  ServiceChannels.PluginManagement,
);
