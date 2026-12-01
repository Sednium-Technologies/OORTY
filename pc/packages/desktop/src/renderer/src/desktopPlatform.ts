import { recordArmsCustomEventForE2E } from "@oorty/ui";
import {
  DesktopCommandIds,
  SEDNIUM_BRAND,
  buildLocalMediaPreviewUrl,
  type IPlatformService,
} from "@oorty/shared";

import { desktopBrowserPlatformBridge } from "./desktopBrowserPlatformBridge.js";

export function createDesktopPlatform(options: {
  isLocalDevelopmentRuntime: boolean;
}): IPlatformService {
  return {
    canSelectFilePath: true,
    oortyNative: {
      getAntigravityStatus: () => window.oorty.antigravity.getStatus(),
      loginAntigravityWithGoogle: (clientId) =>
        window.oorty.antigravity.loginWithGoogle(clientId),
      logoutAntigravity: () => window.oorty.antigravity.logout(),
      setAntigravityApiKey: (apiKey) => window.oorty.antigravity.setApiKey(apiKey),
      listCliAgents: () => window.oorty.cliAgent.list(),
      startCliAgent: (agentId, args) => window.oorty.cliAgent.start(agentId, args),
      stopCliAgent: (agentId) => window.oorty.cliAgent.stop(agentId),
      getCliAgentModels: () => window.oorty.cliAgent.getModels(),
      getGGUFStatus: () => window.oorty.gguf.getStatus(),
      selectGGUFModel: () => window.oorty.gguf.selectModel(),
      selectMmproj: () => window.oorty.gguf.selectMmproj(),
      getHardwareProfile: () => window.oorty.gguf.getHardwareProfile(),
      inspectModel: (modelPath, mmprojPath) => window.oorty.gguf.inspectModel(modelPath, mmprojPath),
      startGGUFServer: (options) => window.oorty.gguf.startServer(options),
      stopGGUFServer: () => window.oorty.gguf.stopServer(),
      getLANSyncStatus: () => window.oorty.sync.getStatus(),
      startLANSync: (port) => window.oorty.sync.start(port),
      stopLANSync: () => window.oorty.sync.stop(),
      refreshLANSync: () => window.oorty.sync.refreshToken(),
      setLANSyncRelayUrl: (url) => window.oorty.sync.setRelayUrl(url),
    },
    createLocalMediaPreviewUrl: buildLocalMediaPreviewUrl,
    isLocalDevelopmentRuntime: options.isLocalDevelopmentRuntime,
    selectDirectory: () => window.oorty.selectDirectory(),
    selectFile: () => window.oorty.selectFile(),
    selectFiles: () => window.oorty.selectFiles?.() ?? Promise.resolve([]),
    createTempTextAttachment: (payload) => window.oorty.createTempTextAttachment(payload),
    onRemoteConnectionLog: (handler) => window.oorty.onRemoteConnectionLog(handler),
    onRemoteSessionClosed: (handler) => window.oorty.onRemoteSessionClosed(handler),
    onBotRemoteWorkspaceReconnected: (handler) =>
      window.oorty.onBotRemoteWorkspaceReconnected(handler),
    activateOrSetWorkspace: (path) =>
      window.oorty.activateOrSetWorkspace?.(path) ?? Promise.resolve({ activated: false }),
    connectRemote: (remoteOptions, requestId, context) =>
      window.oorty.connectRemote(remoteOptions, requestId, context),
    cancelPendingRemoteConnection: (requestId) =>
      window.oorty.cancelPendingRemoteConnection?.(requestId) ?? Promise.resolve(),
    bindRemoteWorkspaceSessionContext: (context) =>
      window.oorty.bindRemoteWorkspaceSessionContext?.(context) ?? Promise.resolve(),
    disposeRemoteSession: (sessionId) => window.oorty.disposeRemoteSession(sessionId),
    isDockerAvailable: () => window.oorty.isDockerAvailable(),
    listWSLDistros: () => window.oorty.listWSLDistros(),
    listDockerContainers: () => window.oorty.listDockerContainers(),
    listSSHConfigAliases: () => window.oorty.listSSHConfigAliases(),
    loadMcpFromUserDirectory: (payload) => window.oorty.loadMcpFromUserDirectory(payload),
    saveMcpToUserDirectory: (payload) => window.oorty.saveMcpToUserDirectory(payload),
    migrateLegacyCommonMcp: (payload) => window.oorty.migrateLegacyCommonMcp(payload),
    openExternal: (url) => window.oorty.openExternal(url),
    openFeedback: async () => {
      try {
        await window.oorty.executeDesktopCommand(DesktopCommandIds.OpenFeedback);
      } catch {
        window.oorty.openExternal(SEDNIUM_BRAND.githubIssuesUrl);
      }
    },
    openCommunity: () => window.oorty.executeDesktopCommand(DesktopCommandIds.OpenCommunity),
    canOpenCommunity: (locale) => window.oorty.canOpenCommunity(locale),
    openInFileManager: (path) => window.oorty.openInFileManager(path),
    openExternalFile: (path) => window.oorty.openExternalFile(path),
    openCuaPermissionOnboarding: window.oorty.openCuaPermissionOnboarding
      ? (permissionOptions) =>
          window.oorty.openCuaPermissionOnboarding?.(permissionOptions) ??
          Promise.resolve({ success: false, error: "not_supported" })
      : undefined,
    prepareCuaHelperPermissionDrag: window.oorty.prepareCuaHelperPermissionDrag
      ? () =>
          window.oorty.prepareCuaHelperPermissionDrag?.() ??
          Promise.resolve({ success: false, error: "not_supported" })
      : undefined,
    startCuaHelperPermissionDrag: window.oorty.startCuaHelperPermissionDrag
      ? () => window.oorty.startCuaHelperPermissionDrag?.()
      : undefined,
    registerOAuthState: (payload) => window.oorty.registerOAuthState(payload),
    onOAuthCallback: (callback) => window.oorty.onOAuthCallback(callback),
    onPaymentCallback: (callback) => window.oorty.onPaymentCallback(callback),
    onShareImport: (callback) => window.oorty.onShareImport?.(callback) ?? (() => {}),
    notifyRendererReady: () => window.oorty.notifyRendererReady(),
    reportTelemetryEvent: (payload) => window.oorty.reportTelemetryEvent(payload),
    reportArmsCustomEvent: (payload) => {
      recordArmsCustomEventForE2E(payload);
      return window.oorty.reportArmsCustomEvent(payload);
    },
    getRendererActionTraceConfig: window.oorty.getRendererActionTraceConfig
      ? () => window.oorty.getRendererActionTraceConfig!()
      : undefined,
    onRendererActionTraceConfigChanged: window.oorty.onRendererActionTraceConfigChanged
      ? (callback) => window.oorty.onRendererActionTraceConfigChanged!(callback)
      : undefined,
    reportLocalTtftBatch: (batch) => window.oorty.reportLocalTtftBatch(batch),
    reportRendererActionTraceBatch: window.oorty.reportRendererActionTraceBatch
      ? (batch) => window.oorty.reportRendererActionTraceBatch!(batch)
      : undefined,
    reportRendererHeapSample: window.oorty.reportRendererHeapSample
      ? (sample) => window.oorty.reportRendererHeapSample!(sample)
      : undefined,
    showTaskNotification: (payload) => window.oorty.showTaskNotification(payload),
    syncWindowTabs: (paths) => window.oorty.syncWindowTabs(paths),
    syncWindowUnreadCount: (count) => window.oorty.syncWindowUnreadCount(count),
    syncActiveTaskSession: (sessionId) => window.oorty.syncActiveTaskSession(sessionId),
    syncAppSettings: (patch) => window.oorty.syncAppSettings?.(patch),
    setShortcutRecordingActive: (active) => window.oorty.setShortcutRecordingActive?.(active),
    onFocusTab: (handler) => window.oorty.onFocusTab(handler),
    onNewTab: (handler) => window.oorty.onNewTab(handler),
    onCloseActiveContextRequest: (handler) =>
      window.oorty.onCloseActiveContextRequest?.(handler) ?? (() => {}),
    onOpenBrowserUrl: (handler) => window.oorty.onOpenBrowserUrl?.(handler) ?? (() => {}),
    onBrowserViewScreenshotSurfacePrepare: (handler) =>
      window.oorty.onBrowserViewScreenshotSurfacePrepare?.(handler) ?? (() => {}),
    onBrowserViewScreenshotSurfaceRelease: (handler) =>
      window.oorty.onBrowserViewScreenshotSurfaceRelease?.(handler) ?? (() => {}),
    browserViewScreenshotSurfaceReady: (payload) =>
      window.oorty.browserViewScreenshotSurfaceReady?.(payload),
    ...desktopBrowserPlatformBridge,
    onNewTask: (handler) => window.oorty.onNewTask(handler),
    onOpenWorkspace: (handler) => {
      // 开发态或升级后的旧窗口可能仍运行未暴露 onOpenWorkspace 的 preload，
      // renderer 直接调用会在启动时崩溃。这里和 activateOrSetWorkspace 一样做兼容兜底，
      // 缺少该 bridge 时只禁用原生菜单回调，不影响应用继续打开。
      return window.oorty.onOpenWorkspace?.(handler) ?? (() => {});
    },
    onOpenWorkspacePath: (handler) => window.oorty.onOpenWorkspacePath?.(handler) ?? (() => {}),
    onOpenFeedbackDialog: (handler) => window.oorty.onOpenFeedbackDialog?.(handler) ?? (() => {}),
    onOpenTicketsPanel: (handler) => window.oorty.onOpenTicketsPanel?.(handler) ?? (() => {}),
    onWindowFullscreenChanged: (handler) => window.oorty.onWindowFullscreenChanged(handler),
    getDesktopWindowChromeState: window.oorty.getDesktopWindowChromeState
      ? () => window.oorty.getDesktopWindowChromeState!()
      : undefined,
    onDesktopWindowChromeStateChanged: window.oorty.onDesktopWindowChromeStateChanged
      ? (handler) => window.oorty.onDesktopWindowChromeStateChanged!(handler)
      : undefined,
    getWindowControlsOverlayMetrics: () => window.oorty.getWindowControlsOverlayMetrics?.() ?? null,
    onWindowControlsOverlayChanged: (handler) =>
      window.oorty.onWindowControlsOverlayChanged?.(handler) ?? (() => {}),
    getDesktopZoomLevel: () =>
      window.oorty.getDesktopZoomLevel?.() ?? Promise.resolve({ zoomLevel: 0 }),
    onDesktopZoomLevelChanged: (handler) =>
      window.oorty.onDesktopZoomLevelChanged?.(handler) ?? (() => {}),
    onTaskNotificationClick: (handler) => window.oorty.onTaskNotificationClick(handler),
    exportLogs: () => window.oorty.exportLogs(),
    captureWindowScreenshot: () =>
      window.oorty.captureWindowScreenshot?.() ?? Promise.resolve(null),
    onUpdateReady: (callback) => window.oorty.onUpdateReady(callback),
    onUpdateCheckResult: (callback) => window.oorty.onUpdateCheckResult(callback),
    onUpdateStateChanged: (callback) => window.oorty.onUpdateStateChanged?.(callback) ?? (() => {}),
    getUpdateState: () =>
      window.oorty.getUpdateState?.() ?? Promise.resolve({ kind: "idle", enabled: true }),
    downloadUpdate: () => window.oorty.downloadUpdate?.() ?? Promise.resolve(),
    cancelUpdateDownload: () => window.oorty.cancelUpdateDownload?.() ?? Promise.resolve(),
    openUpdateStatusWindow: () => window.oorty.openUpdateStatusWindow?.() ?? Promise.resolve(),
    getAutoUpdatePreferences: () =>
      window.oorty.getAutoUpdatePreferences?.() ??
      Promise.resolve({ autoDownloadAndInstallUpdates: false }),
    setAutoDownloadAndInstallUpdates: (enabled) =>
      window.oorty.setAutoDownloadAndInstallUpdates?.(enabled) ?? Promise.resolve(),
    getDesktopSessionActivity: () =>
      window.oorty.getDesktopSessionActivity?.() ??
      Promise.resolve({ runningAgentSessionCount: 0 }),
    getOortyStdioTapDevState: () =>
      window.oorty.getOortyStdioTapDevState?.() ??
      Promise.resolve({ enabled: false, visible: false, logDir: "", statePath: "" }),
    onSettingsChanged: (callback) => window.oorty.onSettingsChanged?.(callback) ?? (() => {}),
    onApplicationLocaleChanged: (callback) =>
      window.oorty.onApplicationLocaleChanged?.(callback) ?? (() => {}),
    onPostUpdateReleaseNotes: (callback) => window.oorty.onPostUpdateReleaseNotes(callback),
    acknowledgePostUpdateReleaseNotes: (version) =>
      window.oorty.acknowledgePostUpdateReleaseNotes(version),
    skipUpdateVersion: (version) => window.oorty.skipUpdateVersion?.(version) ?? Promise.resolve(),
    quitAndInstallUpdate: () => window.oorty.quitAndInstallUpdate(),
    getInstalledEditors: () => window.oorty.getInstalledEditors(),
    getApplicationIcon: (bundleId) =>
      window.oorty.getApplicationIcon?.(bundleId) ?? Promise.resolve(null),
    openInEditor: (editorId, path, editorOptions) =>
      window.oorty.openInEditor(editorId, path, editorOptions),
    executeDesktopCommand: (command) => window.oorty.executeDesktopCommand(command),
    setApplicationLocale: (locale) => window.oorty.setApplicationLocale(locale),
    getSystemLocale: () =>
      window.oorty.getSystemLocale?.() ??
      Promise.resolve(navigator.language.toLowerCase().startsWith("zh") ? "zh-CN" : "en-US"),
    setTitleBarTheme: (theme) => window.oorty.setTitleBarTheme(theme),
    getDeviceId: () =>
      (window as Window & { __OORTY_DEVICE_ID__?: string }).__OORTY_DEVICE_ID__ ?? "",
  };
}
