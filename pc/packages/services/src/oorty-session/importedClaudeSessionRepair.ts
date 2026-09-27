import type { OortySessionStateSnapshot } from "@oorty/shared";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { repairImportedClaudeSessionSnapshot } from "#src/session/claude-native/importedClaudeHistoryRepair.js";
import type { IOortyAgentService } from "#src/oorty-agent/oortyAgent.js";
import type {
  OortySessionReadParams,
  OortySessionResumeParams,
} from "#src/oorty-session/oortySession.js";

const logger = createServiceLogger("oorty-session-service");

export async function repairEmptyImportedClaudeSessionSnapshot(params: {
  agentService: IOortyAgentService;
  snapshot: OortySessionStateSnapshot;
  target: OortySessionResumeParams | OortySessionReadParams;
}): Promise<OortySessionStateSnapshot> {
  const repaired = await repairImportedClaudeSessionSnapshot({
    snapshot: params.snapshot,
    target: {
      workspacePath: params.target.workspacePath,
      workspaceIdentity: params.target.workspaceIdentity,
      taskId: params.target.sessionId,
      ...("mcpServers" in params.target && params.target.mcpServers
        ? { mcpServers: params.target.mcpServers }
        : {}),
    },
    createSession: (input) => params.agentService.createSession(input),
    onRepair: (history) => {
      logger.warn(
        undefined,
        `[oorty-session-service] Claude 导入 session 历史异常，按 ${history.source} 回填 taskId=${params.target.sessionId}`,
      );
    },
  });
  return repaired ?? params.snapshot;
}
