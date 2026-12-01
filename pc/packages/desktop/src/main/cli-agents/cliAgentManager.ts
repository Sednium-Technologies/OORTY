import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { logger } from "../logger.js";

export interface InstalledAgentInfo {
  id: string;
  displayName: string;
  binaryPath: string | null;
  version: string | null;
  installed: boolean;
  status: "idle" | "running";
}

export interface CliAgentModelDefinition {
  agentId: string;
  modelId: string;
  displayName: string;
  contextWindow?: number;
  maxOutputTokens?: number;
}

export interface CliAgentConfig {
  id: string;
  displayName: string;
  binaryName: string;
  candidateRelativePaths: string[];
  candidateAbsolutePaths: string[];
}

export interface CliAgentManagerOptions {
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  existsSyncImpl?: (path: string) => boolean;
  spawnSyncImpl?: typeof spawnSync;
  spawnImpl?: typeof spawn;
}

export const KNOWN_CLI_AGENTS: CliAgentConfig[] = [
  {
    id: "opencode",
    displayName: "OpenCode",
    binaryName: "opencode",
    candidateRelativePaths: [".opencode/bin/opencode"],
    candidateAbsolutePaths: ["/usr/bin/opencode", "/usr/local/bin/opencode"],
  },
  {
    id: "claude",
    displayName: "Claude Code",
    binaryName: "claude",
    candidateRelativePaths: [".local/bin/claude", ".claude/bin/claude"],
    candidateAbsolutePaths: ["/usr/bin/claude", "/usr/local/bin/claude"],
  },
  {
    id: "commandcode",
    displayName: "CommandCode",
    binaryName: "commandcode",
    candidateRelativePaths: [".commandcode/bin/commandcode"],
    candidateAbsolutePaths: [],
  },
  {
    id: "antigravity",
    displayName: "Antigravity (Agy)",
    binaryName: "agy",
    candidateRelativePaths: [".gemini/antigravity/bin/agy"],
    candidateAbsolutePaths: [],
  },
  {
    id: "cursor",
    displayName: "Cursor CLI",
    binaryName: "cursor",
    candidateRelativePaths: [],
    candidateAbsolutePaths: ["/usr/bin/cursor"],
  },
];

export const CLI_AGENT_MODELS: Record<string, CliAgentModelDefinition[]> = {
  opencode: [
    {
      agentId: "opencode",
      modelId: "opencode/claude-3-7-sonnet",
      displayName: "Claude 3.7 Sonnet (OpenCode)",
      contextWindow: 200_000,
      maxOutputTokens: 64_000,
    },
    {
      agentId: "opencode",
      modelId: "opencode/claude-3-5-sonnet",
      displayName: "Claude 3.5 Sonnet (OpenCode)",
      contextWindow: 200_000,
      maxOutputTokens: 8_192,
    },
    {
      agentId: "opencode",
      modelId: "opencode/gpt-4o",
      displayName: "GPT-4o (OpenCode)",
      contextWindow: 128_000,
      maxOutputTokens: 16_384,
    },
    {
      agentId: "opencode",
      modelId: "opencode/deepseek-r1",
      displayName: "DeepSeek R1 (OpenCode)",
      contextWindow: 128_000,
      maxOutputTokens: 16_384,
    },
  ],
  claude: [
    {
      agentId: "claude",
      modelId: "claude/claude-3-7-sonnet",
      displayName: "Claude 3.7 Sonnet (Claude Code)",
      contextWindow: 200_000,
      maxOutputTokens: 64_000,
    },
    {
      agentId: "claude",
      modelId: "claude/claude-3-5-sonnet",
      displayName: "Claude 3.5 Sonnet (Claude Code)",
      contextWindow: 200_000,
      maxOutputTokens: 8_192,
    },
    {
      agentId: "claude",
      modelId: "claude/claude-3-5-haiku",
      displayName: "Claude 3.5 Haiku (Claude Code)",
      contextWindow: 200_000,
      maxOutputTokens: 8_192,
    },
  ],
  commandcode: [
    {
      agentId: "commandcode",
      modelId: "commandcode/command-r-plus",
      displayName: "Cohere Command R+ (CommandCode)",
      contextWindow: 128_000,
      maxOutputTokens: 4_096,
    },
    {
      agentId: "commandcode",
      modelId: "commandcode/command-r",
      displayName: "Cohere Command R (CommandCode)",
      contextWindow: 128_000,
      maxOutputTokens: 4_096,
    },
  ],
  antigravity: [
    {
      agentId: "antigravity",
      modelId: "antigravity/gemini-2.5-pro",
      displayName: "Gemini 2.5 Pro (Antigravity)",
      contextWindow: 1_000_000,
      maxOutputTokens: 65_536,
    },
    {
      agentId: "antigravity",
      modelId: "antigravity/gemini-2.5-flash",
      displayName: "Gemini 2.5 Flash (Antigravity)",
      contextWindow: 1_000_000,
      maxOutputTokens: 65_536,
    },
    {
      agentId: "antigravity",
      modelId: "antigravity/gemini-2.0-flash",
      displayName: "Gemini 2.0 Flash (Antigravity)",
      contextWindow: 1_000_000,
      maxOutputTokens: 8_192,
    },
    {
      agentId: "antigravity",
      modelId: "antigravity/claude-3-7-sonnet",
      displayName: "Claude 3.7 Sonnet (Antigravity)",
      contextWindow: 200_000,
      maxOutputTokens: 64_000,
    },
  ],
};

