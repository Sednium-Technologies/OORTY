import { spawn, type ChildProcess } from "node:child_process";
import { dialog, type BrowserWindow } from "electron";
import { basename } from "node:path";
import { existsSync } from "node:fs";
import { logger } from "../logger.js";

import { join } from "node:path";
import { app } from "electron";

export interface GGUFServerStatus {
  running: boolean;
  port: number | null;
  modelPath: string | null;
  modelName: string | null;
  gpuLayers: number;
  contextSize: number;
  endpoint: string | null;
  mmprojPath?: string | null;
  isVisionReady?: boolean;
  error?: string;
}

export interface GGUFLaunchOptions {
  modelPath: string;
  port?: number;
  gpuLayers?: number;
  contextSize?: number;
  binaryPath?: string;
  mmprojPath?: string;
}

export class GGUFSupervisor {
  private static instance: GGUFSupervisor | null = null;
  private process: ChildProcess | null = null;
  private currentStatus: GGUFServerStatus = {
    running: false,
    port: null,
    modelPath: null,
    modelName: null,
    gpuLayers: 99,
    contextSize: 8192,
    endpoint: null,
    mmprojPath: null,
    isVisionReady: false,
  };

  private constructor() {}

  public static getInstance(): GGUFSupervisor {
    if (!GGUFSupervisor.instance) {
      GGUFSupervisor.instance = new GGUFSupervisor();
    }
    return GGUFSupervisor.instance;
  }

  public getStatus(): GGUFServerStatus {
    return { ...this.currentStatus };
  }

