/* eslint-disable max-lines -- Tauri 服务访问器集中维护全部 IPC 契约，待逐项迁移后再拆分。 */
import { invoke, Channel } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { connectViaWebSocket } from "@oorty/client";
import { Emitter } from "@oorty/rpc";
import type {
  IServiceAccessor,
  IFileService,
  ITerminalService,
  IGitService,
  ISettingService,
  ICredentialService,
  IBroadcastService,
  ISystemService,
  IFileWatcherService,
  IMemoryService,
  BroadcastMessage,
} from "@oorty/services";
import type { AppSettings, GitFileChange, GitRepositorySummary } from "@oorty/shared";

export interface SidecarReadyInfo {
  port: number;
  token: string;
  http_url: string;
  ws_url: string;
  capability: string;
}

let sidecarAccessorPromise: Promise<IServiceAccessor> | null = null;
let resolvedSidecarAccessor: IServiceAccessor | null = null;

export function ensureSidecarAccessor(): Promise<IServiceAccessor> {
  if (resolvedSidecarAccessor) {
    return Promise.resolve(resolvedSidecarAccessor);
  }
  if (!sidecarAccessorPromise) {
    sidecarAccessorPromise = (async () => {
      const ready = await invoke<SidecarReadyInfo>("sidecar_ensure_ready");
      const hostWsUrl = `ws://127.0.0.1:${ready.port}/ws/host?capability=${encodeURIComponent(ready.capability)}`;
      const accessor = await connectViaWebSocket(hostWsUrl, {
        onClose: () => {
          if (resolvedSidecarAccessor === accessor) {
            resolvedSidecarAccessor = null;
            sidecarAccessorPromise = null;
          }
        },
      });
      resolvedSidecarAccessor = accessor;
      return accessor;
    })().catch((err) => {
      sidecarAccessorPromise = null;
      throw err;
    });
  }
  return sidecarAccessorPromise;
}

function isEventName(name: string): boolean {
  return (
    name.length >= 3 &&
    name[0] === "o" &&
    name[1] === "n" &&
    name.charCodeAt(2) >= 65 &&
    name.charCodeAt(2) <= 90
  );
}

function isDynamicEventName(name: string): boolean {
  return (
    name.length >= 10 &&
    name.startsWith("onDynamic") &&
    name.charCodeAt(9) >= 65 &&
    name.charCodeAt(9) <= 90
  );
}

function createLazySidecarService<K extends keyof IServiceAccessor>(
  serviceKey: K,
): NonNullable<IServiceAccessor[K]> {
  const subscribeLazy = (
    subscribeUpstream: (
      targetService: any,
      listener: (...args: any[]) => void,
    ) => { dispose: () => void },
  ) => {
    return (listener: (...args: any[]) => void) => {
      if (resolvedSidecarAccessor) {
        const targetService = resolvedSidecarAccessor[serviceKey] as any;
        return subscribeUpstream(targetService, listener);
      }
      let disposed = false;
      let upstreamDisposable: { dispose: () => void } | undefined;
      void ensureSidecarAccessor()
        .then((accessor) => {
          if (disposed) return;
          const targetService = accessor[serviceKey] as any;
          upstreamDisposable = subscribeUpstream(targetService, listener);
        })
        .catch((err) => {
          console.error(
            `[Oorty Desktop] Lazy subscription failed for ${String(serviceKey)}:`,
            err,
          );
        });
      return {
        dispose: () => {
          disposed = true;
          upstreamDisposable?.dispose();
        },
      };
    };
  };

  return new Proxy({} as NonNullable<IServiceAccessor[K]>, {
    get(_target, prop) {
      if (typeof prop === "symbol" || prop === "then" || prop === "toJSON") {
        return undefined;
      }
      if (typeof prop === "string") {
        if (isDynamicEventName(prop)) {
          return (arg: unknown) =>
            subscribeLazy((targetService, listener) => targetService[prop](arg)(listener));
        }
        if (isEventName(prop)) {
          return subscribeLazy((targetService, listener) => targetService[prop](listener));
        }
        return async (...args: unknown[]) => {
          const accessor = resolvedSidecarAccessor ?? (await ensureSidecarAccessor());
          const targetService = accessor[serviceKey] as any;
          return targetService[prop](...args);
        };
      }
      return undefined;
    },
  });
}

