import { invoke } from "@tauri-apps/api/core";
import { Harness2Orchestrator } from "@oorty/services";
import type {
  AifInspectResult,
  Harness2ExecutionResult,
  Harness2RunOptions,
  HarnessExperienceRecord,
  HarnessTaskSpec,
  OortyNativePlatform,
  ProbeReceipt,
  ProposalCandidate,
} from "@oorty/shared";

export function createHarness2Methods(): Pick<
  OortyNativePlatform,
  | "harness2Recall"
  | "harness2Probe"
  | "harness2Commit"
  | "runHarness2"
  | "executeHarness2Task"
> {
  const harness2Recall = async (
    workspace: string,
    query: string,
    topK?: number,
  ): Promise<HarnessExperienceRecord[]> =>
    invoke("harness2_recall", { workspace, query, topK });

  const harness2Probe = async (
    workspace: string,
    candidate: ProposalCandidate,
    timeoutMs?: number,
  ): Promise<ProbeReceipt[]> =>
    invoke("harness2_probe", { workspace, candidate, timeoutMs });

  const harness2Commit = async (
    workspace: string,
    record: HarnessExperienceRecord,
  ): Promise<AifInspectResult> =>
    invoke("harness2_commit", { workspace, record });

  const runHarness2 = async (
    spec: HarnessTaskSpec,
    options?: Harness2RunOptions,
  ): Promise<Harness2ExecutionResult> => {
    const orchestrator = new Harness2Orchestrator();
    return orchestrator.executeTask(spec, {
      recallTopK: options?.topK,
      defaultTimeoutMs: options?.timeoutMs,
      recallExperiences: harness2Recall,
      proposeCandidates: options?.candidates
        ? async ({ maxProposals }) => options.candidates!.slice(0, maxProposals)
        : undefined,
      probeRunner: {
        runProbes: ({ workspacePath, candidate, timeoutMs }) =>
          harness2Probe(workspacePath, candidate, timeoutMs),
      },
      commitExperience: harness2Commit,
    });
  };

  const executeHarness2Task = async (
    spec: HarnessTaskSpec,
  ): Promise<HarnessExperienceRecord> => {
    const result = await runHarness2(spec);
    return result.experienceRecord;
  };

  return {
    harness2Recall,
    harness2Probe,
    harness2Commit,
    runHarness2,
    executeHarness2Task,
  };
}
