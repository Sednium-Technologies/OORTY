import { ipcMain, BrowserWindow } from "electron";
import { GGUFSupervisor, type GGUFLaunchOptions } from "./ggufSupervisor.js";

export function registerGGUFIpcHandlers(): void {
  const supervisor = GGUFSupervisor.getInstance();

  ipcMain.handle("oorty:gguf:get-status", async () => {
    return supervisor.getStatus();
  });

  ipcMain.handle("oorty:gguf:select-model", async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return supervisor.selectModelFile(win ?? undefined);
  });

  ipcMain.handle("oorty:gguf:start-server", async (_event, options: GGUFLaunchOptions) => {
    return supervisor.startServer(options);
  });

  ipcMain.handle("oorty:gguf:stop-server", async () => {
    await supervisor.stopServer();
    return supervisor.getStatus();
  });
}
