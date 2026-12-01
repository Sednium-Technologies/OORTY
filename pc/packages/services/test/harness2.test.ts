import assert from "node:assert/strict";
import test from "node:test";
import type {
  HarnessExperienceRecord,
  HarnessTaskSpec,
  ProbeReceipt,
  ProposalCandidate,
} from "@oorty/shared";
import {
  Harness2Orchestrator,
  boundMaxProposals,
  computeExperienceImportance,
  scoreProbeVerdict,
  selectWinningVerdict,
  type ProbeRunner,
} from "../src/harness2/harness2Orchestrator.js";

function makeCandidate(id: string, title: string, mutating = false): ProposalCandidate {
  return {
    id,
    title,
    rationale: `Rationale for ${id}`,
    steps: [`Step 1 for ${id}`, `Step 2 for ${id}`],
    probes: [
      {
        id: `${id}-probe-1`,
        kind: mutating ? "shell_probe" : "read_check",
        commandOrTarget: mutating ? "echo ok" : "package.json",
        expectedOutcome: "ok",
        mutating,
      },
    ],
  };
}

test("boundMaxProposals clamps candidate count to [1, 3]", () => {
  assert.equal(boundMaxProposals(undefined), 3);
  assert.equal(boundMaxProposals(0), 1);
  assert.equal(boundMaxProposals(-4), 1);
  assert.equal(boundMaxProposals(2), 2);
  assert.equal(boundMaxProposals(7), 3);
});

test("Harness2Orchestrator skips execution when mode is off", async () => {
  const orchestrator = new Harness2Orchestrator();
  let probed = false;
  let committed = false;

  const result = await orchestrator.executeTask(
    {
      taskId: "task-off",
      mode: "off",
      goal: "Do not run probes",
      workspacePath: "/tmp/ws",
    },
    {
      probeRunner: {
        async runProbes() {
          probed = true;
          return [];
        },
      },
      async commitExperience() {
        committed = true;
      },
    },
  );

  assert.equal(probed, false);
  assert.equal(committed, false);
  assert.equal(result.candidates.length, 0);
  assert.equal(result.verdicts.length, 0);
  assert.equal(result.winner, null);
  assert.equal(result.composedAnswer, "");
});

test("Harness2Orchestrator executes Propose-Probe-Compose, bounds <= 3, picks best winner, and commits to .ai", async () => {
  const orchestrator = new Harness2Orchestrator();
  const recalled: HarnessExperienceRecord[] = [
    {
      id: "exp-prev-1",
      taskId: "task-prev",
      goal: "Prior worktree lesson",
      winningCandidateId: "cand-prev",
      importance: 0.9,
      summary: "Keep diffs minimal",
      invariants: ["Prefer minimal patch"],
      receipts: [],
      createdAt: "2026-11-25T09:00:00Z",
    },
  ];

  const committedRecords: Array<{ workspace: string; record: HarnessExperienceRecord }> = [];
  const probedCandidateIds: string[] = [];
  let observedMaxProposals = 0;

  const probeRunner: ProbeRunner = {
    async runProbes({ candidate }) {
      probedCandidateIds.push(candidate.id);
      if (candidate.id === "cand-fail") {
        return [
          {
            candidateId: candidate.id,
            probeId: candidate.probes[0]!.id,
            passed: false,
            exitCode: 1,
            diffMinimality: 0.9,
            durationMs: 25,
            stderrSummary: "Assertion failed",
          },
        ];
      }
      if (candidate.id === "cand-noisy") {
        return [
          {
            candidateId: candidate.id,
            probeId: candidate.probes[0]!.id,
            passed: true,
            exitCode: 0,
            diffMinimality: 0.45,
            durationMs: 30,
            diffStat: "5 files changed",
          },
        ];
      }
      return [
        {
          candidateId: candidate.id,
          probeId: candidate.probes[0]!.id,
          passed: true,
          exitCode: 0,
          diffMinimality: 0.95,
          durationMs: 40,
          diffStat: "1 file changed",
        },
      ];
    },
  };

  const spec: HarnessTaskSpec = {
    taskId: "task-h2-1",
    mode: "propose_probe_compose",
    goal: "Fix deterministic scoring",
    workspacePath: "/workspace/oorty",
    maxCandidates: 10, // Must be capped to <= 3
    allowMutatingProbes: true,
  };

  const result = await orchestrator.executeTask(spec, {
    now: () => new Date("2026-11-25T12:00:00.000Z"),
    async recallExperiences(_ws, _query, topK) {
      assert.equal(topK, 5);
      return recalled;
    },
    async proposeCandidates({ maxProposals, recalledExperiences }) {
      observedMaxProposals = maxProposals;
      assert.equal(recalledExperiences.length, 1);
      return [
        makeCandidate("cand-fail", "Failing candidate"),
        makeCandidate("cand-noisy", "Noisy passing candidate"),
        makeCandidate("cand-minimal", "Minimal passing candidate"),
        makeCandidate("cand-overflow", "Should be sliced off by <= 3 cap"),
      ];
    },
    probeRunner,
    async commitExperience(workspace, record) {
      committedRecords.push({ workspace, record });
    },
  });

  assert.equal(observedMaxProposals, 3);
  assert.deepEqual(probedCandidateIds, ["cand-fail", "cand-noisy", "cand-minimal"]);
  assert.equal(result.candidates.length, 3);
  assert.equal(result.verdicts.length, 3);
  assert.equal(result.winner?.id, "cand-minimal");
  assert.equal(result.winningVerdict?.passed, true);
  assert.ok(result.composedAnswer.includes("Minimal passing candidate"));
  assert.equal(committedRecords.length, 1);
  assert.equal(committedRecords[0]?.workspace, "/workspace/oorty");
  assert.equal(committedRecords[0]?.record.winningCandidateId, "cand-minimal");
  assert.ok(committedRecords[0]!.record.importance >= 0.7);
  assert.equal(committedRecords[0]?.record.createdAt, "2026-11-25T12:00:00.000Z");
});