export class CliAgentManager {
  private static instance: CliAgentManager | null = null;
  private readonly homeDir: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly existsSyncImpl: (path: string) => boolean;
  private readonly spawnSyncImpl: typeof spawnSync;
  private readonly spawnImpl: typeof spawn;
  private readonly runningProcesses = new Map<string, ChildProcess>();

  public constructor(options: CliAgentManagerOptions = {}) {
    this.homeDir = options.homeDir ?? homedir();
    this.env = options.env ?? process.env;
    this.existsSyncImpl = options.existsSyncImpl ?? existsSync;
    this.spawnSyncImpl = options.spawnSyncImpl ?? spawnSync;
    this.spawnImpl = options.spawnImpl ?? spawn;
  }

  public static getInstance(): CliAgentManager {
    CliAgentManager.instance ??= new CliAgentManager();
    return CliAgentManager.instance;
  }

  public findAgentBinary(agentConfig: CliAgentConfig): string | null {
    for (const relPath of agentConfig.candidateRelativePaths) {
      const fullPath = join(this.homeDir, relPath);
      if (this.existsSyncImpl(fullPath)) {
        return fullPath;
      }
    }

    for (const absPath of agentConfig.candidateAbsolutePaths) {
      if (this.existsSyncImpl(absPath)) {
        return absPath;
      }
    }

    const pathValue = this.env.PATH || "";
    const delimiter = process.platform === "win32" ? ";" : ":";
    const pathDirs = pathValue.split(delimiter).filter(Boolean);

    for (const dir of pathDirs) {
      const fullPath = join(dir, agentConfig.binaryName);
      if (this.existsSyncImpl(fullPath)) {
        return fullPath;
      }
      if (process.platform === "win32") {
        for (const ext of [".exe", ".cmd", ".bat"]) {
          const fullPathWithExt = join(dir, `${agentConfig.binaryName}${ext}`);
          if (this.existsSyncImpl(fullPathWithExt)) {
            return fullPathWithExt;
          }
        }
      }
    }

    return null;
  }

  public getAgentVersion(binaryPath: string): string | null {
    try {
      const res = this.spawnSyncImpl(binaryPath, ["--version"], {
        encoding: "utf-8",
        timeout: 3000,
      });
      if (res.status === 0 && res.stdout) {
        return res.stdout.trim().split("\n")[0]?.trim() || null;
      }
    } catch {
      // Ignore probe failure
    }
    return null;
  }

  public detectInstalledAgents(): InstalledAgentInfo[] {
    return KNOWN_CLI_AGENTS.map((config) => {
      const binaryPath = this.findAgentBinary(config);
      const isRunning = this.runningProcesses.has(config.id);
      if (binaryPath) {
        const version = this.getAgentVersion(binaryPath);
        return {
          id: config.id,
          displayName: config.displayName,
          binaryPath,
          version,
          installed: true,
          status: isRunning ? "running" : "idle",
        };
      }
      return {
        id: config.id,
        displayName: config.displayName,
        binaryPath: null,
        version: null,
        installed: false,
        status: "idle",
      };
    });
  }

