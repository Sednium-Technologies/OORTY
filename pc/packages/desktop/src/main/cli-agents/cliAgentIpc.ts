import { ipcMain } from "electron";
import { CliAgentManager } from "./cliAgentManager.js";

export function registerCliAgentIpcHandlers(): void {
  const manager = CliAgentManager.getInstance();

  ipcMain.handle("oorty:cli-agent:list", async () => {
    return manager.detectInstalledAgents();
  });

  ipcMain.handle("oorty:cli-agent:start", async (_event, agentId: string, args?: string[]) => {
    return manager.startBackgroundAgent(agentId, args);
  });

  ipcMain.handle("oorty:cli-agent:stop", async (_event, agentId: string) => {
    return manager.stopBackgroundAgent(agentId);
  });

  ipcMain.handle("oorty:cli-agent:get-models", async (_event, agentId?: string) => {
    if (agentId) {
      return manager.getLiveModelsForAgent(agentId);
    }
    return manager.getAllLiveModels();
  });
}
