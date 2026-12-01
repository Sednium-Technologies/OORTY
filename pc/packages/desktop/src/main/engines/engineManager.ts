import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, basename, extname } from "node:path";
import { cpus, totalmem } from "node:os";
import { spawn } from "node:child_process";
import { logger } from "../logger.js";
import { GGUFSupervisor, type GGUFServerStatus, type GGUFLaunchOptions } from "../gguf/ggufSupervisor.js";

export type LocalEngineKind = "gguf" | "litert";

export interface ModelCapabilities {
  vision: boolean;
  toolCalling: boolean;
  contextLength?: number;
  architecture?: string;
}

export interface HardwareProfile {
  cpuCores: number;
  totalRamGb: number;
  gpuVendor: "nvidia" | "amd" | "intel" | "apple" | "cpu";
  vulkanAvailable: boolean;
  cudaAvailable: boolean;
  recommendedGpuLayers: number;
  recommendedThreads: number;
}

export class EngineManager {
  private static instance: EngineManager | null = null;
  private ggufSupervisor: GGUFSupervisor;
  private cachedHardwareProfile: HardwareProfile | null = null;

  private constructor() {
    this.ggufSupervisor = GGUFSupervisor.getInstance();
  }

  public static getInstance(): EngineManager {
    if (!EngineManager.instance) {
      EngineManager.instance = new EngineManager();
    }
    return EngineManager.instance;
  }

  /**
   * Profiling host system hardware capabilities (CPU cores, RAM, GPU accelerators).
   */
  public async getHardwareProfile(): Promise<HardwareProfile> {
    if (this.cachedHardwareProfile) {
      return this.cachedHardwareProfile;
    }

    const cpuList = cpus();
    const cpuCores = cpuList.length;
    const totalRamGb = Math.round(totalmem() / (1024 * 1024 * 1024));
    let vulkanAvailable = false;
    let cudaAvailable = false;
    let gpuVendor: HardwareProfile["gpuVendor"] = "cpu";

    if (process.platform === "darwin") {
      gpuVendor = "apple";
      vulkanAvailable = false;
    } else {
      // Check Vulkan availability
      vulkanAvailable = await new Promise<boolean>((resolve) => {
        const proc = spawn("vulkaninfo", ["--summary"], { stdio: "ignore" });
        proc.on("error", () => resolve(false));
        proc.on("exit", (code) => resolve(code === 0));
      });

      // Check NVIDIA CUDA availability
      cudaAvailable = await new Promise<boolean>((resolve) => {
        const proc = spawn("nvidia-smi", { stdio: "ignore" });
        proc.on("error", () => resolve(false));
        proc.on("exit", (code) => {
          if (code === 0) {
            gpuVendor = "nvidia";
            resolve(true);
          } else {
            resolve(false);
          }
        });
      });

      if (!cudaAvailable && vulkanAvailable) {
        // Distinguish AMD vs Intel vs Generic
        gpuVendor = "intel"; // fallback reasonable default for Linux/MESA
      }
    }

    const recommendedThreads = Math.max(1, Math.min(8, Math.floor(cpuCores * 0.75)));
    const recommendedGpuLayers = (cudaAvailable || vulkanAvailable || gpuVendor === "apple") ? 99 : 0;

    this.cachedHardwareProfile = {
      cpuCores,
      totalRamGb,
      gpuVendor,
      vulkanAvailable,
      cudaAvailable,
      recommendedGpuLayers,
      recommendedThreads,
    };

    logger.info("[EngineManager] Detected Hardware Profile:", this.cachedHardwareProfile);
    return this.cachedHardwareProfile;
  }

  /**
   * Detects capabilities for a model path (e.g. vision support via companion mmproj projector).
   */
  public inspectModelCapabilities(modelPath: string, explicitMmproj?: string): ModelCapabilities {
    let vision = false;
    const lowerName = basename(modelPath).toLowerCase();

    // Check if filename indicates a vision model (e.g. qwen2-vl, llama-3.2-11b-vision, minicpm-v, etc.)
    if (
      lowerName.includes("vision") ||
      lowerName.includes("-vl") ||
      lowerName.includes("minicpm") ||
      lowerName.includes("llava") ||
      lowerName.includes("bakllava")
    ) {
      vision = true;
    }

    // Check if an mmproj file was specified or exists in the same directory
    if (explicitMmproj && existsSync(explicitMmproj)) {
      vision = true;
    } else {
      const dir = dirname(modelPath);
      if (existsSync(dir)) {
        try {
          const files = readdirSync(dir);
          const hasMmproj = files.some(
            (f) => f.toLowerCase().includes("mmproj") && f.endsWith(".gguf")
          );
          if (hasMmproj) {
            vision = true;
          }
        } catch {
          // ignore directory read error
        }
      }
    }

    return {
      vision,
      toolCalling: true, // llama-server supports grammars and function calling
      architecture: extname(modelPath).replace(".", "").toUpperCase(),
    };
  }

  /**
   * Automatically locates an mmproj file corresponding to a model in the same folder if present.
   */
  public findCompanionMmproj(modelPath: string): string | undefined {
    const dir = dirname(modelPath);
    if (!existsSync(dir)) return undefined;

    try {
      const files = readdirSync(dir);
      const mmprojFile = files.find(
        (f) => f.toLowerCase().includes("mmproj") && f.endsWith(".gguf")
      );
      if (mmprojFile) {
        return join(dir, mmprojFile);
      }
    } catch {
      // ignore
    }
    return undefined;
  }

  public async startEngine(options: GGUFLaunchOptions & { mmprojPath?: string }): Promise<GGUFServerStatus> {
    const mmproj = options.mmprojPath || this.findCompanionMmproj(options.modelPath);
    return this.ggufSupervisor.startServer({
      ...options,
      mmprojPath: mmproj,
    });
  }

  public async stopEngine(): Promise<void> {
    await this.ggufSupervisor.stopServer();
  }

  public getStatus(): GGUFServerStatus {
    return this.ggufSupervisor.getStatus();
  }
}