  public startBackgroundAgent(
    agentId: string,
    args: string[] = [],
  ): { success: boolean; pid?: number; error?: string } {
    const existing = this.runningProcesses.get(agentId);
    if (existing && !existing.killed) {
      return { success: false, error: `Agent ${agentId} is already running`, pid: existing.pid };
    }

    const config = KNOWN_CLI_AGENTS.find((c) => c.id === agentId);
    if (!config) {
      return { success: false, error: `Unknown agent ID: ${agentId}` };
    }

    const binaryPath = this.findAgentBinary(config);
    if (!binaryPath) {
      return { success: false, error: `Agent ${agentId} is not installed` };
    }

    try {
      const proc = this.spawnImpl(binaryPath, args, {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...this.env },
      });

      if (!proc.pid) {
        return { success: false, error: `Failed to spawn ${agentId}` };
      }

      this.runningProcesses.set(agentId, proc);

      proc.stdout?.on("data", (data: Buffer | string) => {
        logger?.debug?.(`[cli-agent:${agentId}] ${data.toString()}`);
      });

      proc.stderr?.on("data", (data: Buffer | string) => {
        logger?.warn?.(`[cli-agent:${agentId}] ${data.toString()}`);
      });

      proc.on("exit", (code, signal) => {
        logger?.info?.(`[cli-agent:${agentId}] exited with code ${code}, signal ${signal}`);
        this.runningProcesses.delete(agentId);
      });

      proc.on("error", (err) => {
        logger?.error?.(`[cli-agent:${agentId}] process error:`, err);
        this.runningProcesses.delete(agentId);
      });

      return { success: true, pid: proc.pid };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { success: false, error: message };
    }
  }

  public stopBackgroundAgent(agentId: string): { success: boolean; error?: string } {
    const proc = this.runningProcesses.get(agentId);
    if (!proc) {
      return { success: false, error: `Agent ${agentId} is not running` };
    }

    try {
      proc.kill("SIGTERM");
      this.runningProcesses.delete(agentId);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { success: false, error: message };
    }
  }

  public async getLiveModelsForAgent(agentId: string): Promise<CliAgentModelDefinition[]> {
    const config = KNOWN_CLI_AGENTS.find((c) => c.id === agentId);
    if (!config) return [];
    const binaryPath = this.findAgentBinary(config);
    if (!binaryPath) return CLI_AGENT_MODELS[agentId] || [];

    if (agentId === "opencode") {
      try {
        const res = await fetch("http://127.0.0.1:4096/api/model", { signal: AbortSignal.timeout(2000) });
        if (res.ok) {
          const data = (await res.json()) as any;
          const rawModels = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
          if (rawModels.length > 0) {
            return rawModels.map((item: any) => ({
              agentId: "opencode",
              modelId: item.id || item.name,
              displayName: `${item.name || item.id} (OpenCode)`,
              contextWindow: item.limit?.context || 128_000,
              maxOutputTokens: item.limit?.output || 8_192,
            }));
          }
        }
      } catch {
        // Fall through to CLI probe
      }

      try {
        const res = this.spawnSyncImpl(binaryPath, ["models"], {
          encoding: "utf-8",
          timeout: 4000,
        });
        if (res.status === 0 && res.stdout) {
          const lines = res.stdout
            .trim()
            .split("\n")
            .map((l) => l.trim())
            .filter((l) => l && !l.startsWith("Error"));
          if (lines.length > 0) {
            return lines.map((line) => {
              const modelId = line;
              const namePart = line.includes("/") ? line.split("/")[1] : line;
              return {
                agentId: "opencode",
                modelId,
                displayName: `${namePart} (OpenCode)`,
                contextWindow: 128_000,
                maxOutputTokens: 8_192,
              };
            });
          }
        }
      } catch {
        // Fallback to static
      }
    }

    return CLI_AGENT_MODELS[agentId] || [];
  }

  public async getAllLiveModels(): Promise<CliAgentModelDefinition[]> {
    const installed = this.detectInstalledAgents().filter((a) => a.installed);
    const results = await Promise.all(
      installed.map(async (agent) => {
        return this.getLiveModelsForAgent(agent.id);
      }),
    );
    return results.flat();
  }

  public getCliAgentModels(): CliAgentModelDefinition[] {
    const installedAgents = this.detectInstalledAgents();
    const installedIds = new Set(installedAgents.filter((a) => a.installed).map((a) => a.id));

    const models: CliAgentModelDefinition[] = [];
    for (const [agentId, agentModels] of Object.entries(CLI_AGENT_MODELS)) {
      if (installedIds.has(agentId) || installedIds.size === 0) {
        models.push(...agentModels);
      }
    }
    return models;
  }
}

export function createCliAgentManager(options?: CliAgentManagerOptions): CliAgentManager {
  return new CliAgentManager(options);
}
