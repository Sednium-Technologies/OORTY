import {
  ProviderConfigService,
  type ProviderConfigLayerSnapshot,
  type ProviderConfigLayerUpdate,
} from "@oorty/provider";
import { NodeOortyBuiltinProviderConfigSource } from "./oorty-builtin-provider-config-source.js";
import {
  EndpointScopedOortyBuiltinSource,
  type EndpointScopedOortyBuiltinSourceOptions,
} from "./endpoint-scoped-oorty-builtin-source.js";
import {
  OortyBuiltinRemoteSynchronizer,
  type OortyBuiltinRemoteSynchronizerOptions,
  type OortyBuiltinRefreshResult,
} from "./oorty-builtin-remote-synchronizer.js";
import {
  NodePersonalProviderConfigRepository,
  type PersonalProviderConfigRecoveryEvent,
} from "./personal-provider-config-repository.js";

export interface NodeProviderConfigRuntimeOptions {
  readonly oortyBuiltinFilePath: string;
  readonly oortyBuiltinActiveFilePath?: string;
  readonly oortyBuiltinRemote?: Omit<OortyBuiltinRemoteSynchronizerOptions, "source">;
  readonly oortyBuiltinEnvironment?: Omit<
    EndpointScopedOortyBuiltinSourceOptions,
    "bundledFilePath"
  >;
  readonly onOortyBuiltinRefreshError?: (error: unknown) => void;
  readonly onPersonalConfigRecovery?: (event: PersonalProviderConfigRecoveryEvent) => void;
  readonly onPersonalConfigPollingError?: (error: unknown) => void;
  readonly personalFilePath: string;
  readonly personalPollingIntervalMs?: number | false;
  readonly importLegacy?: (
    oortyBuiltin: ProviderConfigLayerSnapshot,
  ) => Promise<ProviderConfigLayerUpdate | null>;
  readonly watch?: boolean;
}

/** 组装一个 Node.js 进程内共享的 Oorty Built-in/Personal Config 运行边界。 */
export class NodeProviderConfigRuntime {
  readonly configService: ProviderConfigService;
  readonly #oortyBuiltinSource:
    | NodeOortyBuiltinProviderConfigSource
    | EndpointScopedOortyBuiltinSource;
  readonly #personalRepository: NodePersonalProviderConfigRepository;
  readonly #remoteSynchronizer?: OortyBuiltinRemoteSynchronizer;
  readonly #onRemoteRefreshError?: (error: unknown) => void;
  #startPromise: Promise<void> | null = null;
  #disposed = false;
  readonly #checkListeners = new Set<() => Promise<void>>();
  #checkTimer: ReturnType<typeof setInterval> | null = null;
  #checkInFlight: Promise<void> | null = null;

  constructor(options: NodeProviderConfigRuntimeOptions) {
    this.#oortyBuiltinSource = options.oortyBuiltinEnvironment
      ? new EndpointScopedOortyBuiltinSource({
          bundledFilePath: options.oortyBuiltinFilePath,
          ...options.oortyBuiltinEnvironment,
        })
      : new NodeOortyBuiltinProviderConfigSource({
          bundledFilePath: options.oortyBuiltinFilePath,
          activeFilePath: options.oortyBuiltinActiveFilePath,
          watch: options.watch,
        });
    this.#remoteSynchronizer =
      options.oortyBuiltinRemote &&
      this.#oortyBuiltinSource instanceof NodeOortyBuiltinProviderConfigSource
        ? new OortyBuiltinRemoteSynchronizer({
            source: this.#oortyBuiltinSource,
            ...options.oortyBuiltinRemote,
          })
        : undefined;
    this.#onRemoteRefreshError = options.onOortyBuiltinRefreshError;
    this.#personalRepository = new NodePersonalProviderConfigRepository({
      filePath: options.personalFilePath,
      onRecovery: options.onPersonalConfigRecovery,
      onPollingError: options.onPersonalConfigPollingError,
      pollingIntervalMs: options.personalPollingIntervalMs,
      ...(options.importLegacy
        ? {
            importLegacy: async () => options.importLegacy!(await this.#oortyBuiltinSource.read()),
          }
        : {}),
    });
    this.configService = new ProviderConfigService({
      oortyBuiltinSource: this.#oortyBuiltinSource,
      personalRepository: this.#personalRepository,
    });
  }

  resolveOortyBuiltinActiveFilePath(): Promise<string> {
    return this.#oortyBuiltinSource instanceof NodeOortyBuiltinProviderConfigSource
      ? Promise.resolve(this.#oortyBuiltinSource.activeFilePath)
      : this.#oortyBuiltinSource.resolveActiveFilePath();
  }

  get personalRepository(): import("@oorty/provider").PersonalProviderConfigRepository {
    return this.#personalRepository;
  }

  /** Environment 同一周期检查中恢复未对齐依赖，不被下载 TTL 或失败挡住。 */
  onDidCheckOortyBuiltin(listener: () => Promise<void>): () => void {
    this.#checkListeners.add(listener);
    return () => this.#checkListeners.delete(listener);
  }

  start(): Promise<void> {
    if (this.#disposed) throw new Error("NodeProviderConfigRuntime 已 dispose");
    if (this.#startPromise) return this.#startPromise;
    const startPromise = this.configService.read().then(() => {
      if (this.#disposed) return;
      void this.#checkBackground();
      // Managed Worker 无下载配置也无恢复 owner，不建立周期任务。
      if (
        this.#remoteSynchronizer ||
        this.#oortyBuiltinSource instanceof EndpointScopedOortyBuiltinSource ||
        this.#checkListeners.size > 0
      ) {
        this.#checkTimer = setInterval(() => {
          void this.#checkBackground();
        }, 60_000);
        this.#checkTimer.unref?.();
      }
    });
    this.#startPromise = startPromise;
    void startPromise.catch(() => {
      if (this.#startPromise === startPromise) this.#startPromise = null;
    });
    return startPromise;
  }

  refreshOortyBuiltin(options?: { readonly force?: boolean }): Promise<OortyBuiltinRefreshResult> {
    if (this.#disposed) return Promise.resolve("disposed");
    if (this.#oortyBuiltinSource instanceof EndpointScopedOortyBuiltinSource) {
      return this.#oortyBuiltinSource.refresh(options);
    }
    return this.#remoteSynchronizer?.refresh(options) ?? Promise.resolve("skipped");
  }

  #checkBackground(): Promise<void> {
    if (this.#disposed) return Promise.resolve();
    if (this.#checkInFlight) return this.#checkInFlight;
    const check = Promise.allSettled([
      this.refreshOortyBuiltin(),
      ...[...this.#checkListeners].map((listener) => Promise.resolve().then(listener)),
    ])
      .then((results) => {
        if (this.#disposed) return;
        for (const result of results)
          if (result.status === "rejected") this.#onRemoteRefreshError?.(result.reason);
      })
      .finally(() => {
        if (this.#checkInFlight === check) this.#checkInFlight = null;
      });
    this.#checkInFlight = check;
    return check;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    if (this.#checkTimer) clearInterval(this.#checkTimer);
    this.#checkTimer = null;
    this.#checkListeners.clear();
    this.#remoteSynchronizer?.dispose();
    this.configService.dispose();
    this.#personalRepository.dispose();
    this.#oortyBuiltinSource.dispose();
  }
}

export function createNodeProviderConfigRuntime(
  options: NodeProviderConfigRuntimeOptions,
): NodeProviderConfigRuntime {
  return new NodeProviderConfigRuntime(options);
}
