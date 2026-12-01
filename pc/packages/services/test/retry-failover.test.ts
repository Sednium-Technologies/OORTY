import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ModelSelection } from "@oorty/shared";
import {
  ProviderConcurrencyLimiter,
  executeWithFailoverChain,
} from "../../../apps/oorty-cli/packages/adapters/src/model/retry-policy.js";
import {
  EXPLORE_AGENT_TYPE,
  IMPLEMENTATION_AGENT_TYPE,
  REVIEW_AGENT_TYPE,
  BROWSER_TESTER_AGENT_TYPE,
  getRoleDefaultModelSelection,
  getRoleFallbackChain,
  normalizeAgentProfiles,
} from "../../../apps/oorty-cli/packages/core/src/subagent/profile.js";

describe("Phase 1: Provider-Diverse Routing, Real Failover & Concurrency Caps", () => {
  const modelA: ModelSelection = {
    providerId: "nvidia-nim",
    modelId: "minimaxai/minimax-m3.1-flash",
  };
  const modelB: ModelSelection = {
    providerId: "opencode",
    modelId: "deepseek-v4.1-flash",
  };
  const modelC: ModelSelection = {
    providerId: "openrouter",
    modelId: "baidu/ernie-5.5-flash-preview:free",
  };

  it("Test 1: 429 bounded retries (retries up to 2 times, then fails over to secondary provider)", async () => {
    let modelAAttempts = 0;
    let modelBAttempts = 0;
    const failoverEvents: any[] = [];

    const result = await executeWithFailoverChain(
      [modelA, modelB],
      async (model, _attemptInModel) => {
        if (model.providerId === "nvidia-nim") {
          modelAAttempts++;
          const err = new Error("429 Too Many Requests");
          (err as any).statusCode = 429;
          throw err;
        }
        if (model.providerId === "opencode") {
          modelBAttempts++;
          return "success from modelB";
        }
        throw new Error("unexpected model");
      },
      {
        retryOptions: {
          baseDelayMs: 0,
          jitter: false,
          maxAttempts: 3, // 1 initial + 2 retries
        },
        onFailover: (event) => {
          failoverEvents.push(event);
        },
      },
    );

    assert.equal(result.result, "success from modelB");
    assert.deepEqual(result.effectiveModel, modelB);
    assert.equal(
      modelAAttempts,
      3,
      "Model A should be attempted exactly 3 times (1 initial + 2 retries)",
    );
    assert.equal(modelBAttempts, 1, "Model B should be attempted 1 time");
    assert.equal(
      result.attempts,
      4,
      "Total attempts should be 4 (3 for model A + 1 for model B)",
    );
    assert.equal(result.failoverHistory.length, 1);
    assert.equal(result.failoverHistory[0].model.providerId, "nvidia-nim");
    assert.equal(result.failoverHistory[0].statusCode, 429);
    assert.equal(result.failoverHistory[0].attempts, 3);
    assert.equal(failoverEvents.length, 1);
    assert.equal(failoverEvents[0].from.providerId, "nvidia-nim");
    assert.equal(failoverEvents[0].to.providerId, "opencode");
  });

  it("Test 2: 402 immediate failover (0 retries on 402, immediately transitions to secondary model)", async () => {
    let modelAAttempts = 0;
    let modelBAttempts = 0;
    const failoverEvents: any[] = [];

    const result = await executeWithFailoverChain(
      [modelA, modelB],
      async (model, _attemptInModel) => {
        if (model.providerId === "nvidia-nim") {
          modelAAttempts++;
          const err = new Error("Payment Required / Quota Exceeded");
          (err as any).statusCode = 402;
          throw err;
        }
        if (model.providerId === "opencode") {
          modelBAttempts++;
          return "success from modelB";
        }
        throw new Error("unexpected model");
      },
      {
        retryOptions: {
          baseDelayMs: 0,
          jitter: false,
          maxAttempts: 3,
        },
        onFailover: (event) => {
          failoverEvents.push(event);
        },
      },
    );

    assert.equal(result.result, "success from modelB");
    assert.deepEqual(result.effectiveModel, modelB);
    assert.equal(
      modelAAttempts,
      1,
      "Model A should have 0 retries (immediate failover on 402)",
    );
    assert.equal(modelBAttempts, 1, "Model B should be attempted 1 time");
    assert.equal(
      result.attempts,
      2,
      "Total attempts should be 2 (1 for model A + 1 for model B)",
    );
    assert.equal(result.failoverHistory.length, 1);
    assert.equal(result.failoverHistory[0].model.providerId, "nvidia-nim");
    assert.equal(result.failoverHistory[0].statusCode, 402);
    assert.equal(result.failoverHistory[0].attempts, 1);
    assert.equal(failoverEvents.length, 1);
    assert.equal(failoverEvents[0].from.providerId, "nvidia-nim");
    assert.equal(failoverEvents[0].to.providerId, "opencode");
  });

  it("Test 3: Per-provider concurrency cap enforcement (limiter blocks 3rd concurrent request when cap=2, releases slot when a request finishes, handles abort)", async () => {
    const limiter = new ProviderConcurrencyLimiter({ defaultCap: 2 });
    assert.equal(limiter.getCap("provider-test"), 2);
    assert.equal(limiter.getRunningCount("provider-test"), 0);

    const slot1 = await limiter.acquire("provider-test");
    assert.equal(limiter.getRunningCount("provider-test"), 1);

    const slot2 = await limiter.acquire("provider-test");
    assert.equal(limiter.getRunningCount("provider-test"), 2);

    const slot3Try = limiter.tryAcquire("provider-test");
    assert.equal(
      slot3Try,
      undefined,
      "tryAcquire should return undefined when cap is reached",
    );

    let slot3Acquired = false;
    const slot3Promise = limiter.acquire("provider-test").then((slot) => {
      slot3Acquired = true;
      return slot;
    });

    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.equal(
      slot3Acquired,
      false,
      "Slot 3 must wait in queue while running == cap",
    );

    const abortController = new AbortController();
    const slot4Promise = limiter.acquire("provider-test", {
      signal: abortController.signal,
    });
    abortController.abort(new Error("Canceled by user"));
    await assert.rejects(slot4Promise, /Canceled by user/);

    slot1.release();
    const slot3 = await slot3Promise;
    assert.equal(
      slot3Acquired,
      true,
      "Slot 3 should resolve after slot 1 is released",
    );
    assert.equal(limiter.getRunningCount("provider-test"), 2);

    slot2.release();
    assert.equal(limiter.getRunningCount("provider-test"), 1);
    slot3.release();
    assert.equal(limiter.getRunningCount("provider-test"), 0);

    // Idempotent release
    slot3.release();
    assert.equal(limiter.getRunningCount("provider-test"), 0);
  });

  it("Test 4: Role default model selection correctly resolves Explore to minimax-m3.1-flash, implementation to deepseek-v4.1-flash, and review to ernie-5.5-flash-preview", () => {
    // 1. Explore role
    const exploreModel = getRoleDefaultModelSelection("Explore");
    assert.ok(exploreModel);
    assert.equal(exploreModel?.providerId, "nvidia-nim");
    assert.equal(exploreModel?.modelId, "minimaxai/minimax-m3.1-flash");

    const exploreLower = getRoleDefaultModelSelection("explore");
    assert.deepEqual(exploreLower, exploreModel);

    // 2. Implementation role
    const implModel = getRoleDefaultModelSelection("implementation");
    assert.ok(implModel);
    assert.equal(implModel?.providerId, "opencode");
    assert.equal(implModel?.modelId, "deepseek-v4.1-flash");

    const generalPurposeModel = getRoleDefaultModelSelection("general-purpose");
    assert.deepEqual(generalPurposeModel, implModel);

    // 3. Review role
    const reviewModel = getRoleDefaultModelSelection("review");
    assert.ok(reviewModel);
    assert.equal(reviewModel?.providerId, "openrouter");
    assert.equal(reviewModel?.modelId, "baidu/ernie-5.5-flash-preview:free");

    // 4. Browser tester role
    const browserTesterModel = getRoleDefaultModelSelection("browser-tester");
    assert.ok(browserTesterModel);
    assert.equal(browserTesterModel?.providerId, "nvidia-nim");
    assert.equal(browserTesterModel?.modelId, "minimaxai/minimax-m3.1-flash");

    // Check Fallback Chains
    const exploreChain = getRoleFallbackChain("Explore");
    assert.equal(exploreChain.length, 3);
    assert.equal(exploreChain[0].providerId, "nvidia-nim");
    assert.equal(exploreChain[0].modelId, "minimaxai/minimax-m3.1-flash");
    assert.equal(exploreChain[1].providerId, "opencode");
    assert.equal(exploreChain[1].modelId, "deepseek-v4.1-flash");
    assert.equal(exploreChain[2].providerId, "openrouter");
    assert.equal(exploreChain[2].modelId, "baidu/ernie-5.5-flash-preview:free");

    const implChain = getRoleFallbackChain("implementation");
    assert.equal(implChain.length, 3);
    assert.equal(implChain[0].providerId, "opencode");
    assert.equal(implChain[1].providerId, "nvidia-nim");
    assert.equal(implChain[2].providerId, "openrouter");

    const reviewChain = getRoleFallbackChain("review");
    assert.equal(reviewChain.length, 3);
    assert.equal(reviewChain[0].providerId, "openrouter");
    assert.equal(reviewChain[1].providerId, "nvidia-nim");
    assert.equal(reviewChain[2].providerId, "opencode");

    // Check normalizeAgentProfiles includes all built-in roles
    const profiles = normalizeAgentProfiles([]);
    const profileNames = new Set(profiles.map((p) => p.name));
    assert.ok(profileNames.has(EXPLORE_AGENT_TYPE));
    assert.ok(profileNames.has(IMPLEMENTATION_AGENT_TYPE));
    assert.ok(profileNames.has(REVIEW_AGENT_TYPE));
    assert.ok(profileNames.has(BROWSER_TESTER_AGENT_TYPE));

    // Negative constraint verification: Explore profile must NOT have "js" tool
    const exploreProfile = profiles.find((p) => p.name === EXPLORE_AGENT_TYPE);
    assert.ok(exploreProfile);
    assert.equal(exploreProfile.tools?.includes("js" as any), false);
  });
});