// 1. File Service
const fileService: IFileService = {
  searchWorkspaceFiles: async (params) => {
    const entries = await invoke<Array<{ path: string; name: string; is_dir: boolean }>>(
      "file_search_workspace",
      {
        rootPath: params.rootPath,
        query: params.query,
        limit: params.limit,
      },
    );
    return entries.map((e) => ({
      name: e.name,
      path: e.path,
      relativePath: e.path.startsWith(params.rootPath)
        ? e.path.slice(params.rootPath.length).replace(/^[/\\]/, "")
        : e.name,
      type: e.is_dir ? "directory" : "file",
    }));
  },
  readdir: async (params) => {
    const entries = await invoke<Array<{ path: string; name: string; is_dir: boolean }>>(
      "file_readdir",
      {
        path: params.path,
        includeHidden: params.includeHidden,
      },
    );
    return entries.map((e) => ({
      name: e.name,
      path: e.path,
      type: e.is_dir ? "directory" : "file",
    }));
  },
  stat: async (params) => {
    const s = await invoke<{
      path: string;
      type: "file" | "directory";
      size: number;
      mtimeMs: number;
    }>("file_stat", { path: params.path });
    return {
      path: s.path,
      type: s.type,
      size: s.size,
      mtimeMs: s.mtimeMs,
    };
  },
  checkFilesExist: async (params) => {
    return invoke<Array<{ path: string; exists: boolean }>>("file_check_exists", {
      paths: params.paths,
    });
  },
  resolvePath: async (params) => {
    return invoke<string>("file_resolve_path", { path: params.path });
  },
  ensureConversationWorkspace: async () => {
    const target = await invoke<string>("file_resolve_path", {
      path: "~/.oorty/workspaces/conversation",
    });
    await invoke("file_ensure_dir", { path: target });
    return {
      path: target,
      created: true,
      workspacePurpose: "conversation",
    };
  },
  createDefaultWorkspace: async () => {
    const target = await invoke<string>("file_resolve_path", {
      path: "~/.oorty/workspaces/default",
    });
    await invoke("file_ensure_dir", { path: target });
    return { path: target };
  },
  createScratchWorkspace: async (params) => {
    const target = await invoke<string>("file_resolve_path", {
      path: `~/.oorty/workspaces/scratch/${params.name}`,
    });
    await invoke("file_ensure_dir", { path: target });
    return { path: target };
  },
  readTextFile: async (params) => {
    const content = await invoke<string>("file_read_text", {
      path: params.path,
      offset: params.offset,
      length: params.length,
    });
    return {
      path: params.path,
      content,
      offset: params.offset ?? 0,
      bytesRead: content.length,
      totalBytes: content.length,
      truncated: false,
      isBinary: false,
    };
  },
  readMediaPreview: async (params) => {
    const ext = params.path.split(".").pop()?.toLowerCase() || "";
    const mediaType =
      ext === "png"
        ? "image/png"
        : ext === "jpg" || ext === "jpeg"
          ? "image/jpeg"
          : ext === "svg"
            ? "image/svg+xml"
            : ext === "gif"
              ? "image/gif"
              : ext === "webp"
                ? "image/webp"
                : "application/octet-stream";
    const bytes = await invoke<number[]>("file_read_range", {
      path: params.path,
      offset: 0,
      length: params.maxBytes ?? 1024 * 1024,
    });
    const uint8 = new Uint8Array(bytes);
    let binary = "";
    for (let i = 0; i < uint8.length; i++) {
      binary += String.fromCharCode(uint8[i]!);
    }
    return {
      path: params.path,
      mediaType,
      dataBase64: btoa(binary),
      totalBytes: bytes.length,
    };
  },
  readFileRange: async (params) => {
    const bytes = await invoke<number[]>("file_read_range", {
      path: params.path,
      offset: params.offset,
      length: params.length,
    });
    return new Uint8Array(bytes);
  },
  readBinaryPreview: async (params) => {
    const bytes = await invoke<number[]>("file_read_range", {
      path: params.path,
      offset: 0,
      length: params.maxBytes ?? 32768,
    });
    const uint8 = new Uint8Array(bytes);
    let binary = "";
    for (let i = 0; i < uint8.length; i++) {
      binary += String.fromCharCode(uint8[i]!);
    }
    return {
      path: params.path,
      dataBase64: btoa(binary),
      totalBytes: bytes.length,
    };
  },
  listWorkspaceFilesLength: async () => 0,
  listWorkspaceFilesRange: async () => "",
  readWorkspaceFileSearchIgnore: async () => ({ content: "", source: "template" }),
  applyWorkspaceFileSearchIgnoreTransform: async () => ({ content: "" }),
  writeWorkspaceFileSearchIgnore: async () => {},
};

