import test from "node:test";
import assert from "node:assert/strict";

import {
  evaluateSubagentBudget,
  compactSubagentTurnPrompt,
  getRoleDefaultModelSelection,
  getRoleDefaultBudget,
  getRoleFallbackChain,
  type AgentProfile,
  type SubagentExecutionBudget,
} from "../../../apps/oorty-cli/packages/core/src/subagent/profile.js";
import {
  resolveSubagentEffectiveModel,
  calculateEstimatedModelCost,
} from "../../../apps/oorty-cli/packages/core/src/subagent/runner.js";

test("Phase 2: Subagent Observability & Hard Budgets", async (t) => {
  await t.test(
    "Test 1: resolveSubagentEffectiveModel resolves effective model, provider, and selectionReason",
    () => {
      // 1. Explore role default
      const exploreProfile: AgentProfile = {
        name: "Explore",
        allowedTools: ["Read", "Search"],
        systemPrompt: "Explore prompt",
      };
      const exploreResolved = resolveSubagentEffectiveModel(exploreProfile, "explore");
      assert.equal(exploreResolved.provider, "nvidia-nim");
      assert.equal(exploreResolved.model, "nvidia-nim/minimaxai/minimax-m3.1-flash");
      assert.equal(exploreResolved.selectionReason, "role_default");
      assert.equal(exploreResolved.effectiveModel.providerId, "nvidia-nim");
      assert.equal(exploreResolved.effectiveModel.modelId, "minimaxai/minimax-m3.1-flash");

      // 2. Implementation role default
      const implProfile: AgentProfile = {
        name: "Implementation",
        allowedTools: ["Read", "Edit", "Bash"],
        systemPrompt: "Impl prompt",
      };
      const implResolved = resolveSubagentEffectiveModel(implProfile, "implementation");
      assert.equal(implResolved.provider, "opencode");
      assert.equal(implResolved.model, "opencode/deepseek-v4.1-flash");
      assert.equal(implResolved.selectionReason, "role_default");

      // 3. Review role default
      const reviewProfile: AgentProfile = {
        name: "Review",
        allowedTools: ["Read"],
        systemPrompt: "Review prompt",
      };
      const reviewResolved = resolveSubagentEffectiveModel(reviewProfile, "review");
      assert.equal(reviewResolved.provider, "openrouter");
      assert.equal(reviewResolved.model, "openrouter/baidu/ernie-5.5-flash-preview:free");
      assert.equal(reviewResolved.selectionReason, "role_default");

      // 4. Browser tester role default
      const browserProfile: AgentProfile = {
        name: "Browser-Tester",
        allowedTools: ["mcp__node_repl__js"],
        systemPrompt: "Browser tester prompt",
      };
      const browserResolved = resolveSubagentEffectiveModel(browserProfile, "browser-tester");
      assert.equal(browserResolved.provider, "nvidia-nim");
      assert.equal(browserResolved.model, "nvidia-nim/minimaxai/minimax-m3.1-flash");
      assert.equal(browserResolved.selectionReason, "role_default");

      // 5. Explicit model on profile
      const explicitProfile: AgentProfile = {
        name: "Custom",
        allowedTools: ["Read"],
        systemPrompt: "Custom prompt",
        modelSelection: { providerId: "custom-prov", modelId: "custom-model" },
      };
      const explicitResolved = resolveSubagentEffectiveModel(explicitProfile, "custom");
      assert.equal(explicitResolved.provider, "custom-prov");
      assert.equal(explicitResolved.model, "custom-prov/custom-model");
      assert.equal(explicitResolved.selectionReason, "explicit");

      // 6. Model override (e.g. from coordinator launch option)
      const overrideResolved = resolveSubagentEffectiveModel(exploreProfile, "explore", {
        providerId: "override-prov",
        modelId: "override-model",
      });
      assert.equal(overrideResolved.provider, "override-prov");
      assert.equal(overrideResolved.model, "override-prov/override-model");
      assert.equal(overrideResolved.selectionReason, "override");
    },
  );

  await t.test(
    "Test 2: evaluateSubagentBudget detects limit violations for duration, tokens, and tool calls",
    () => {
      const budget: SubagentExecutionBudget = {
        maxDurationMs: 60_000,
        maxTotalTokens: 100_000,
        maxToolCalls: 20,
      };

      // Case 1: Within budget
      const within = evaluateSubagentBudget(budget, {
        durationMs: 30_000,
        totalTokens: 50_000,
        toolCalls: 10,
      });
      assert.equal(within.exceeded, false);

      // Case 2: Duration exceeded
      const durationExceeded = evaluateSubagentBudget(budget, {
        durationMs: 65_000,
        totalTokens: 50_000,
        toolCalls: 10,
      });
      assert.equal(durationExceeded.exceeded, true);
      assert.equal(durationExceeded.reason, "max_duration");
      assert.equal(durationExceeded.limit, 60_000);
      assert.equal(durationExceeded.actual, 65_000);

      // Case 3: Token count exceeded
      const tokensExceeded = evaluateSubagentBudget(budget, {
        durationMs: 30_000,
        totalTokens: 120_000,
        toolCalls: 10,
      });
      assert.equal(tokensExceeded.exceeded, true);
      assert.equal(tokensExceeded.reason, "max_tokens");
      assert.equal(tokensExceeded.limit, 100_000);
      assert.equal(tokensExceeded.actual, 120_000);

      // Case 4: Tool call count exceeded
      const toolCallsExceeded = evaluateSubagentBudget(budget, {
        durationMs: 30_000,
        totalTokens: 50_000,
        toolCalls: 25,
      });
      assert.equal(toolCallsExceeded.exceeded, true);
      assert.equal(toolCallsExceeded.reason, "max_tool_calls");
      assert.equal(toolCallsExceeded.limit, 20);
      assert.equal(toolCallsExceeded.actual, 25);
    },
  );

  await t.test(
    "Test 3: compactSubagentTurnPrompt deduplicates repetitive prompts across subagent turns",
    () => {
      const initialSpec = [
        "# Task Specification",
        "Requirement 1: Do not break types",
        "Requirement 2: Ensure tests pass",
        "Requirement 3: Bounded retries",
        "Requirement 4: Safe browser use",
        "Requirement 5: Cohesive UI tokens",
        "Current objective: Step 1 inspect files",
      ].join("\n");

      // Turn 1 returns prompt unchanged
      const turn1 = compactSubagentTurnPrompt(initialSpec, 1);
      assert.equal(turn1, initialSpec);

      // Turn 2 with identical prompt returns standard deduplication marker
      const turn2Identical = compactSubagentTurnPrompt(initialSpec, 2, initialSpec);
      assert.match(turn2Identical, /Task specification retained from turn 1/);

      // Turn 2 with shared 6-line prefix and new objective returns prefix deduplication banner
      const turn2Updated = [
        "# Task Specification",
        "Requirement 1: Do not break types",
        "Requirement 2: Ensure tests pass",
        "Requirement 3: Bounded retries",
        "Requirement 4: Safe browser use",
        "Requirement 5: Cohesive UI tokens",
        "Current objective: Step 2 run tests",
      ].join("\n");

      const compacted = compactSubagentTurnPrompt(turn2Updated, 2, initialSpec);
      assert.match(compacted, /Specification retained from Turn 1 \(6 lines boilerplate deduplicated\)/);
      assert.match(compacted, /Current objective: Step 2 run tests/);
      assert.ok(!compacted.includes("Requirement 1: Do not break types"));
    },
  );

  await t.test("Test 4: calculateEstimatedModelCost calculates token costs with cache discounts", () => {
    const model = { providerId: "nvidia-nim", modelId: "minimaxai/minimax-m3.1-flash" };

    // 0 tokens
    assert.equal(calculateEstimatedModelCost(model), 0);

    // 100k input, 50k cached, 20k output
    // cost = (50,000 * 0.1 + (100,000 - 50,000) * 0.5 + 20,000 * 1.5) / 1,000,000
    // = (5,000 + 25,000 + 30,000) / 1,000,000 = 60,000 / 1,000,000 = 0.06
    const cost = calculateEstimatedModelCost(model, {
      inputTokens: 100_000,
      cacheReadTokens: 50_000,
      outputTokens: 20_000,
    });
    assert.equal(cost, 0.06);
  });
});
