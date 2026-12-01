export type HarnessMode = "off" | "propose_probe_compose";

export type ProbeKind = "read_check" | "shell_probe" | "device_telemetry";

export interface ProbeSpec {
  id: string;
  kind: ProbeKind;
  commandOrTarget: string;
  expectedOutcome?: string;
  timeoutMs?: number;
  mutating?: boolean;
}

export interface ProposalCandidate {
  id: string;
  title: string;
  rationale: string;
  steps: string[];
  probes: ProbeSpec[];
  estimatedDiffSize?: number;
}

export interface HarnessTaskSpec {
  taskId: string;
  mode: HarnessMode;
  goal: string;
  workspacePath?: string;
  maxCandidates?: number;
  allowMutatingProbes?: boolean;
}

export interface ProbeReceipt {
  candidateId: string;
  probeId: string;
  passed: boolean;
  exitCode: number | null;
  diffMinimality: number;
  durationMs: number;
  diffStat?: string;
  outputExcerpt?: string;
  stdoutSummary?: string;
  stderrSummary?: string;
}

export interface ProbeVerdict {
  candidateId: string;
  passed: boolean;
  score: number;
  passedProbes: number;
  totalProbes: number;
  avgDiffMinimality: number;
  totalDurationMs: number;
  receipts: ProbeReceipt[];
}

export interface HarnessExperienceRecord {
  id: string;
  taskId: string;
  goal: string;
  winningCandidateId?: string;
  importance: number;
  summary: string;
  invariants: string[];
  receipts: ProbeReceipt[];
  createdAt: string;
}

export interface Harness2ExecutionResult {
  taskId: string;
  mode: HarnessMode;
  recalledExperiences: HarnessExperienceRecord[];
  candidates: ProposalCandidate[];
  verdicts: ProbeVerdict[];
  winner: ProposalCandidate | null;
  winningVerdict: ProbeVerdict | null;
  composedAnswer: string;
  experienceRecord: HarnessExperienceRecord;
}

export interface Harness2RunOptions {
  candidates?: ProposalCandidate[];
  timeoutMs?: number;
  query?: string;
  topK?: number;
}