// 2. Terminal Service
const terminalDataEmitters = new Map<string, Emitter<string>>();
const terminalExitEmitters = new Map<string, Emitter<number>>();

const terminalService: ITerminalService = {
  create: async (params) => {
    const id = `term-${crypto.randomUUID()}`;
    const channel = new Channel<string>();
    let dataEmitter = terminalDataEmitters.get(id);
    if (!dataEmitter) {
      dataEmitter = new Emitter<string>();
      terminalDataEmitters.set(id, dataEmitter);
    }
    const emitterRef = dataEmitter;
    channel.onmessage = (chunk: string) => {
      emitterRef.fire(chunk);
    };

    const exitChannel = new Channel<number>();
    let exitEmitter = terminalExitEmitters.get(id);
    if (!exitEmitter) {
      exitEmitter = new Emitter<number>();
      terminalExitEmitters.set(id, exitEmitter);
    }
    const exitEmitterRef = exitEmitter;
    exitChannel.onmessage = (code: number) => {
      exitEmitterRef.fire(code);
    };

    const res = await invoke<{
      id: string;
      shell: string;
      fontFamily: string;
      fontSize?: number;
      fontFamilySource: string;
    }>("terminal_create", {
      id,
      cols: params.cols,
      rows: params.rows,
      cwd: params.cwd,
      onData: channel,
      onExit: exitChannel,
    });

    return {
      id: res.id,
      shell: res.shell,
      fontFamily: res.fontFamily,
      fontSize: res.fontSize,
      fontFamilySource: res.fontFamilySource as any,
    };
  },
  write: async (params) => {
    await invoke("terminal_write", { id: params.id, data: params.data });
  },
  resize: async (params) => {
    await invoke("terminal_resize", { id: params.id, cols: params.cols, rows: params.rows });
  },
  dispose: async (params) => {
    await invoke("terminal_dispose", { id: params.id });
    terminalDataEmitters.delete(params.id);
    terminalExitEmitters.delete(params.id);
  },
  onDynamicData: (id: string) => {
    let emitter = terminalDataEmitters.get(id);
    if (!emitter) {
      emitter = new Emitter<string>();
      terminalDataEmitters.set(id, emitter);
    }
    return emitter.event;
  },
  onDynamicExit: (id: string) => {
    let emitter = terminalExitEmitters.get(id);
    if (!emitter) {
      emitter = new Emitter<number>();
      terminalExitEmitters.set(id, emitter);
    }
    return emitter.event;
  },
};

// 3. Git Service
interface TauriGitStatusEntry {
  path: string;
  status: string;
  is_staged: boolean;
}

async function readGitState(workspacePath: string) {
  const [branches, statuses] = await Promise.all([
    invoke<string[]>("git_get_branches", { repoPath: workspacePath }).catch(() => [] as string[]),
    invoke<TauriGitStatusEntry[]>("git_get_status", { repoPath: workspacePath }).catch(
      () => [] as TauriGitStatusEntry[],
    ),
  ]);
  return { branches, statuses };
}

function toGitChangeKind(status: string): GitFileChange["kind"] {
  return status === "new"
    ? "added"
    : status === "deleted"
      ? "deleted"
      : status === "renamed"
        ? "renamed"
        : "modified";
}

function buildGitSummary(
  workspacePath: string,
  branches: string[],
  statuses: TauriGitStatusEntry[],
): GitRepositorySummary {
  const branchName = branches.find((name) => name !== "HEAD") ?? null;
  return {
    workspacePath,
    repoRoot: workspacePath,
    workspaceInRepoPath: "",
    autoRefreshWatchPaths: [{ path: ".git", recursive: true }],
    branchName,
    trackingBranchName: null,
    headRefType: branchName ? "branch" : "detached",
    ahead: 0,
    behind: 0,
    isDirty: statuses.length > 0,
    isGitAvailable: true,
    isRepository: true,
  };
}

function toGitFileChange(entry: TauriGitStatusEntry): GitFileChange {
  const kind = toGitChangeKind(entry.status);
  return {
    path: entry.path,
    repoRelativePath: entry.path,
    workspaceRelativePath: entry.path,
    kind,
    section: entry.is_staged ? "staged" : kind === "added" ? "untracked" : "unstaged",
    added: 0,
    removed: 0,
    isStaged: entry.is_staged,
    isUntracked: kind === "added" && !entry.is_staged,
    isConflicted: false,
  };
}

