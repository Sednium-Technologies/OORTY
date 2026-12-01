import assert from "node:assert/strict";
import test from "node:test";
import {
  discoverProviderModels,
  inferModelTokenLimits,
} from "../src/model-provider/modelDiscovery.js";

test("inferModelTokenLimits returns accurate stats for modern frontier models", () => {
  const gpt4o = inferModelTokenLimits("gpt-4o");
  assert.equal(gpt4o.contextWindow, 128000);
  assert.equal(gpt4o.maxOutputTokens, 16384);

  const claude37 = inferModelTokenLimits("claude-3-7-sonnet-20250219");
  assert.equal(claude37.contextWindow, 200000);
  assert.equal(claude37.maxOutputTokens, 64000);

  const claude35 = inferModelTokenLimits("claude-3-5-sonnet-20241022");
  assert.equal(claude35.contextWindow, 200000);
  assert.equal(claude35.maxOutputTokens, 8192);

  const o1 = inferModelTokenLimits("o1");
  assert.equal(o1.contextWindow, 200000);
  assert.equal(o1.maxOutputTokens, 100000);

  const o3mini = inferModelTokenLimits("o3-mini");
  assert.equal(o3mini.contextWindow, 200000);
  assert.equal(o3mini.maxOutputTokens, 100000);

  const deepseekR1 = inferModelTokenLimits("deepseek-reasoner");
  assert.equal(deepseekR1.contextWindow, 128000);
  assert.equal(deepseekR1.maxOutputTokens, 64000);

  const geminiFlash = inferModelTokenLimits("gemini-2.0-flash");
  assert.equal(geminiFlash.contextWindow, 1048576);
  assert.equal(geminiFlash.maxOutputTokens, 65536);

  const geminiPro = inferModelTokenLimits("gemini-1.5-pro");
  assert.equal(geminiPro.contextWindow, 2097152);
  assert.equal(geminiPro.maxOutputTokens, 8192);

  const gemini2Pro = inferModelTokenLimits("gemini-2.0-pro-exp");
  assert.equal(gemini2Pro.contextWindow, 2097152);
  assert.equal(gemini2Pro.maxOutputTokens, 65536);

  const grok2 = inferModelTokenLimits("grok-2");
  assert.equal(grok2.contextWindow, 131072);
  assert.equal(grok2.maxOutputTokens, 8192);

  const qwenCoder = inferModelTokenLimits("qwen-2.5-coder-32b-instruct");
  assert.equal(qwenCoder.contextWindow, 131072);
  assert.equal(qwenCoder.maxOutputTokens, 8192);

  const gpt6 = inferModelTokenLimits("gpt-6-astra");
  assert.equal(gpt6.contextWindow, 1050000);
  assert.equal(gpt6.maxOutputTokens, 128000);

  const gpt56 = inferModelTokenLimits("gpt-5.6-luna");
  assert.equal(gpt56.contextWindow, 400000);
  assert.equal(gpt56.maxOutputTokens, 128000);

  const grok46 = inferModelTokenLimits("grok-4.6");
  assert.equal(grok46.contextWindow, 512000);
  assert.equal(grok46.maxOutputTokens, 64000);

  const fable = inferModelTokenLimits("claude-fable-5-1");
  assert.equal(fable.contextWindow, 500000);
  assert.equal(fable.maxOutputTokens, 128000);

  const deepseekV4 = inferModelTokenLimits("deepseek-v4-pro");
  assert.equal(deepseekV4.contextWindow, 256000);
  assert.equal(deepseekV4.maxOutputTokens, 64000);
});

test("discoverProviderModels extracts token limits from Google API response", async () => {
  const fetchMock = async () =>
    new Response(
      JSON.stringify({
        models: [
          {
            name: "models/gemini-2.0-flash",
            displayName: "Gemini 2.0 Flash",
            supportedGenerationMethods: ["generateContent"],
            inputTokenLimit: 1048576,
            outputTokenLimit: 65536,
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );

  const result = await discoverProviderModels({
    providerId: "google-gemini",
    apiType: "openai-chat-completions",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    fetchImpl: fetchMock as any,
  });

  assert.equal(result.models.length, 1);
  assert.equal(result.models[0].modelId, "gemini-2.0-flash");
  assert.equal(result.models[0].contextWindow, 1048576);
  assert.equal(result.models[0].maxOutputTokens, 65536);
});

test("discoverProviderModels infers accurate stats for OpenAI compatible models", async () => {
  const fetchMock = async () =>
    new Response(
      JSON.stringify({
        data: [
          {
            id: "gpt-4o",
            display_name: "GPT-4o",
          },
          {
            id: "deepseek-reasoner",
            display_name: "DeepSeek R1",
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );

  const result = await discoverProviderModels({
    providerId: "custom-openai",
    apiType: "openai-chat-completions",
    baseUrl: "https://api.openai.com/v1",
    fetchImpl: fetchMock as any,
  });

  assert.equal(result.models.length, 2);
  assert.equal(result.models[0].modelId, "gpt-4o");
  assert.equal(result.models[0].contextWindow, 128000);
  assert.equal(result.models[0].maxOutputTokens, 16384);

  assert.equal(result.models[1].modelId, "deepseek-reasoner");
  assert.equal(result.models[1].contextWindow, 128000);
  assert.equal(result.models[1].maxOutputTokens, 64000);
});

test("discoverProviderModels dynamically extracts server-provided specs like context_length and max_completion_tokens", async () => {
  const fetchMock = async () =>
    new Response(
      JSON.stringify({
        data: [
          {
            id: "custom-frontier-model",
            context_length: 256000,
            max_completion_tokens: 32768,
          },
          {
            id: "openrouter-routed-model",
            context_window: 500000,
            top_provider: {
              max_completion_tokens: 16384,
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );

  const result = await discoverProviderModels({
    providerId: "openrouter",
    apiType: "openai-chat-completions",
    baseUrl: "https://openrouter.ai/api/v1",
    fetchImpl: fetchMock as any,
  });

  assert.equal(result.models.length, 2);
  assert.equal(result.models[0].modelId, "custom-frontier-model");
  assert.equal(result.models[0].contextWindow, 256000);
  assert.equal(result.models[0].maxOutputTokens, 32768);

  assert.equal(result.models[1].modelId, "openrouter-routed-model");
  assert.equal(result.models[1].contextWindow, 500000);
  assert.equal(result.models[1].maxOutputTokens, 16384);
});
