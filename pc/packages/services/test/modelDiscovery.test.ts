import assert from "node:assert/strict";
import test from "node:test";
import { discoverProviderModels } from "../src/model-provider/modelDiscovery.js";

function response(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

test("discovers OpenAI-compatible models and normalizes provider/model IDs", async () => {
  const result = await discoverProviderModels({
    providerId: "custom-openai",
    apiType: "openai-chat-completions",
    baseUrl: "https://api.example.test/v1/",
    apiKey: "test-key",
    fetchImpl: async () =>
      response({ data: [{ id: "model/a", display_name: "Model A" }, { id: "model-b" }] }),
  });

  assert.deepEqual(result.models, [
    { modelId: "model/a", displayName: "Model A", contextWindow: 128000, maxOutputTokens: 8192 },
    { modelId: "model-b", displayName: "model-b", contextWindow: 128000, maxOutputTokens: 8192 },
  ]);
  assert.equal(result.source, "openai-compatible");
});

test("uses the Gemini model-list shape without requiring a browser key in local output", async () => {
  const result = await discoverProviderModels({
    providerId: "google",
    apiType: "openai-chat-completions",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    apiKey: "gemini-key",
    fetchImpl: async (url, init) => {
      assert.equal(String(url).includes("gemini-key"), false);
      assert.equal(
        init?.headers && (init.headers as Record<string, string>)["x-goog-api-key"],
        "gemini-key",
      );
      return response({
        models: [
          {
            name: "models/gemini-3.0-pro",
            displayName: "Gemini 3 Pro",
            supportedGenerationMethods: ["generateContent"],
          },
          { name: "models/embed-only", supportedGenerationMethods: ["embedContent"] },
        ],
      });
    },
  });

  assert.deepEqual(result.models, [
    {
      modelId: "gemini-3.0-pro",
      displayName: "Gemini 3 Pro",
      contextWindow: 1048576,
      maxOutputTokens: 8192,
    },
  ]);
  assert.equal(result.source, "google");
});

test("allows no-auth local discovery and fails closed on provider errors", async () => {
  const local = await discoverProviderModels({
    providerId: "ollama-local",
    apiType: "openai-chat-completions",
    baseUrl: "http://127.0.0.1:11434/v1",
    fetchImpl: async (_url, init) => {
      assert.equal(
        init?.headers && (init.headers as Record<string, string>).Authorization,
        undefined,
      );
      return response({ data: [{ id: "qwen2.5:0.5b" }] });
    },
  });
  assert.equal(local.models[0]?.modelId, "qwen2.5:0.5b");

  await assert.rejects(
    discoverProviderModels({
      providerId: "broken",
      apiType: "openai-chat-completions",
      baseUrl: "https://api.example.test/v1",
      fetchImpl: async () => new Response("nope", { status: 401 }),
    }),
    /model discovery failed/i,
  );
});

test("discovers OpenCode models from /api/model response shape", async () => {
  const result = await discoverProviderModels({
    providerId: "opencode-local",
    apiType: "openai-chat-completions",
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async (url) => {
      assert.equal(String(url), "http://127.0.0.1:4096/api/model");
      return response({
        data: [
          {
            id: "cat-jam-free",
            name: "Cat Jam Free",
            providerID: "opencode",
            limit: { context: 128000, output: 4096 },
          },
          {
            id: "big-pickle",
            name: "Big Pickle",
            providerID: "opencode",
            limit: { context: 64000, output: 2048 },
          },
        ],
      });
    },
  });

  assert.equal(result.source, "opencode-local");
  assert.deepEqual(result.models, [
    {
      modelId: "cat-jam-free",
      displayName: "Cat Jam Free",
      contextWindow: 128000,
      maxOutputTokens: 4096,
    },
    {
      modelId: "big-pickle",
      displayName: "Big Pickle",
      contextWindow: 64000,
      maxOutputTokens: 2048,
    },
  ]);
});

test("falls back to /models when OpenCode /api/model returns 404", async () => {
  let callCount = 0;
  const result = await discoverProviderModels({
    providerId: "opencode-local",
    apiType: "openai-chat-completions",
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async (url) => {
      callCount++;
      if (String(url).endsWith("/api/model")) {
        return new Response("Not Found", { status: 404 });
      }
      if (String(url).endsWith("/models")) {
        return response({
          data: [{ id: "deepseek-v4.1-flash-free", display_name: "DeepSeek V4.1 Flash Free" }],
        });
      }
      return new Response("Not Found", { status: 404 });
    },
  });

  assert.equal(callCount, 2);
  assert.equal(result.source, "opencode-local");
  assert.equal(result.models[0]?.modelId, "deepseek-v4.1-flash-free");
});

