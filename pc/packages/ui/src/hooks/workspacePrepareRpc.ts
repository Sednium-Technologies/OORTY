/**
 * workspace prepare 的协议 RPC 收口。
 *
 * 拆出原因：useWorkspacePrepare.ts 只保留可单测的轻量判定入口；
 * 这里只读取 workspace presentation（mode/slash commands）；模型选择事实由目标 Host View 提供。
 */
import type { IOortySessionService } from "@oorty/services";
import { type OortyProvider, type OortyWorkspacePrepareResult } from "@oorty/shared";
import { getChatErrorMessage } from "@/lib/chatPrepareError.js";
import { logger } from "@/logger.js";
import { oortyWorkspacePresentationToConfigOptions } from "@/lib/oortySessionProjection.js";

export async function prepareWorkspaceWithOortySessionService(params: {
  workspacePath: string;
  workspaceIdentity?: string;
  provider: OortyProvider;
  oortySessionService: Pick<IOortySessionService, "readWorkspacePresentation">;
}): Promise<OortyWorkspacePrepareResult> {
  const startedAt = Date.now();
  logger.info("[oorty-workspace-presentation] workspace prepare start", {
    workspacePath: params.workspacePath,
    workspaceIdentity: params.workspaceIdentity ?? null,
    provider: params.provider,
  });

  let presentation: Awaited<ReturnType<IOortySessionService["readWorkspacePresentation"]>>;
  try {
    presentation = await params.oortySessionService.readWorkspacePresentation({
      workspacePath: params.workspacePath,
      workspaceIdentity: params.workspaceIdentity,
    });
  } catch (error) {
    logger.warn("[oorty-workspace-presentation] readWorkspacePresentation failed", {
      workspacePath: params.workspacePath,
      workspaceIdentity: params.workspaceIdentity ?? null,
      provider: params.provider,
      durationMs: Date.now() - startedAt,
      error: getChatErrorMessage(error),
    });
    throw error;
  }

  const readPresentationDurationMs = Date.now() - startedAt;
  const configOptions = oortyWorkspacePresentationToConfigOptions(presentation.mode);
  const totalDurationMs = Date.now() - startedAt;
  logger.info("[oorty-workspace-presentation] readWorkspacePresentation done", {
    workspacePath: params.workspacePath,
    workspaceIdentity: params.workspaceIdentity ?? null,
    provider: params.provider,
    readPresentationDurationMs,
    totalDurationMs,
    configOptionsCount: configOptions.length,
    modeCurrent: presentation.mode,
  });

  return {
    workspacePath: params.workspacePath,
    preparedSessionId: "",
    version: "Oorty Protocol/1",
    provider: params.provider,
    configOptions,
    slashCommands: presentation.slashCommands,
    ...(presentation.orchestrator ? { orchestrator: presentation.orchestrator } : {}),
  };
}
