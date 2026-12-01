import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseSystemOneVerdict,
  buildSystemOneClassificationPrompt,
  extractJsonObject,
  isSystemOneClassifierConfigured,
  type SystemOneConfig,
  type SystemOneVerdict,
} from "@oorty/shared";

describe("Phase 4: Real System 1 / Classifier & Oorty Pocket Server", () => {
  it("Test 1: parseSystemOneVerdict correctly parses valid classifier JSON", () => {
    const rawResponse = JSON.stringify({
      intent: "coding",
      complexity: "trivial",
      risk: "low",
      confidence: 0.95,
      reason: "Single helper function request, no external side effects.",
      shouldFastPath: true,
    });

    const parsed = parseSystemOneVerdict(rawResponse);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.verdict.intent, "coding");
      assert.equal(parsed.verdict.complexity, "trivial");
      assert.equal(parsed.verdict.risk, "low");
      assert.equal(parsed.verdict.shouldFastPath, true);
      assert.equal(parsed.verdict.confidence, 0.95);
    }
  });

  it("Test 2: parseSystemOneVerdict extracts JSON from markdown code fences", () => {
    const fencedResponse = `
Here is the classification result:
\`\`\`json
{
  "intent": "question",
  "complexity": "simple",
  "risk": "low",
  "confidence": 0.88,
  "reason": "General question about typescript syntax.",
  "shouldFastPath": true
}
\`\`\`
Hope this helps!`;

    const parsed = parseSystemOneVerdict(fencedResponse);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.verdict.intent, "question");
      assert.equal(parsed.verdict.complexity, "simple");
      assert.equal(parsed.verdict.shouldFastPath, true);
    }
  });

  it("Test 3: parseSystemOneVerdict gracefully rejects malformed or incomplete output", () => {
    const malformed = "I cannot determine the intent of this request.";
    const parsed = parseSystemOneVerdict(malformed);
    assert.equal(parsed.ok, false);

    const missingFields = JSON.stringify({
      intent: "task",
      // missing complexity, risk, confidence, reason, shouldFastPath
    });
    const parsedMissing = parseSystemOneVerdict(missingFields);
    assert.equal(parsedMissing.ok, false);
  });

  it("Test 4: buildSystemOneClassificationPrompt incorporates workspace hint and risk flags", () => {
    const configWithRisk: SystemOneConfig = {
      enabled: true,
      enableRiskScreening: true,
      providerId: "nvidia-nim",
      modelId: "minimaxai/minimax-m3.1-flash",
    };

    const prompt1 = buildSystemOneClassificationPrompt({
      text: "rm -rf /tmp/test",
      workspaceHint: "my-project",
      config: configWithRisk,
    });
    assert.ok(prompt1.includes("Workspace: my-project"));
    assert.ok(prompt1.includes("rm -rf /tmp/test"));
    assert.ok(!prompt1.includes("Risk screening is disabled"));

    const configNoRisk: SystemOneConfig = {
      enabled: true,
      enableRiskScreening: false,
      providerId: "nvidia-nim",
      modelId: "minimaxai/minimax-m3.1-flash",
    };
    const prompt2 = buildSystemOneClassificationPrompt({
      text: "hello world",
      config: configNoRisk,
    });
    assert.ok(prompt2.includes("Risk screening is disabled: always answer risk=low."));
  });

  it("Test 5: isSystemOneClassifierConfigured validates provider/model requirements", () => {
    assert.equal(isSystemOneClassifierConfigured(undefined), false);
    assert.equal(isSystemOneClassifierConfigured({ enabled: false }), false);

    const validRegistry: SystemOneConfig = {
      enabled: true,
      source: "registry",
      providerId: "nvidia-nim",
      modelId: "minimaxai/minimax-m3.1-flash",
    };
    assert.equal(isSystemOneClassifierConfigured(validRegistry), true);

    const incompleteCustom: SystemOneConfig = {
      enabled: true,
      source: "custom",
      baseUrl: "",
      modelId: "custom-model",
    };
    assert.equal(isSystemOneClassifierConfigured(incompleteCustom), false);

    const completeCustom: SystemOneConfig = {
      enabled: true,
      source: "custom",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      modelId: "minimaxai/minimax-m3.1-flash",
    };
    assert.equal(isSystemOneClassifierConfigured(completeCustom), true);
  });

  it("Test 6: extractJsonObject handles edge cases", () => {
    assert.equal(extractJsonObject(""), null);
    assert.equal(extractJsonObject("no json here"), null);
    assert.equal(extractJsonObject("prefix {\"key\": \"value\"} suffix"), "{\"key\": \"value\"}");
  });

  it("Test 7: parseSystemOneVerdict seamlessly parses Gemini Decision 1, JEV, and Laya CLM classifier responses with extra metadata and percentage scores", () => {
    // 1. Gemini Decision 1 style response with percentage confidence and extra decision fields
    const geminiDecisionResponse = JSON.stringify({
      intent: "Coding",
      complexity: "Simple",
      risk: "Low",
      confidence: 94,
      reason: "Request to implement a binary search algorithm in TypeScript.",
      shouldFastPath: true,
      decisionModel: "gemini-decision-1",
      classifierScore: 0.94,
    });
    const parsedGemini = parseSystemOneVerdict(geminiDecisionResponse);
    assert.equal(parsedGemini.ok, true);
    if (parsedGemini.ok) {
      assert.equal(parsedGemini.verdict.intent, "coding");
      assert.equal(parsedGemini.verdict.complexity, "simple");
      assert.equal(parsedGemini.verdict.risk, "low");
      assert.equal(parsedGemini.verdict.confidence, 0.94);
      assert.equal(parsedGemini.verdict.shouldFastPath, true);
    }

    // 2. Laya CLM style response with numeric shouldFastPath and evaluator tags
    const layaClmResponse = JSON.stringify({
      intent: "coding",
      complexity: "trivial",
      risk: "low",
      confidence: 0.99,
      reason: "Direct unit test function implementation.",
      shouldFastPath: 1,
      evaluator: "laya-clm-v1",
      nonAutoregressiveTokens: 14,
    });
    const parsedLaya = parseSystemOneVerdict(layaClmResponse);
    assert.equal(parsedLaya.ok, true);
    if (parsedLaya.ok) {
      assert.equal(parsedLaya.verdict.intent, "coding");
      assert.equal(parsedLaya.verdict.complexity, "trivial");
      assert.equal(parsedLaya.verdict.risk, "low");
      assert.equal(parsedLaya.verdict.confidence, 0.99);
      assert.equal(parsedLaya.verdict.shouldFastPath, true);
    }

    // 3. JEV (Judge Evaluator Verdict) style response with string booleans
    const jevResponse = JSON.stringify({
      intent: "question",
      complexity: "moderate",
      risk: "low",
      confidence: 88,
      reason: "Algorithm analysis and time complexity comparison.",
      shouldFastPath: "false",
      judgeTier: "jev-fast-judge",
    });
    const parsedJev = parseSystemOneVerdict(jevResponse);
    assert.equal(parsedJev.ok, true);
    if (parsedJev.ok) {
      assert.equal(parsedJev.verdict.intent, "question");
      assert.equal(parsedJev.verdict.complexity, "moderate");
      assert.equal(parsedJev.verdict.risk, "low");
      assert.equal(parsedJev.verdict.confidence, 0.88);
      assert.equal(parsedJev.verdict.shouldFastPath, false);
    }
  });
});
