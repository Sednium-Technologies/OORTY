import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  IPlatformService,
  OortyNativePlatform,
  PostUpdateReleaseNotesPayload,
  ReleaseUpdateConfig,
  RuntimeBinaryStatus,
  RuntimeEngineKind,
  RuntimeInstallReceipt,
  UpdateCheckResultPayload,
  UpdateStatePayload,
} from "@oorty/shared";

export function subscribeTauriEvent<T>(
  eventName: string,
  handler: (payload: T) => void,
): () => void {
  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  listen<T>(eventName, (event) => {
    handler(event.payload);
  })
    .then((unlisten) => {
      if (disposed) {
        unlisten();
      } else {
        unlistenFn = unlisten;
      }
    })
    .catch(console.error);
  return () => {
    disposed = true;
    if (unlistenFn) {
      unlistenFn();
    }
  };
}

export function createUpdaterNativeMethods(): Pick<
  OortyNativePlatform,
  | "getReleaseUpdateConfig"
  | "setReleaseUpdateConfig"
  | "listRuntimeStatuses"
  | "installRuntimeBinary"
  | "rollbackRuntimeBinary"
> {
  return {
    getReleaseUpdateConfig: async (): Promise<ReleaseUpdateConfig> => invoke("updater_get_config"),
    setReleaseUpdateConfig: async (config: ReleaseUpdateConfig): Promise<ReleaseUpdateConfig> =>
      invoke("updater_set_config", { config }),
    listRuntimeStatuses: async (): Promise<RuntimeBinaryStatus[]> => invoke("runtime_list_status"),
    installRuntimeBinary: async (
      engine: RuntimeEngineKind,
      version?: string,
    ): Promise<RuntimeInstallReceipt> => invoke("runtime_install", { engine, version }),
    rollbackRuntimeBinary: async (engine: RuntimeEngineKind): Promise<RuntimeBinaryStatus> =>
      invoke("runtime_rollback", { engine }),
  };
}

export function createUpdaterPlatformMethods(): Pick<
  IPlatformService,
  | "checkForUpdates"
  | "getUpdateState"
  | "downloadUpdate"
  | "cancelUpdateDownload"
  | "skipUpdateVersion"
  | "quitAndInstallUpdate"
  | "onUpdateReady"
  | "onUpdateCheckResult"
  | "onUpdateStateChanged"
  | "onPostUpdateReleaseNotes"
  | "acknowledgePostUpdateReleaseNotes"
> {
  return {
    checkForUpdates: async (): Promise<UpdateCheckResultPayload> => invoke("updater_check"),
    getUpdateState: async (): Promise<UpdateStatePayload> => invoke("updater_get_state"),
    downloadUpdate: async (): Promise<void> => {
      await invoke("updater_download");
    },
    cancelUpdateDownload: async (): Promise<void> => {
      await invoke("updater_cancel_download");
    },
    skipUpdateVersion: async (version: string): Promise<void> => {
      await invoke("updater_skip_version", { version });
    },
    quitAndInstallUpdate: async (): Promise<void> => {
      await invoke("updater_install");
    },
    onUpdateReady: (callback: (version: string) => void) =>
      subscribeTauriEvent<string>("oorty:update-ready", callback),
    onUpdateCheckResult: (callback: (payload: UpdateCheckResultPayload) => void) =>
      subscribeTauriEvent<UpdateCheckResultPayload>("oorty:update-check-result", callback),
    onUpdateStateChanged: (callback: (payload: UpdateStatePayload) => void) =>
      subscribeTauriEvent<UpdateStatePayload>("oorty:update-state", callback),
    onPostUpdateReleaseNotes: (callback: (payload: PostUpdateReleaseNotesPayload) => void) =>
      subscribeTauriEvent<PostUpdateReleaseNotesPayload>("oorty:post-update-release-notes", callback),
    acknowledgePostUpdateReleaseNotes: async (version: string): Promise<void> => {
      await invoke("updater_acknowledge_release_notes", { version });
    },
  };
}
