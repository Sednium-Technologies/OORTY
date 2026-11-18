import { ipcMain } from "electron";
import { GoogleAntigravityBridge } from "./antigravityBridge.js";

export function registerAntigravityIpcHandlers(): void {
  const bridge = GoogleAntigravityBridge.getInstance();

  ipcMain.handle("oorty:antigravity:get-status", async () => {
    return bridge.getStatus();
  });

  ipcMain.handle("oorty:antigravity:set-api-key", async (_event, apiKey: string) => {
    bridge.setApiKey(apiKey);
    return bridge.getStatus();
  });
}
