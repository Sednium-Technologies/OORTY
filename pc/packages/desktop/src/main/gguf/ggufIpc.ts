import { ipcMain, BrowserWindow } from "electron";
import { GGUFSupervisor, type GGUFLaunchOptions } from "./ggufSupervisor.js";
import { EngineManager } from "../engines/engineManager.js";

export function registerGGUFIpcHandlers(): void {
  const supervisor = GGUFSupervisor.getInstance();
  const engineManager = EngineManager.getInstance();

  ipcMain.handle("oorty:gguf:get-status", async () => {
    return supervisor.getStatus();
  });

  ipcMain.handle("oorty:gguf:select-model", async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return supervisor.selectModelFile(win ?? undefined);
  });

  ipcMain.handle("oorty:gguf:select-mmproj", async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return supervisor.selectMmprojFile(win ?? undefined);
  });

  ipcMain.handle("oorty:gguf:get-hardware-profile", async () => {
    return engineManager.getHardwareProfile();
  });

  ipcMain.handle("oorty:gguf:inspect-model", async (_event, modelPath: string, mmprojPath?: string) => {
    return engineManager.inspectModelCapabilities(modelPath, mmprojPath);
  });

  ipcMain.handle("oorty:gguf:start-server", async (_event, options: GGUFLaunchOptions) => {
    return engineManager.startEngine(options);
  });

  ipcMain.handle("oorty:gguf:stop-server", async () => {
    await engineManager.stopEngine();
    return engineManager.getStatus();
  });
}

