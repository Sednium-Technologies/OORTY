import { spawn, type ChildProcess } from "node:child_process";
import { dialog, type BrowserWindow } from "electron";
import { basename } from "node:path";
import { existsSync } from "node:fs";
import { logger } from "../logger.js";

export interface GGUFServerStatus {
  running: boolean;
  port: number | null;
  modelPath: string | null;
  modelName: string | null;
  gpuLayers: number;
  contextSize: number;
  endpoint: string | null;
  error?: string;
}

export interface GGUFLaunchOptions {
  modelPath: string;
  port?: number;
  gpuLayers?: number;
  contextSize?: number;
  binaryPath?: string;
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
    return result.filePaths[0];
  }

  private resolveBinaryPath(customPath?: string): string {
    if (customPath && existsSync(customPath)) {
      return customPath;
    }
    if (process.env.LLAMA_SERVER_PATH && existsSync(process.env.LLAMA_SERVER_PATH)) {
      return process.env.LLAMA_SERVER_PATH;
    }
    // Default fallback to PATH binary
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
    } = options;

    if (!existsSync(modelPath)) {
      throw new Error(`Model file not found: ${modelPath}`);
    }

    const binary = this.resolveBinaryPath(userBinary);
    const modelName = basename(modelPath, ".gguf");

    logger.info(`[GGUF] Launching llama-server with model=${modelName} on port=${port}`);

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
              };
              logger.info(`[GGUF] llama-server online at ${this.currentStatus.endpoint}`);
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
              };
              logger.info(`[GGUF] llama-server online at ${this.currentStatus.endpoint}`);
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
              };
              logger.info(`[GGUF] llama-server verified healthy via /health`);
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
