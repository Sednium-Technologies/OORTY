import assert from "node:assert/strict";
import test from "node:test";
import type { RosetteGatewayConfig } from "@oorty/shared";
import { RosetteGatewayClient } from "../src/rosette/rosetteGatewayClient.js";

test("RosetteGatewayClient vercel-gateway sends x-rocky-* headers and round-trips stateless _rocky_* state", async () => {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];

  const client = new RosetteGatewayClient(async (input, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : undefined;
    calls.push({ url: input, method, headers, body });

    if (input.endsWith("/api/chat")) {
      return new Response(
        JSON.stringify({
          id: "chat-1",
          choices: [{ message: { role: "assistant", content: "pong" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
          _rocky_telemetry: { provider: "openai", model: "gpt-4o", tokens: 14 },
          _rocky_logs: [{ provider: "OPENAI", msg: "ok", type: "success" }],
          _rocky_rotation: { openai: 1 },
          _rocky_breaker: { "openai:Primary": 0 },
          _rocky_rpm: { "openai:Primary": [1700000001] },
          _rocky_cache: { hit: false, savedTokens: 0, savedCost: 0 },
          _rocky_cache_index: { k1: { tokens: 14 } },
          _rocky_context: { basePromptTokens: 4, deltaPromptTokens: 6, cachedVaultHits: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (input.endsWith("/api/orchestrate")) {
      return new Response(
        JSON.stringify({
          leader: "Primary",
          collaborators: ["Reviewer"],
          finalCode: "done",
          conversation: [{ sender: "Primary", role: "leader", content: "done" }],
          _rocky_logs: [{ provider: "SYSTEM", msg: "synthesized", type: "success" }],
          _rocky_breaker: { "openai:Primary": 0 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (input.endsWith("/api/models")) {
      return new Response(
        JSON.stringify({
          configured: [{ id: "primary-openai", name: "Primary OpenAI", provider: "openai" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    return new Response("Not Found", { status: 404 });
  });

  const config: RosetteGatewayConfig = {
    flavor: "vercel-gateway",
    baseUrl: "https://rosette.sednium.com/",
    bearerToken: "google-oauth-tok",
    scopedKey: "rk_scoped_123",
    keysHeader: JSON.stringify([{ provider: "openai", key: "sk-x", name: "Primary", model: "gpt-4o" }]),
    waterfall: true,
    opaqueGatewayState: {
      waterfallOrder: ["openai", "anthropic"],
      _rocky_rotation: { openai: 0 },
    },
  };

  const reply = await client.chat(config, {
    model: "gpt-4o",
    messages: [{ role: "user", content: "ping" }],
  });

  assert.equal(reply.content, "pong");
  assert.equal(reply.telemetry?.totalTokens, 14);
  assert.equal(calls[0]?.url, "https://rosette.sednium.com/api/chat");
  assert.equal(calls[0]?.headers.Authorization, "Bearer google-oauth-tok");
  assert.equal(calls[0]?.headers["x-rocky-scoped-key"], "rk_scoped_123");
  assert.ok(calls[0]?.headers["x-rocky-keys"]);
  assert.equal(calls[0]?.headers["x-rocky-waterfall"], JSON.stringify(["openai", "anthropic"]));

  const sentBody = JSON.parse(calls[0]!.body!) as Record<string, unknown>;
  assert.deepEqual((sentBody.config as Record<string, unknown>).rotationIndexes, { openai: 0 });
  assert.equal(reply.opaqueGatewayState?._rocky_cache_index !== undefined, true);
  assert.deepEqual(reply.opaqueGatewayState?._rocky_rotation, { openai: 1 });

  // Second request carries returned opaqueGatewayState forward
  await client.chat(config, {
    model: "gpt-4o",
    messages: [{ role: "user", content: "ping2" }],
    opaqueGatewayState: reply.opaqueGatewayState,
  });
  const secondBody = JSON.parse(calls[1]!.body!) as Record<string, unknown>;
  assert.deepEqual((secondBody.config as Record<string, unknown>).rotationIndexes, { openai: 1 });

  const orch = await client.orchestrate(config, {
    prompt: "build",
    models: ["gpt-4o"],
    opaqueGatewayState: reply.opaqueGatewayState,
  });
  assert.equal(calls[2]?.url, "https://rosette.sednium.com/api/orchestrate");
  assert.equal(orch.leader, "Primary");
  assert.equal(orch.finalOutput, "done");

  const models = await client.listModels(config);
  assert.equal(calls[3]?.url, "https://rosette.sednium.com/api/models");
  assert.equal(calls[3]?.method, "GET");
  assert.equal(models[0]?.id, "primary-openai");

  await client.listModels({ ...config, apiKey: "sk-prov" }, "openai");
  assert.equal(calls[4]?.method, "POST");
});

test("RosetteGatewayClient rosette-server targets /v1/chat/completions, /v1/runs, /v1/models", async () => {
  const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];

  const client = new RosetteGatewayClient(async (input, init) => {
    calls.push({
      url: input,
      method: init?.method ?? "GET",
      headers: (init?.headers ?? {}) as Record<string, string>,
    });

    if (input.endsWith("/v1/chat/completions")) {
      return new Response(
        JSON.stringify({
          id: "rs-1",
          model: "rosette-default",
          choices: [{ message: { role: "assistant", content: "hello from server" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 3, completion_tokens: 5, total_tokens: 8 },
        }),
        { status: 200 },
      );
    }

    if (input.endsWith("/v1/runs")) {
      return new Response(
        JSON.stringify({
          run_id: "run-99",
          winning_squad: "squad-alpha",
          text: "squad output",
        }),
        { status: 200 },
      );
    }

    if (input.endsWith("/v1/models")) {
      return new Response(
        JSON.stringify({
          object: "list",
          data: [{ id: "rosette-default", owned_by: "sednium" }],
        }),
        { status: 200 },
      );
    }

    return new Response("Not Found", { status: 404 });
  });

  const config: RosetteGatewayConfig = {
    flavor: "rosette-server",
    baseUrl: "http://127.0.0.1:8787",
    apiKey: "rs-secret",
    bearerToken: "rs-bearer",
  };

  const reply = await client.chat(config, {
    model: "rosette-default",
    messages: [{ role: "user", content: "hi" }],
  });
  assert.equal(reply.content, "hello from server");
  assert.equal(reply.telemetry?.totalTokens, 8);
  assert.equal(calls[0]?.url, "http://127.0.0.1:8787/v1/chat/completions");
  assert.equal(calls[0]?.headers.Authorization, "Bearer rs-bearer");
  assert.equal(calls[0]?.headers["x-api-key"], "rs-secret");

  const run = await client.orchestrate(config, { prompt: "run" });
  assert.equal(calls[1]?.url, "http://127.0.0.1:8787/v1/runs");
  assert.equal(run.runId, "run-99");
  assert.equal(run.finalOutput, "squad output");

  const models = await client.listModels(config);
  assert.equal(calls[2]?.url, "http://127.0.0.1:8787/v1/models");
  assert.equal(models[0]?.id, "rosette-default");
});
