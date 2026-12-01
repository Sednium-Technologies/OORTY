import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_ORCHESTRATOR_CONFIG, type OrchestratorConfig } from "@oorty/shared";
import { toast } from "@/components/ui/toast.js";
import { useOortySessionService } from "@/hooks/useOortySessionService.js";

type OrchestratorConfigStatus = "loading" | "ready" | "error";

export function useWorkspaceOrchestratorConfig(params: {
  workspacePath: string;
  workspaceIdentity?: string;
}): {
  config: OrchestratorConfig;
  status: OrchestratorConfigStatus;
  save: (next: OrchestratorConfig) => void;
} {
  const { workspacePath, workspaceIdentity } = params;
  const oortySessionService = useOortySessionService(workspacePath, null, workspaceIdentity);
  const [config, setConfig] = useState<OrchestratorConfig>(DEFAULT_ORCHESTRATOR_CONFIG);
  const [status, setStatus] = useState<OrchestratorConfigStatus>("loading");
  const loadIdRef = useRef(0);
  const saveIdRef = useRef(0);

  const reload = useCallback(async () => {
    const loadId = ++loadIdRef.current;
    setStatus("loading");
    setConfig(DEFAULT_ORCHESTRATOR_CONFIG);
    try {
      const presentation = await oortySessionService.readWorkspacePresentation({
        workspacePath,
        ...(workspaceIdentity ? { workspaceIdentity } : {}),
      });
      if (loadId !== loadIdRef.current) return;
      setConfig(presentation.orchestrator ?? DEFAULT_ORCHESTRATOR_CONFIG);
      setStatus("ready");
    } catch {
      if (loadId !== loadIdRef.current) return;
      setStatus("error");
    }
  }, [oortySessionService, workspaceIdentity, workspacePath]);

  useEffect(() => {
    void reload();
    return () => {
      loadIdRef.current += 1;
    };
  }, [reload]);

  const save = useCallback(
    (next: OrchestratorConfig) => {
      const saveId = ++saveIdRef.current;
      setConfig(next);
      void oortySessionService
        .setWorkspaceOrchestratorConfig({
          workspacePath,
          ...(workspaceIdentity ? { workspaceIdentity } : {}),
          config: next,
        })
        .then(() => {
          if (saveId === saveIdRef.current) setStatus("ready");
        })
        .catch((error: unknown) => {
          if (saveId !== saveIdRef.current) return;
          toast(error instanceof Error ? error.message : String(error));
          void reload();
        });
    },
    [oortySessionService, reload, workspaceIdentity, workspacePath],
  );
  return { config, status, save };
}