const gitService: IGitService = {
  getRepositorySummary: async (params) => {
    const { branches, statuses } = await readGitState(params.workspacePath);
    return buildGitSummary(params.workspacePath, branches, statuses);
  },
  getWorkspaceRepositoryInfo: async (params) => ({
    workspacePath: params.workspacePath,
    kind: "main-tree",
    isGitAvailable: true,
  }),
  getLocalBranches: async (params) => {
    const branches = await invoke<string[]>("git_get_branches", { repoPath: params.workspacePath }).catch(
      () => [] as string[],
    );
    return {
      headRefType: "branch",
      currentBranchName: branches.find((name) => name !== "HEAD") ?? null,
      branches: branches
        .filter((name) => name !== "HEAD")
        .map((name) => ({
          name,
          isCurrent: false,
          upstreamName: null,
          commitHash: null,
          commitTimestampMs: null,
        })),
    };
  },
  getCommitGraph: async () => ({
    commits: [],
    hasMore: false,
  }),
  switchBranch: async (params) => {
    const { branches, statuses } = await readGitState(params.workspacePath);
    return {
      ok: true,
      action: "switch",
      branchName: params.targetBranchName,
      didChange: true,
      created: false,
      summary: buildGitSummary(params.workspacePath, branches, statuses),
      issues: [],
    };
  },
  createBranchAndSwitch: async (params) => {
    const { branches, statuses } = await readGitState(params.workspacePath);
    return {
      ok: true,
      action: "create-and-switch",
      branchName: params.branchName,
      didChange: true,
      created: true,
      summary: buildGitSummary(params.workspacePath, branches, statuses),
      issues: [],
    };
  },
  getChanges: async (params) => {
    const { statuses } = await readGitState(params.workspacePath);
    return statuses.map(toGitFileChange);
  },
  getIgnoredPaths: async () => [],
  getDiff: async (params) => {
    const patch = await invoke<string>("git_get_diff", { repoPath: params.workspacePath }).catch(() => "");
    return {
      path: params.path,
      availability: "patch",
      patch,
      beforeContent: null,
      afterContent: null,
      summary: null,
    };
  },
  getBranchComparison: async () => ({
    baseRef: null,
    headRef: null,
    comparisonLabel: null,
    changes: [],
  }),
  stagePaths: async () => {},
  unstagePaths: async () => {},
  discardPaths: async () => {},
  generateCommitMessage: async () => ({
    message: "feat: update project files",
    providerId: "antigravity",
    model: "gemini-2.5-flash",
  }),
  commit: async (params) => {
    const { branches, statuses } = await readGitState(params.workspacePath);
    return {
      commitHash: "head",
      summary: buildGitSummary(params.workspacePath, branches, statuses),
    };
  },
  push: async (params) => {
    const { branches, statuses } = await readGitState(params.workspacePath);
    return {
      branchName: branches.find((name) => name !== "HEAD") ?? null,
      trackingBranchName: null,
      remoteName: null,
      setUpstream: false,
      summary: buildGitSummary(params.workspacePath, branches, statuses),
    };
  },
  getIdentity: async () => ({
    userName: "Developer",
    userEmail: "dev@oorty.local",
    nameSource: "fallback",
    emailSource: "fallback",
    scopeLabel: null,
  }),
  refresh: async (params) => {
    const { branches, statuses } = await readGitState(params.workspacePath);
    const changes = statuses.map(toGitFileChange);
    return {
      summary: buildGitSummary(params.workspacePath, branches, statuses),
      identity: null,
      unstagedChanges: changes.filter((change) => !change.isStaged),
      stagedChanges: changes.filter((change) => change.isStaged),
      branchComparison: null,
    };
  },
};

// 4. Setting Service
const defaultAppSettings: AppSettings = {
  recentProjects: [],
  locale: "en-US",
  providerFamilyDomain: "antigravity" as any,
  providerFamilyDomainMigrated: true,
};

const settingService: ISettingService = {
  get: async () => {
    const raw = await invoke<string | null>("storage_get_setting", { key: "app_settings" }).catch(() => null);
    if (raw) {
      try {
        return { ...defaultAppSettings, ...JSON.parse(raw) };
      } catch {}
    }
    return defaultAppSettings;
  },
  update: async (patch) => {
    const current = await settingService.get();
    const next = { ...current, ...patch };
    await invoke("storage_set_setting", {
      key: "app_settings",
      value: JSON.stringify(next),
    });
  },
  updateDataBaseDir: async (newDir) => {
    if (newDir) {
      await invoke("storage_set_setting", { key: "data_base_dir", value: newDir });
    }
  },
  ensureDefaultProject: async (homedir) => {
    const defaultPath = `${homedir}/oorty-workspace`;
    await invoke("file_ensure_dir", { path: defaultPath });
    return { path: defaultPath, created: true };
  },
};

