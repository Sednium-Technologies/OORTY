import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { app } from "electron";
import { logger } from "../logger.js";
import { OpenCodeBridge } from "./openCodeBridge.js";

export interface CliServerStatus {
  running: boolean;
  port: number | null;
  binaryPath: string | null;
  error?: string;
}

export class CliSupervisor {
  private static instance: CliSupervisor | null = null;
  private process: ChildProcess | null = null;
  private currentStatus: CliServerStatus = {
    running: false,
    port: null,
    binaryPath: null,
  };

  private constructor() {
    app.on("before-quit", () => {
      void this.stopServer();
    });
  }

  public static getInstance(): CliSupervisor {
    if (!CliSupervisor.instance) {
      CliSupervisor.instance = new CliSupervisor();
    }
    return CliSupervisor.instance;
  }

  public getStatus(): CliServerStatus {
    return { ...this.currentStatus };
  }

  public detectBinaryPath(): string | null {
    if (process.env.OPENCODE_PATH && existsSync(process.env.OPENCODE_PATH)) {
      return process.env.OPENCODE_PATH;
    }

    try {
      const probeCmd = process.platform === "win32" ? "where" : "which";
      const res = spawnSync(probeCmd, ["opencode"], {
        encoding: "utf-8",
        timeout: 2000,
      });
      if (res.status === 0 && res.stdout) {
        const found = res.stdout.trim().split("\n")[0]?.trim();
        if (found && existsSync(found)) {
          return found;
        }
      }
    } catch {
      // Ignore probe error
    }

    const home = homedir();
    const candidatePaths = [
      join(home, ".opencode", "bin", process.platform === "win32" ? "opencode.exe" : "opencode"),
      join(home, ".local", "bin", "opencode"),
      "/usr/local/bin/opencode",
      "/usr/bin/opencode",
      "/opt/homebrew/bin/opencode",
    ];

    if (process.platform === "win32") {
      if (process.env.LOCALAPPDATA) {
        candidatePaths.push(join(process.env.LOCALAPPDATA, "opencode", "opencode.exe"));
      }
      if (process.env.APPDATA) {
        candidatePaths.push(join(process.env.APPDATA, "npm", "opencode.cmd"));
      }
    }

    for (const path of candidatePaths) {
      if (existsSync(path)) {
        return path;
      }
    }

    return null;
  }

  public async startServer(port: number = 4096): Promise<CliServerStatus> {
    if (this.process && this.currentStatus.running) {
      if (this.currentStatus.port === port) {
        return this.getStatus();
      }
      await this.stopServer();
    }

    const binaryPath = this.detectBinaryPath();
    if (!binaryPath) {
      const errorMsg = "OpenCode CLI binary not found. Please install opencode or set OPENCODE_PATH.";
      logger.error(`[CliSupervisor] ${errorMsg}`);
      this.currentStatus = {
        running: false,
        port: null,
        binaryPath: null,
        error: errorMsg,
      };
      return this.getStatus();
    }

    logger.info(`[CliSupervisor] Starting OpenCode server using ${binaryPath} on port ${port}...`);

    return new Promise<CliServerStatus>((resolve, reject) => {
      let resolved = false;

      try {
        const child = spawn(
          binaryPath,
          ["serve", "--port", String(port), "--hostname", "127.0.0.1"],
          {
            stdio: ["ignore", "pipe", "pipe"],
            detached: false,
            env: { ...process.env },
          },
        );

        this.process = child;
        this.currentStatus.binaryPath = binaryPath;

        child.stdout?.on("data", (data: Buffer) => {
          logger.info(`[CliSupervisor:stdout] ${data.toString().trim()}`);
        });

        child.stderr?.on("data", (data: Buffer) => {
          logger.warn(`[CliSupervisor:stderr] ${data.toString().trim()}`);
        });

        child.on("error", (err) => {
          logger.error("[CliSupervisor] Process error:", err);
          this.currentStatus = {
            running: false,
            port: null,
            binaryPath,
            error: err.message,
          };
          if (!resolved) {
            resolved = true;
            reject(err);
          }
        });

        child.on("exit", (code, signal) => {
          logger.warn(`[CliSupervisor] Process exited with code=${code} signal=${signal}`);
          this.process = null;
          this.currentStatus = {
            running: false,
            port: null,
            binaryPath,
            error: code !== 0 ? `Process exited with code ${code}` : undefined,
          };
          if (!resolved) {
            resolved = true;
            reject(new Error(`OpenCode process exited unexpectedly with code ${code}`));
          }
        });

        const startTime = Date.now();
        const pollInterval = setInterval(async () => {
          if (resolved) {
            clearInterval(pollInterval);
            return;
          }

          if (Date.now() - startTime > 15000) {
            clearInterval(pollInterval);
            if (!resolved) {
              resolved = true;
              const err = new Error(`Timeout waiting for OpenCode server to be ready on port ${port}`);
              this.currentStatus.error = err.message;
              reject(err);
            }
            return;
          }

          try {
            const res = await fetch(`http://127.0.0.1:${port}/api/model`);
            if (res.ok && !resolved) {
              resolved = true;
              clearInterval(pollInterval);
              this.currentStatus = {
                running: true,
                port,
                binaryPath,
              };
              // Start OpenAI bridge so Oorty AI SDK adapter can communicate with OpenCode
              try {
                await OpenCodeBridge.getInstance().start({
                  opencodePort: port,
                  bridgePort: 4097,
                });
              } catch (bridgeErr) {
                logger.error("[CliSupervisor] Failed to start OpenCodeBridge:", bridgeErr);
              }

              logger.info(`[CliSupervisor] OpenCode server is ready at http://127.0.0.1:${port} (Bridge at 4097)`);
              resolve(this.getStatus());
            }
          } catch {
            // Still waiting for server startup
          }
        }, 300);
      } catch (err) {
        logger.error("[CliSupervisor] Spawn exception:", err);
        this.currentStatus = {
          running: false,
          port: null,
          binaryPath,
          error: (err as Error).message,
        };
        reject(err);
      }
    });
  }

  public async stopServer(): Promise<void> {
    try {
      await OpenCodeBridge.getInstance().stop();
    } catch {
      // Ignore bridge stop errors
    }

    if (!this.process) {
      this.currentStatus = {
        running: false,
        port: null,
        binaryPath: this.currentStatus.binaryPath,
      };
      return;
    }

    logger.info("[CliSupervisor] Stopping OpenCode server process...");
    const child = this.process;
    this.process = null;

    await new Promise<void>((resolve) => {
      let settled = false;
      const killTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            child.kill("SIGKILL");
          } catch {
            // Ignore
          }
          resolve();
        }
      }, 2000);

      child.once("exit", () => {
        if (!settled) {
          settled = true;
          clearTimeout(killTimer);
          resolve();
        }
      });

      child.kill("SIGTERM");
    });

    this.currentStatus = {
      running: false,
      port: null,
      binaryPath: this.currentStatus.binaryPath,
    };
  }
}
