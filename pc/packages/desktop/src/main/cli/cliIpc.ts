import { ipcMain } from "electron";
import { CliSupervisor } from "./cliSupervisor.js";

export function registerCliIpcHandlers(): void {
  const supervisor = CliSupervisor.getInstance();

  ipcMain.handle("cli:status", async () => {
    return supervisor.getStatus();
  });

  ipcMain.handle("cli:start", async (_event, port?: number) => {
    return supervisor.startServer(port);
  });

  ipcMain.handle("cli:stop", async () => {
    await supervisor.stopServer();
    return supervisor.getStatus();
  });

  ipcMain.handle("oorty:cli:status", async () => {
    return supervisor.getStatus();
  });

  ipcMain.handle("oorty:cli:start", async (_event, port?: number) => {
    return supervisor.startServer(port);
  });

  ipcMain.handle("oorty:cli:stop", async () => {
    await supervisor.stopServer();
    return supervisor.getStatus();
  });
}
