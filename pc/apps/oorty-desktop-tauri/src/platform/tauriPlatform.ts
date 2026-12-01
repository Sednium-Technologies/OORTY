import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { sendNotification } from "@tauri-apps/plugin-notification";
import { open as openShell } from "@tauri-apps/plugin-shell";
import {
  type AifAppendNoteRequest,
  type AifDecryptedBlock,
  type AifInspectResult,
  type AifSearchMatch,
  type IPlatformService,
  type NyxDiffusionFrame,
  type NyxGenerateRequest,
  type NyxModelVariant,
  type OortyNativePlatform,
  type OortyLANSyncStatus,
  type OortyGGUFStatus,
  type OortyHardwareProfile,
  type OortyModelCapabilities,
  type OortyGGUFLaunchOptions,
  type RosetteChatRequest,
  type RosetteGatewayConfig,
  type RosetteReply,
  type EditorInfo,
  type DesktopWindowChromeState,
  type SaveFileRequest,
  type SaveFileResult,
  type Locale,
  type CliAgentInfo,
  type CliAgentModelDefinition,
  type DesktopZoomState,
  type WindowControlsOverlayMetrics,
  type LoadCliMcpFromUserDirectoryRequest,
  type LoadCliMcpFromUserDirectoryResult,
  type SaveCliMcpToUserDirectoryRequest,
  type MigrateLegacyCommonMcpRequest,
  type MigrateLegacyCommonMcpResult,
  DesktopCommandIds,
  SEDNIUM_BRAND,
  type DesktopCommandId,
} from "@oorty/shared";

import { createAntigravityMethods } from "./tauriPlatformAntigravity.js";
import { createHarness2Methods } from "./tauriPlatformHarness2.js";
import { createRemoteGatewayMethods } from "./tauriPlatformRemoteGateway.js";
import {
  createUpdaterNativeMethods,
  createUpdaterPlatformMethods,
} from "./tauriPlatformUpdater.js";
import { clampDesktopZoomLevel, resolveOverlayMetrics } from "./tauriPlatformZoom.js";

let latestZoomLevel = 0;

async function invokeNyxGenerate(
  request: NyxGenerateRequest,
  onFrame?: (frame: NyxDiffusionFrame) => void,
): Promise<NyxDiffusionFrame> {
  const channel = new Channel<NyxDiffusionFrame>();
  channel.onmessage = (frame) => {
    onFrame?.(frame);
  };
  return invoke("nyx_generate", { request, onFrame: channel });
}

