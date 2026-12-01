import type {
  Harness2ExecutionResult,
  HarnessExperienceRecord,
  HarnessTaskSpec,
  ProbeReceipt,
  ProbeSpec,
  ProbeVerdict,
  ProposalCandidate,
} from "@oorty/shared";

export const MAX_HARNESS2_PROPOSALS = 3;
export const DEFAULT_HARNESS2_TIMEOUT_MS = 15_000;
export const DEFAULT_HARNESS2_RECALL_TOP_K = 5;

export interface ProbeRunner {
  runProbes(params: {
    workspacePath: string;
    candidate: ProposalCandidate;
    timeoutMs: number;
  }): Promise<ProbeReceipt[]>;
}

export interface Harness2ProposeInput {
  spec: HarnessTaskSpec;
  recalledExperiences: HarnessExperienceRecord[];
  maxProposals: number;
}

export interface Harness2ComposeInput {
  spec: HarnessTaskSpec;
  recalledExperiences: HarnessExperienceRecord[];
  winner: ProposalCandidate | null;
  winningVerdict: ProbeVerdict | null;
  verdicts: ProbeVerdict[];
}

export interface Harness2OrchestratorDeps {
  recallExperiences?: (
    workspacePath: string,
    query: string,
    topK: number,
  ) => Promise<HarnessExperienceRecord[]>;
  proposeCandidates?: (input: Harness2ProposeInput) => Promise<ProposalCandidate[]>;
  probeRunner: ProbeRunner;
  commitExperience?: (
    workspacePath: string,
    record: HarnessExperienceRecord,
  ) => Promise<unknown>;
  composeAnswer?: (input: Harness2ComposeInput) => Promise<string> | string;
  recallTopK?: number;
  defaultTimeoutMs?: number;
  now?: () => Date;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function boundMaxProposals(requested?: number): number {
  if (typeof requested !== "number" || !Number.isFinite(requested)) {
    return MAX_HARNESS2_PROPOSALS;
  }
  return Math.min(MAX_HARNESS2_PROPOSALS, Math.max(1, Math.floor(requested)));
}

export function scoreProbeVerdict(
  candidate: ProposalCandidate,
  receipts: readonly ProbeReceipt[],
): ProbeVerdict {
  const totalProbes = receipts.length;
  const passedProbes = receipts.filter((receipt) => receipt.passed).length;
  const passed = totalProbes > 0 && passedProbes === totalProbes;
  const passRatio = totalProbes > 0 ? passedProbes / totalProbes : 0;
  const avgDiffMinimality =
    totalProbes > 0
      ? receipts.reduce((sum, receipt) => sum + clamp01(receipt.diffMinimality), 0) / totalProbes
      : 0;
  const totalDurationMs = receipts.reduce(
    (sum, receipt) => sum + Math.max(0, Number.isFinite(receipt.durationMs) ? receipt.durationMs : 0),
    0,
  );

  // Deterministic composite score:
  // - Full pass bonus (+20) + pass ratio (0..70)
  // - Diff minimality preference (0..10)
  // - Minor deterministic latency tie-breaker (-0..0.5)
  const rawScore =
    passRatio * 70 +
    (passed ? 20 : 0) +
    avgDiffMinimality * 10 -
    Math.min(1, totalDurationMs / 60_000) * 0.5;

  return {
    candidateId: candidate.id,
    passed,
    score: totalProbes === 0 ? 0 : Number(Math.max(0, rawScore).toFixed(4)),
    passedProbes,
    totalProbes,
    avgDiffMinimality: Number(avgDiffMinimality.toFixed(4)),
    totalDurationMs,
    receipts: [...receipts],
  };
}

export function selectWinningVerdict(verdicts: readonly ProbeVerdict[]): ProbeVerdict | null {
  if (verdicts.length === 0) return null;
  const sorted = [...verdicts].sort((a, b) => {
    if (a.passed !== b.passed) return b.passed ? 1 : -1;
    if (a.score !== b.score) return b.score - a.score;
    if (a.avgDiffMinimality !== b.avgDiffMinimality) {
      return b.avgDiffMinimality - a.avgDiffMinimality;
    }
    if (a.totalDurationMs !== b.totalDurationMs) {
      return a.totalDurationMs - b.totalDurationMs;
    }
    return a.candidateId.localeCompare(b.candidateId);
  });
  const top = sorted[0];
  return top && top.passedProbes > 0 ? top : null;
}

export function computeExperienceImportance(winningVerdict: ProbeVerdict | null): number {
  if (!winningVerdict) return 0.35;
  if (winningVerdict.passed) return 0.85;
  if (winningVerdict.passedProbes > 0) return 0.55;
  return 0.35;
}

function buildDefaultCandidate(spec: HarnessTaskSpec): ProposalCandidate {
  const probe: ProbeSpec = {
    id: `${spec.taskId}-read-check`,
    kind: "read_check",
    commandOrTarget: ".",
    expectedOutcome: "exists",
    mutating: false,
  };
  return {
    id: `${spec.taskId}-candidate-1`,
    title: `Verify workspace readiness for: ${spec.goal}`,
    rationale: "Default deterministic read-only workspace verification probe",
    steps: ["Verify workspace root exists and is readable"],
    probes: [probe],
    estimatedDiffSize: 0,
  };
}

function buildDefaultAnswer(input: Harness2ComposeInput): string {
  const { spec, recalledExperiences, winner, winningVerdict, verdicts } = input;
  if (winner && winningVerdict) {
    return [
      `Harness² verified candidate "${winner.title}" (${winner.id}) for "${spec.goal}".`,
      `Probes: ${winningVerdict.passedProbes}/${winningVerdict.totalProbes} passed, score=${winningVerdict.score}, avgDiffMinimality=${winningVerdict.avgDiffMinimality}.`,
      recalledExperiences.length > 0
        ? `Recalled ${recalledExperiences.length} prior .ai experience(s).`
        : "No prior .ai experiences matched.",
    ].join(" ");
  }

  return [
    `Harness² completed ${verdicts.length} candidate probe(s) for "${spec.goal}" with no verified passing candidate.`,
    recalledExperiences.length > 0
      ? `Recalled ${recalledExperiences.length} prior .ai experience(s).`
      : "No prior .ai experiences matched.",
  ].join(" ");
}

function extractInvariants(
  winner: ProposalCandidate | null,
  winningVerdict: ProbeVerdict | null,
  recalledExperiences: readonly HarnessExperienceRecord[],
): string[] {
  const invariants = new Set<string>();
  if (winner) {
    for (const step of winner.steps) {
      const trimmed = step.trim();
      if (trimmed) invariants.add(trimmed);
    }
  }
  if (winningVerdict && !winningVerdict.passed) {
    invariants.add("Partial verification only: review failed probe receipts before applying.");
  }
  if (invariants.size === 0 && recalledExperiences.length > 0) {
    for (const exp of recalledExperiences.slice(0, 2)) {
      for (const inv of exp.invariants) {
        if (inv.trim()) invariants.add(inv.trim());
      }
    }
  }
  return [...invariants];
}

export class Harness2Orchestrator {
  async executeTask(
    spec: HarnessTaskSpec,
    deps: Harness2OrchestratorDeps,
  ): Promise<Harness2ExecutionResult> {
    const now = deps.now ? deps.now() : new Date();
    const workspacePath = spec.workspacePath?.trim() || ".";

    if (spec.mode === "off") {
      const record: HarnessExperienceRecord = {
        id: `exp_${spec.taskId}_${now.getTime()}`,
        taskId: spec.taskId,
        goal: spec.goal,
        importance: 0,
        summary: "Harness² mode is off; skipped Propose-Probe-Compose execution.",
        invariants: [],
        receipts: [],
        createdAt: now.toISOString(),
      };
      return {
        taskId: spec.taskId,
        mode: spec.mode,
        recalledExperiences: [],
        candidates: [],
        verdicts: [],
        winner: null,
        winningVerdict: null,
        composedAnswer: "",
        experienceRecord: record,
      };
    }

    // 1. Recall .ai experiences
    const recalledExperiences = deps.recallExperiences
      ? await deps.recallExperiences(
          workspacePath,
          spec.goal,
          deps.recallTopK ?? DEFAULT_HARNESS2_RECALL_TOP_K,
        )
      : [];

    // 2. Propose 1..maxProposals candidates (strictly bounded <= 3)
    const maxProposals = boundMaxProposals(spec.maxCandidates);
    const rawCandidates = deps.proposeCandidates
      ? await deps.proposeCandidates({ spec, recalledExperiences, maxProposals })
      : [buildDefaultCandidate(spec)];
    const candidates = (
      rawCandidates.length > 0 ? rawCandidates : [buildDefaultCandidate(spec)]
    ).slice(0, maxProposals);

    // 3. Probe each candidate in isolated sandbox via ProbeRunner
    const timeoutMs = deps.defaultTimeoutMs ?? DEFAULT_HARNESS2_TIMEOUT_MS;
    const verdicts: ProbeVerdict[] = [];
    const allReceipts: ProbeReceipt[] = [];

    for (const candidate of candidates) {
      const blockedReceipts: ProbeReceipt[] = [];
      const runnableProbes: ProbeSpec[] = [];

      for (const probe of candidate.probes) {
        if (probe.mutating === true && spec.allowMutatingProbes !== true) {
          blockedReceipts.push({
            candidateId: candidate.id,
            probeId: probe.id,
            passed: false,
            exitCode: null,
            diffMinimality: 0,
            durationMs: 0,
            stderrSummary: "Mutating probe blocked: allowMutatingProbes is false",
          });
        } else {
          runnableProbes.push(probe);
        }
      }

      const ranReceipts =
        runnableProbes.length > 0
          ? await deps.probeRunner.runProbes({
              workspacePath,
              candidate: { ...candidate, probes: runnableProbes },
              timeoutMs,
            })
          : [];

      const receiptsByProbeId = new Map(ranReceipts.map((r) => [r.probeId, r]));
      const blockedByProbeId = new Map(blockedReceipts.map((r) => [r.probeId, r]));
      const orderedReceipts = candidate.probes
        .map((p) => receiptsByProbeId.get(p.id) ?? blockedByProbeId.get(p.id))
        .filter((r): r is ProbeReceipt => Boolean(r));

      // Include any extra receipts returned by custom probeRunner implementations
      for (const receipt of ranReceipts) {
        if (!orderedReceipts.includes(receipt)) {
          orderedReceipts.push(receipt);
        }
      }

      allReceipts.push(...orderedReceipts);
      verdicts.push(scoreProbeVerdict(candidate, orderedReceipts));
    }

    // 4. Select winner, compose final answer, and commit distilled experience to .ai
    const winningVerdict = selectWinningVerdict(verdicts);
    const winner = winningVerdict
      ? (candidates.find((c) => c.id === winningVerdict.candidateId) ?? null)
      : null;

    const composedAnswer = deps.composeAnswer
      ? await deps.composeAnswer({
          spec,
          recalledExperiences,
          winner,
          winningVerdict,
          verdicts,
        })
      : buildDefaultAnswer({
          spec,
          recalledExperiences,
          winner,
          winningVerdict,
          verdicts,
        });

    const importance = computeExperienceImportance(winningVerdict);
    const experienceRecord: HarnessExperienceRecord = {
      id: `exp_${spec.taskId}_${now.getTime()}`,
      taskId: spec.taskId,
      goal: spec.goal,
      ...(winner ? { winningCandidateId: winner.id } : {}),
      importance,
      summary: composedAnswer,
      invariants: extractInvariants(winner, winningVerdict, recalledExperiences),
      receipts: winningVerdict ? winningVerdict.receipts : allReceipts,
      createdAt: now.toISOString(),
    };

    if (deps.commitExperience) {
      await deps.commitExperience(workspacePath, experienceRecord);
    }

    return {
      taskId: spec.taskId,
      mode: spec.mode,
      recalledExperiences,
      candidates,
      verdicts,
      winner,
      winningVerdict,
      composedAnswer,
      experienceRecord,
    };
  }
}
