import { ipcMain } from "electron";
import { OortyLANSyncServer } from "./lanServer.js";

function assertDesktopSender(event: Electron.IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url ?? event.sender.getURL();
  if (!url.startsWith("file://") && !url.startsWith("http://localhost")) {
    throw new Error("Oorty sync IPC is only available to the desktop renderer");
  }
}

export function registerLANSyncIpcHandlers(): void {
  const syncServer = OortyLANSyncServer.getInstance();

  ipcMain.handle("oorty:sync:get-status", async (event) => {
    assertDesktopSender(event);
    return syncServer.getSessionInfo();
  });

  ipcMain.handle("oorty:sync:start", async (event, port?: number) => {
    assertDesktopSender(event);
    if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65_535)) {
      throw new Error("Invalid Oorty sync port");
    }
    return syncServer.start(port);
  });

  ipcMain.handle("oorty:sync:stop", async (event) => {
    assertDesktopSender(event);
    await syncServer.stop();
    return syncServer.getSessionInfo();
  });

  ipcMain.handle("oorty:sync:refresh-token", async (event) => {
    assertDesktopSender(event);
    await syncServer.stop();
    return syncServer.start();
  });
}