// 5. Credential Service
const credentialService: ICredentialService = {
  load: async (key: string) => {
    return invoke<string | null>("storage_get_setting", { key: `cred:${key}` }).catch(() => null);
  },
  save: async (key: string, value: string) => {
    await invoke("storage_set_setting", { key: `cred:${key}`, value });
  },
  delete: async (key: string) => {
    await invoke("storage_set_setting", { key: `cred:${key}`, value: "" });
  },
};

// 6. Broadcast Service
const broadcastEmitter = new Emitter<BroadcastMessage>();
const broadcastClaims = new Set<string>();

const broadcastService: IBroadcastService = {
  send: async (message: BroadcastMessage) => {
    broadcastEmitter.fire(message);
  },
  acquireClaim: async (key: string) => {
    if (broadcastClaims.has(key)) {
      return { status: "unavailable" };
    }
    broadcastClaims.add(key);
    return {
      status: "acquired",
      lease: { key, token: crypto.randomUUID() },
    };
  },
  commitClaim: async () => {},
  releaseClaim: async (lease) => {
    broadcastClaims.delete(lease.key);
  },
  tryClaim: async (key: string) => {
    if (broadcastClaims.has(key)) return false;
    broadcastClaims.add(key);
    return true;
  },
  onMessage: broadcastEmitter.event,
};

// 7. System Service
const systemService: ISystemService = {
  info: async () => {
    const homedir = await invoke<string>("file_resolve_path", { path: "~" }).catch(() => "/");
    return {
      homedir,
      platform: navigator.userAgent.includes("Windows") ? "win32" : "linux",
    };
  },
  listIntegratedTerminalShells: async () => {
    if (navigator.userAgent.includes("Windows")) {
      return [
        { dialect: "cmd", id: "powershell", label: "PowerShell", path: "powershell.exe", source: "system" },
      ];
    }
    return [
      { dialect: "cmd", id: "bash", label: "Bash", path: "/bin/bash", source: "system" },
    ];
  },
  probeIntranet: async () => ({
    isIntranet: true,
    reachedTargetCount: 0,
    requiredSuccessCount: 0,
    totalTargets: 0,
    checkedAt: Date.now(),
    strategy: "mixed",
    results: [],
  }),
};

// 8. File Watcher Service (Rust-native)
interface TauriFileWatchPayload {
  id: string;
  dirPath: string;
  changedPath?: string;
}