export function createTauriPlatform(): IPlatformService {
  const oortyNative: OortyNativePlatform = {
    ...createAntigravityMethods(),
    listCliAgents: async (): Promise<CliAgentInfo[]> => invoke("cli_agents_list"),
    startCliAgent: async (agentId: string, args?: string[]) =>
      invoke("cli_agent_start", { agentId, args }),
    stopCliAgent: async (agentId: string) => invoke("cli_agent_stop", { agentId }),
    getCliAgentModels: async (): Promise<CliAgentModelDefinition[]> => invoke("cli_agent_models"),
    getGGUFStatus: async (): Promise<OortyGGUFStatus> => {
      return invoke("gguf_get_status");
    },
    selectGGUFModel: async () => {
      const selected = await open({
        filters: [{ name: "GGUF Models", extensions: ["gguf"] }],
        multiple: false,
      });
      return typeof selected === "string" ? selected : null;
    },
    selectMmproj: async () => {
      const selected = await open({
        filters: [{ name: "Multimodal Projector", extensions: ["gguf", "bin"] }],
        multiple: false,
      });
      return typeof selected === "string" ? selected : null;
    },
    getHardwareProfile: async (): Promise<OortyHardwareProfile> => invoke("gguf_get_hardware"),
    inspectModel: async (
      modelPath: string,
      mmprojPath?: string,
    ): Promise<OortyModelCapabilities> => {
      const hasVision = Boolean(
        mmprojPath ||
        modelPath.toLowerCase().includes("vision") ||
        modelPath.toLowerCase().includes("vl"),
      );
      return {
        vision: hasVision,
        toolCalling: true,
        contextLength: 8192,
        architecture: "llama",
      };
    },
    startGGUFServer: async (options: OortyGGUFLaunchOptions) => invoke("gguf_start", { options }),
    stopGGUFServer: async () => invoke("gguf_stop"),
    getLANSyncStatus: async (): Promise<OortyLANSyncStatus> => invoke("sync_get_status"),
    startLANSync: async (port?: number, workspacePath?: string, workspaceIdentity?: string) =>
      invoke("sync_start", { port, workspacePath, workspaceIdentity }),
    stopLANSync: async () => invoke("sync_stop"),
    refreshLANSync: async (workspacePath?: string, workspaceIdentity?: string) =>
      invoke("sync_refresh", { workspacePath, workspaceIdentity }),
    setLANSyncRelayUrl: async (url: string | null) => invoke("sync_set_relay_url", { url }),
    ...createRemoteGatewayMethods(),
    ...createUpdaterNativeMethods(),
    aifInspect: async (path: string): Promise<AifInspectResult> => invoke("aif_inspect", { path }),
    aifReadBlock: async (path: string, blockId: string): Promise<AifDecryptedBlock> =>
      invoke("aif_read_block", { path, blockId }),
    aifAppendNote: async (request: AifAppendNoteRequest): Promise<AifInspectResult> =>
      invoke("aif_append_note", { request }),
    aifSearch: async (path: string, query: string): Promise<AifSearchMatch[]> =>
      invoke("aif_search", { path, query }),
    inspectAifFile: async (path: string): Promise<AifInspectResult> => invoke("aif_inspect", { path }),
    generateNyxImage: invokeNyxGenerate,
    nyxGenerateImage: invokeNyxGenerate,
    nyxDetectModel: async (
      modelPath: string,
    ): Promise<{ variant: NyxModelVariant; width: number; height: number }> =>
      invoke("nyx_detect_model", { modelPath }),
    rosetteChat: async (
      config: RosetteGatewayConfig,
      request: RosetteChatRequest,
    ): Promise<RosetteReply> => invoke("rosette_chat", { config, request }),
    ...createHarness2Methods(),
  };

  return {
    canSelectFilePath: true,
    oortyNative,
    selectDirectory: async () => {
      const res = await open({ directory: true, multiple: false });
      return typeof res === "string" ? res : null;
    },
    selectFile: async () => {
      const res = await open({ multiple: false });
      return typeof res === "string" ? res : null;
    },
    selectFiles: async () => {
      const res = await open({ multiple: true });
      if (Array.isArray(res)) return res as string[];
      if (typeof res === "string") return [res];
      return [];
    },
    saveFile: async (payload: SaveFileRequest): Promise<SaveFileResult> => {
      try {
        if (payload.data) {
          const uint8 = new Uint8Array(payload.data);
          const res = await invoke<SaveFileResult>("save_file", {
            payload: {
              suggestedName: payload.suggestedName,
              data: Array.from(uint8),
            },
          });
          return res;
        } else if (payload.sourceUrl) {
          const res = await invoke<SaveFileResult>("save_file", {
            payload: {
              suggestedName: payload.suggestedName,
              sourceUrl: payload.sourceUrl,
            },
          });
          return res;
        }
        return { success: false, error: "Invalid save file payload" };
      } catch (e) {
        return { success: false, error: String(e) };
      }
    },
    openExternal: (url: string) => {
      openShell(url).catch(console.error);
    },
    openInFileManager: async (path: string) => {
      try {
        await invoke("open_in_file_manager", { path });
        return { success: true };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
    openExternalFile: async (path: string) => {
      try {
        await invoke("open_external_file", { path });
        return { success: true };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
    openInEditor: async (editorId: string, path: string, options?: any) => {
      try {
        await invoke("open_in_editor", {
          editorId,
          path,
          line: options?.line,
          col: options?.col,
          remoteTarget: options?.remoteTarget,
          pathKind: options?.pathKind,
        });
        return { success: true };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
    getInstalledEditors: async (): Promise<EditorInfo[]> => {
      try {
        return await invoke<EditorInfo[]>("get_installed_editors");
      } catch {
        return [];
      }
    },
    loadMcpFromUserDirectory: async (
      payload?: LoadCliMcpFromUserDirectoryRequest,
    ): Promise<LoadCliMcpFromUserDirectoryResult> =>
      invoke("mcp_load_from_user_directory", { request: payload ?? {} }),
    saveMcpToUserDirectory: async (
      payload: SaveCliMcpToUserDirectoryRequest,
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        await invoke("mcp_save_to_user_directory", { request: payload });
        return { success: true };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
    migrateLegacyCommonMcp: async (
      payload?: MigrateLegacyCommonMcpRequest,
    ): Promise<MigrateLegacyCommonMcpResult> =>
      invoke("mcp_migrate_legacy_common", { request: payload ?? {} }),
    showTaskNotification: (payload) => {
      sendNotification({
        title: payload.title,
        body: payload.body,
      });
    },
    getDesktopWindowChromeState: async (): Promise<DesktopWindowChromeState> => {
      return invoke("get_desktop_window_chrome_state");
    },
    getDesktopZoomLevel: async (): Promise<DesktopZoomState> => {
      const state = await invoke<DesktopZoomState>("get_desktop_zoom_level");
      latestZoomLevel = clampDesktopZoomLevel(state.zoomLevel);
      return { zoomLevel: latestZoomLevel };
    },
    onDesktopZoomLevelChanged: (handler: (state: DesktopZoomState) => void) => {
      let unlistenFn: (() => void) | null = null;
      listen<DesktopZoomState>("oorty:desktop-zoom-level-changed", (event) => {
        latestZoomLevel = clampDesktopZoomLevel(event.payload.zoomLevel);
        handler({ zoomLevel: latestZoomLevel });
      }).then((unlisten) => {
        unlistenFn = unlisten;
      });
      return () => {
        if (unlistenFn) {
          unlistenFn();
        }
      };
    },
    getWindowControlsOverlayMetrics: (): WindowControlsOverlayMetrics =>
      resolveOverlayMetrics(latestZoomLevel),
    onWindowControlsOverlayChanged: (handler: (metrics: WindowControlsOverlayMetrics) => void) => {
      let unlistenFn: (() => void) | null = null;
      listen<WindowControlsOverlayMetrics>("oorty:window-controls-overlay-changed", (event) => {
        handler(event.payload);
      }).then((unlisten) => {
        unlistenFn = unlisten;
      });
      return () => {
        if (unlistenFn) {
          unlistenFn();
        }
      };
    },
    onDesktopWindowChromeStateChanged: (handler: (state: DesktopWindowChromeState) => void) => {
      let unlistenFn: (() => void) | null = null;
      listen<DesktopWindowChromeState>("oorty:window-chrome-state-changed", (event) => {
        handler(event.payload);
      }).then((unlisten) => {
        unlistenFn = unlisten;
      });
      return () => {
        if (unlistenFn) {
          unlistenFn();
        }
      };
    },
    getSystemLocale: async (): Promise<Locale> => {
      try {
        const loc = await invoke<string>("get_system_locale");
        return (loc as Locale) || "en-US";
      } catch {
        return "en-US";
      }
    },
    setApplicationLocale: async (locale: Locale) => {
      await invoke("set_application_locale", { locale });
    },
    executeDesktopCommand: async (command: DesktopCommandId) => {
      switch (command) {
        case DesktopCommandIds.MinimizeWindow:
          return invoke("window_minimize");
        case DesktopCommandIds.ToggleMaximizeWindow:
          return invoke("window_toggle_maximize");
        case DesktopCommandIds.CloseWindow:
          return invoke("window_close");
        case DesktopCommandIds.ToggleFullScreen:
          return invoke("window_toggle_fullscreen");
        case DesktopCommandIds.ResetWindowSize:
          return invoke("window_reset_size");
        case DesktopCommandIds.ResetZoom:
          return invoke("desktop_adjust_zoom", { action: "reset" });
        case DesktopCommandIds.ZoomIn:
          return invoke("desktop_adjust_zoom", { action: "in" });
        case DesktopCommandIds.ZoomOut:
          return invoke("desktop_adjust_zoom", { action: "out" });
        case DesktopCommandIds.CheckForUpdates:
          return invoke("updater_check");
        case DesktopCommandIds.RelaunchApp:
          return invoke("updater_install");
        case DesktopCommandIds.GetCuaOsSupport:
          return { kind: "supported" };
        default:
          return;
      }
    },
    getDeviceId: () => {
      let id = typeof localStorage !== "undefined" ? localStorage.getItem("oorty:device-id") : null;
      if (!id) {
        id = `oorty-${crypto.randomUUID().slice(0, 18)}`;
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("oorty:device-id", id);
        }
      }
      return id;
    },
    onRemoteConnectionLog: () => () => {},
    onRemoteSessionClosed: () => () => {},
    onBotRemoteWorkspaceReconnected: () => () => {},
    activateOrSetWorkspace: async () => ({ activated: false }),
    connectRemote: async () => ({ success: false }),
    disposeRemoteSession: async () => {},
    isDockerAvailable: async () => false,
    listWSLDistros: async () => [],
    listDockerContainers: async () => [],
    listSSHConfigAliases: async () => [],
    registerOAuthState: () => {},
    onOAuthCallback: () => () => {},
    onPaymentCallback: () => () => {},
    notifyRendererReady: () => {},
    reportTelemetryEvent: async () => {},
    reportArmsCustomEvent: async () => {},
    syncWindowTabs: () => {},
    syncWindowUnreadCount: () => {},
    syncActiveTaskSession: () => {},
    onFocusTab: () => () => {},
    onNewTab: () => () => {},
    onNewTask: () => () => {},
    onOpenWorkspace: () => () => {},
    onWindowFullscreenChanged: (handler: (isFullscreen: boolean) => void) => {
      let unlistenFn: (() => void) | null = null;
      listen<boolean>("oorty:window-fullscreen-changed", (event) => {
        handler(event.payload);
      }).then((unlisten) => {
        unlistenFn = unlisten;
      });
      return () => {
        if (unlistenFn) {
          unlistenFn();
        }
      };
    },
    onTaskNotificationClick: () => () => {},
    exportLogs: async () => ({ success: false }),
    captureWindowScreenshot: async () => null,
    openFeedback: async () => {
      await openShell(SEDNIUM_BRAND.githubIssuesUrl).catch(console.error);
    },
    openCommunity: async () => {
      await openShell(SEDNIUM_BRAND.githubDiscussionsUrl).catch(console.error);
    },
    canOpenCommunity: async () => true,
    setTitleBarTheme: async () => {},
    ...createUpdaterPlatformMethods(),
  };
}
