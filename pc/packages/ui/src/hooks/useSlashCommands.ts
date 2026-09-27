/**
 * Oorty Agent Slash Commands 便捷 hook
 *
 * 返回当前 workspace 下 Agent 广播的可用 slash commands 列表。
 */
import { useOortySessionStore, selectWorkspaceOortyState } from "../store/oortySessionStore.js";

export function useSlashCommands(workspacePath: string, workspaceIdentity?: string) {
  return useOortySessionStore(
    (state) => selectWorkspaceOortyState(state, workspacePath, workspaceIdentity).slashCommands,
  );
}