const fileWatcherService: IFileWatcherService = {
  watch: async (params) => {
    const id = await invoke<string>("file_watch", {
      path: params.path,
      recursive: params.recursive ?? false,
    });
    return { id };
  },
  unwatch: async (params) => {
    await invoke("file_unwatch", { id: params.id });
  },
  disposeAll: () => {
    void invoke("file_dispose_all");
  },
  onDynamicChange: (id) => (listener) => {
    let disposed = false;
    let unlisten: UnlistenFn | undefined;
    void listen<TauriFileWatchPayload>("oorty:file-watch", (event) => {
      if (event.payload.id !== id) {
        return;
      }
      listener({
        dirPath: event.payload.dirPath,
        ...(event.payload.changedPath ? { changedPath: event.payload.changedPath } : {}),
      });
    }).then((remove) => {
      if (disposed) {
        remove();
      } else {
        unlisten = remove;
      }
    });
    return {
      dispose: () => {
        disposed = true;
        unlisten?.();
      },
    };
  },
};
// 9. Memory Service (Rust-native)
const memoryService: IMemoryService = {
  listProjectMemories: async (params) => {
    const workspacePaths = params?.workspacePaths ?? [];
    const results: Array<{
      id: string;
      label: string;
      updatedAt: number;
      files: Array<{
        name: string;
        path: string;
        kind: "index" | "item" | "aif";
        size: number;
        updatedAt: number;
      }>;
    }> = [];
    const seen = new Set<string>();

    for (const rawPath of workspacePaths) {
      const trimmed = rawPath.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);

      const scanDirs = [
        { dir: trimmed, prefix: "" },
        { dir: `${trimmed.replace(/[/\\]+$/, "")}/.oorty`, prefix: ".oorty/" },
      ];
      const aifFiles: Array<{
        name: string;
        path: string;
        kind: "index" | "item" | "aif";
        size: number;
        updatedAt: number;
      }> = [];

      for (const { dir, prefix } of scanDirs) {
        try {
          const entries = await invoke<
            Array<{ path: string; name: string; is_dir: boolean; size?: number; modified_ms?: number }>
          >("file_readdir", { path: dir, includeHidden: false });
          for (const entry of entries) {
            if (!entry.is_dir && entry.name.endsWith(".ai") && entry.name.length > 3) {
              aifFiles.push({
                name: `${prefix}${entry.name}`,
                path: entry.path,
                kind: "aif",
                size: entry.size ?? 0,
                updatedAt: entry.modified_ms ?? Date.now(),
              });
            }
          }
        } catch {
          // Directory may not exist (e.g. .oorty); ignore cleanly.
        }
      }

      if (aifFiles.length > 0) {
        aifFiles.sort((a, b) => a.name.localeCompare(b.name, "en"));
        const label = trimmed.split(/[/\\]/).filter(Boolean).pop() || trimmed;
        results.push({
          id: trimmed,
          label,
          updatedAt: Math.max(...aifFiles.map((f) => f.updatedAt)),
          files: aifFiles,
        });
      }
    }

    return results;
  },
  readProjectMemoryFile: async (params) => {
    if (params.fileName.endsWith(".ai")) {
      const basePath = params.workspacePaths?.[0] ?? params.workspaceId;
      const targetPath = params.fileName.startsWith("/")
        ? params.fileName
        : `${basePath.replace(/[/\\]+$/, "")}/${params.fileName}`;
      const inspected = await invoke<unknown>("aif_inspect", { path: targetPath });
      return {
        content: JSON.stringify(inspected, null, 2),
        updatedAt: Date.now(),
      };
    }
    return { content: "", updatedAt: Date.now() };
  },
};

// 10. Hybrid Service Accessor (Rust-native at t=0 + lazy Node-sidecar RPC)
export function createNativeServiceAccessor(): IServiceAccessor {
  return {
    fileService,
    mediaPreviewService: createLazySidecarService("mediaPreviewService"),
    gitService,
    gitCheckpointService: createLazySidecarService("gitCheckpointService"),
    systemService,
    terminalService,
    settingService,
    onboardingRecordService: createLazySidecarService("onboardingRecordService"),
    credentialService,
    broadcastService,
    oortyTaskService: createLazySidecarService("oortyTaskService"),
    windowControllerService: createLazySidecarService("windowControllerService"),
    oortyAgentService: createLazySidecarService("oortyAgentService"),
    oortySessionService: createLazySidecarService("oortySessionService"),
    cuaPermissionService: createLazySidecarService("cuaPermissionService"),
    conversationShareService: createLazySidecarService("conversationShareService"),
    botsService: createLazySidecarService("botsService"),
    fileWatcherService,
    oauthService: createLazySidecarService("oauthService"),
    providerSettingsService: createLazySidecarService("providerSettingsService"),
    modelSelectionService: createLazySidecarService("modelSelectionService"),
    usageStatsService: createLazySidecarService("usageStatsService"),
    codingPlanSubscriptionService: createLazySidecarService("codingPlanSubscriptionService"),
    clientConfigService: createLazySidecarService("clientConfigService"),
    clientScenesService: createLazySidecarService("clientScenesService"),
    offPeakTaskService: createLazySidecarService("offPeakTaskService"),
    skillsService: createLazySidecarService("skillsService"),
    skillSyncService: createLazySidecarService("skillSyncService"),
    mcpSyncService: createLazySidecarService("mcpSyncService"),
    pluginSyncService: createLazySidecarService("pluginSyncService"),
    pluginsService: createLazySidecarService("pluginsService"),
    pluginManagementService: createLazySidecarService("pluginManagementService"),
    subagentsService: createLazySidecarService("subagentsService"),
    commandsService: createLazySidecarService("commandsService"),
    hooksService: createLazySidecarService("hooksService"),
    memoryService,
    settingsSyncService: createLazySidecarService("settingsSyncService"),
    feedbackService: createLazySidecarService("feedbackService"),
    promptAttachmentTransferService: createLazySidecarService("promptAttachmentTransferService"),
  };
}

export const createTauriServiceAccessor = createNativeServiceAccessor;
