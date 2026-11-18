import assert from "node:assert/strict";
import test from "node:test";
import { createGoogleAntigravityBridge } from "./antigravityBridge.js";

test("does not expose token fragments and reports offline credentials as unauthenticated", async () => {
  const bridge = createGoogleAntigravityBridge({
    homeDir: "/empty-home",
    env: {},
    fetchImpl: async () => {
      throw new Error("network down");
    },
  });
  bridge.setApiKey("super-secret-token");

  const status = await bridge.getStatus();
  assert.equal(status.authenticated, false);
  assert.equal(Object.hasOwn(status, "tokenSnippet"), false);
  assert.equal(JSON.stringify(status).includes("super-secret-token"), false);
  assert.equal(status.error, "network down");
});

test("only reports authentication after a successful model response and filters non-generative models", async () => {
  const bridge = createGoogleAntigravityBridge({
    homeDir: "/empty-home",
    env: {},
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          models: [
            {
              name: "models/gemini-live",
              displayName: "Gemini Live",
              supportedGenerationMethods: ["generateContent"],
            },
            { name: "models/embed-only", supportedGenerationMethods: ["embedContent"] },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  });
  bridge.setApiKey("super-secret-token");

  const status = await bridge.getStatus();
  assert.equal(status.authenticated, true);
  assert.equal(status.models.length, 1);
  assert.equal(status.models[0]?.id, "gemini-live");
  assert.equal(Object.hasOwn(status, "tokenSnippet"), false);
});