test("Harness2Orchestrator blocks mutating probes when allowMutatingProbes is false and commits INT8_RING lesson on failure", async () => {
  const orchestrator = new Harness2Orchestrator();
  const committed: HarnessExperienceRecord[] = [];
  let runnerInvoked = false;

  const result = await orchestrator.executeTask(
    {
      taskId: "task-mut-block",
      mode: "propose_probe_compose",
      goal: "Block mutating probes by default",
      workspacePath: "/workspace/plain",
      allowMutatingProbes: false,
    },
    {
      async proposeCandidates() {
        return [makeCandidate("cand-mut", "Mutating candidate", true)];
      },
      probeRunner: {
        async runProbes() {
          runnerInvoked = true;
          return [];
        },
      },
      async commitExperience(_ws, record) {
        committed.push(record);
      },
    },
  );

  assert.equal(runnerInvoked, false);
  assert.equal(result.winner, null);
  assert.equal(result.verdicts[0]?.passed, false);
  assert.ok(
    result.verdicts[0]?.receipts[0]?.stderrSummary?.includes("Mutating probe blocked"),
  );
  assert.equal(committed.length, 1);
  assert.ok(committed[0]!.importance >= 0.3 && committed[0]!.importance < 0.7);
});

test("scoreProbeVerdict and selectWinningVerdict break ties deterministically by diffMinimality and latency", () => {
  const c1 = makeCandidate("cand-1", "Fast minimal");
  const c2 = makeCandidate("cand-2", "Slow minimal");
  const r1: ProbeReceipt[] = [
    {
      candidateId: "cand-1",
      probeId: "p1",
      passed: true,
      exitCode: 0,
      diffMinimality: 0.9,
      durationMs: 100,
    },
  ];
  const r2: ProbeReceipt[] = [
    {
      candidateId: "cand-2",
      probeId: "p2",
      passed: true,
      exitCode: 0,
      diffMinimality: 0.9,
      durationMs: 500,
    },
  ];

  const v1 = scoreProbeVerdict(c1, r1);
  const v2 = scoreProbeVerdict(c2, r2);
  assert.ok(v1.score > v2.score);
  assert.equal(selectWinningVerdict([v2, v1])?.candidateId, "cand-1");
  assert.equal(computeExperienceImportance(v1), 0.85);
  assert.equal(
    computeExperienceImportance({
      ...v1,
      passed: false,
      passedProbes: 1,
      totalProbes: 2,
    }),
    0.55,
  );
});