  public async selectModelFile(win?: BrowserWindow): Promise<string | null> {
    const result = await dialog.showOpenDialog(win!, {
      title: "Select GGUF Model File",
      filters: [
        { name: "GGUF Quantized Models", extensions: ["gguf"] },
        { name: "All Files", extensions: ["*"] },
      ],
      properties: ["openFile"],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0] ?? null;
  }

  public async selectMmprojFile(win?: BrowserWindow): Promise<string | null> {
    const result = await dialog.showOpenDialog(win!, {
      title: "Select Vision Projector File (mmproj)",
      filters: [
        { name: "GGUF Vision Projector", extensions: ["gguf"] },
        { name: "All Files", extensions: ["*"] },
      ],
      properties: ["openFile"],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0] ?? null;
  }

  private resolvePlatformKey(): string {
    const arch = process.arch === "arm64" ? "arm64" : "x64";
    const os = process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
    return `${os}-${arch}`;
  }

  private resolveBinaryPath(customPath?: string): string {
    if (customPath && existsSync(customPath)) {
      return customPath;
    }
    if (process.env.LLAMA_SERVER_PATH && existsSync(process.env.LLAMA_SERVER_PATH)) {
      return process.env.LLAMA_SERVER_PATH;
    }

    const binaryName = process.platform === "win32" ? "llama-server.exe" : "llama-server";
    const platformKey = this.resolvePlatformKey();

    // 1. Packaged Electron app extraResources
    if (app.isPackaged && process.resourcesPath) {
      const packagedPath = join(process.resourcesPath, "tools", "llama", binaryName);
      if (existsSync(packagedPath)) {
        return packagedPath;
      }
    }

    // 2. Dev bundled-tools location
    const devBundledCandidates = [
      join(app.getAppPath(), "bundled-tools", platformKey, "llama", binaryName),
      join(import.meta.dirname, "../../../bundled-tools", platformKey, "llama", binaryName),
      join(process.cwd(), "bundled-tools", platformKey, "llama", binaryName),
    ];
    for (const candidate of devBundledCandidates) {
      if (existsSync(candidate)) {
        return candidate;
      }
    }

    // 3. System PATH fallback
    return "llama-server";
  }

  public async startServer(options: GGUFLaunchOptions): Promise<GGUFServerStatus> {
    if (this.process) {
      await this.stopServer();
    }

    const {
      modelPath,
      port = 18412,
      gpuLayers = 99,
      contextSize = 8192,
      binaryPath: userBinary,
      mmprojPath,
    } = options;

    if (!existsSync(modelPath)) {
      throw new Error(`Model file not found: ${modelPath}`);
    }

    const binary = this.resolveBinaryPath(userBinary);
    const modelName = basename(modelPath, ".gguf");
    const isVision = Boolean(mmprojPath && existsSync(mmprojPath));

    logger.info(`[GGUF] Launching llama-server with model=${modelName} mmproj=${mmprojPath ?? "none"} on port=${port}`);

    const args = [
      "-m",
      modelPath,
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "-c",
      String(contextSize),
      "-ngl",
      String(gpuLayers),
      "--alias",
      modelName,
    ];

    if (isVision && mmprojPath) {
      args.push("--mmproj", mmprojPath);
    }

    return new Promise((resolve, reject) => {
      let resolved = false;

      try {
        const child = spawn(binary, args, {
          stdio: ["ignore", "pipe", "pipe"],
          detached: false,
        });

        this.process = child;

        child.stdout?.on("data", (data: Buffer) => {
          const text = data.toString();
          if (
            text.includes("HTTP server listening") ||
            text.includes("main: server is listening")
          ) {
            if (!resolved) {
              resolved = true;
              this.currentStatus = {
                running: true,
                port,
                modelPath,
                modelName,
                gpuLayers,
                contextSize,
                endpoint: `http://127.0.0.1:${port}/v1`,
                mmprojPath: isVision ? mmprojPath : null,
                isVisionReady: isVision,
              };
              logger.info(`[GGUF] llama-server online at ${this.currentStatus.endpoint} (vision: ${isVision})`);
              resolve(this.getStatus());
            }
          }
        });

        child.stderr?.on("data", (data: Buffer) => {
          const text = data.toString();
          if (
            text.includes("HTTP server listening") ||
            text.includes("main: server is listening")
          ) {
            if (!resolved) {
              resolved = true;
              this.currentStatus = {
                running: true,
                port,
                modelPath,
                modelName,
                gpuLayers,
                contextSize,
                endpoint: `http://127.0.0.1:${port}/v1`,
                mmprojPath: isVision ? mmprojPath : null,
                isVisionReady: isVision,
              };
              logger.info(`[GGUF] llama-server online at ${this.currentStatus.endpoint} (vision: ${isVision})`);
              resolve(this.getStatus());
            }
          }
        });

        child.on("error", (err) => {
          logger.error("[GGUF] Failed to start llama-server process:", err);
          this.currentStatus.running = false;
          this.currentStatus.error = err.message;
          if (!resolved) {
            resolved = true;
            reject(err);
          }
        });

        child.on("exit", (code, signal) => {
          logger.warn(`[GGUF] llama-server exited with code=${code} signal=${signal}`);
          this.process = null;
          this.currentStatus = {
            running: false,
            port: null,
            modelPath: null,
            modelName: null,
            gpuLayers: 99,
            contextSize: 8192,
            endpoint: null,
            mmprojPath: null,
            isVisionReady: false,
            error: code !== 0 ? `Process exited with code ${code}` : undefined,
          };
          if (!resolved) {
            resolved = true;
            reject(new Error(`llama-server exited prematurely with code ${code}`));
          }
        });

        // Health check fallback poll
        const startTimestamp = Date.now();
        const pollInterval = setInterval(async () => {
          if (resolved) {
            clearInterval(pollInterval);
            return;
          }
          if (Date.now() - startTimestamp > 30000) {
            clearInterval(pollInterval);
            if (!resolved) {
              resolved = true;
              reject(new Error("Timeout waiting for llama-server to initialize"));
            }
            return;
          }

          try {
            const res = await fetch(`http://127.0.0.1:${port}/health`);
            if (res.ok && !resolved) {
              resolved = true;
              clearInterval(pollInterval);
              this.currentStatus = {
                running: true,
                port,
                modelPath,
                modelName,
                gpuLayers,
                contextSize,
                endpoint: `http://127.0.0.1:${port}/v1`,
                mmprojPath: isVision ? mmprojPath : null,
                isVisionReady: isVision,
              };
              logger.info(`[GGUF] llama-server verified healthy via /health (vision: ${isVision})`);
              resolve(this.getStatus());
            }
          } catch {
            // Still waiting for server startup
          }
        }, 500);
      } catch (err) {
        logger.error("[GGUF] Exception spawning llama-server:", err);
        this.currentStatus.running = false;
        reject(err);
      }
    });
  }

  public async stopServer(): Promise<void> {
    if (this.process) {
      logger.info("[GGUF] Stopping llama-server process");
      this.process.kill("SIGTERM");
      this.process = null;
    }
    this.currentStatus = {
      running: false,
      port: null,
      modelPath: null,
      modelName: null,
      gpuLayers: 99,
      contextSize: 8192,
      endpoint: null,
    };
  }
}
