import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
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

test("correctly parses nested token structure in jetski-standalone-oauth-token", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "oorty-test-"));
  try {
    const geminiDir = join(tempDir, ".gemini");
    mkdirSync(geminiDir, { recursive: true });
    const tokenFile = join(geminiDir, "jetski-standalone-oauth-token");
    writeFileSync(
      tokenFile,
      JSON.stringify({
        token: {
          access_token: "ya29.mock-nested-token",
          token_type: "Bearer",
          refresh_token: "mock-refresh-token",
          expiry: new Date(Date.now() + 3600 * 1000).toISOString(),
        },
        auth_method: "consumer",
        email: "developer@example.com",
        name: "Test Developer",
      }),
    );

    let capturedAuthHeader: string | null = null;
    const bridge = createGoogleAntigravityBridge({
      homeDir: tempDir,
      env: {},
      fetchImpl: async (url, init) => {
        capturedAuthHeader = (init?.headers as Record<string, string>)?.Authorization ?? null;
        return new Response(
          JSON.stringify({
            models: [
              {
                name: "models/gemini-2.5-flash",
                displayName: "Gemini 2.5 Flash",
                supportedGenerationMethods: ["generateContent"],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });

    const status = await bridge.getStatus();
    assert.equal(status.authenticated, true);
    assert.equal(status.source, "local-gemini");
    assert.equal(status.userEmail, "developer@example.com");
    assert.equal(status.userName, "Test Developer");
    assert.equal(capturedAuthHeader, "Bearer ya29.mock-nested-token");
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("performs OAuth 2.0 PKCE loopback login and persists token", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "oorty-test-oauth-"));
  try {
    const bridge = createGoogleAntigravityBridge({
      homeDir: tempDir,
      env: {},
      openExternal: async (authUrl: string) => {
        // Simulate browser visiting the authUrl and redirecting to the local callback
        const url = new URL(authUrl);
        const redirectUri = url.searchParams.get("redirect_uri");
        const state = url.searchParams.get("state");
        assert.ok(redirectUri);
        assert.ok(state);

        // Make HTTP GET to the loopback server with mock code & state
        const callbackUrl = `${redirectUri}?code=mock_auth_code&state=${state}`;
        const res = await fetch(callbackUrl);
        assert.equal(res.status, 200);
      },
      fetchImpl: async (input, init) => {
        const urlStr = input.toString();
        if (urlStr.includes("oauth2.googleapis.com/token")) {
          // Token exchange mock
          return new Response(
            JSON.stringify({
              access_token: "ya29.newly-exchanged-token",
              token_type: "Bearer",
              refresh_token: "mock-new-refresh-token",
              expires_in: 3600,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (urlStr.includes("openidconnect.googleapis.com/v1/userinfo")) {
          return new Response(
            JSON.stringify({
              email: "authenticated.user@google.com",
              name: "Google Antigravity User",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (urlStr.includes("generativelanguage.googleapis.com/v1beta/models")) {
          return new Response(
            JSON.stringify({
              models: [
                {
                  name: "models/gemini-2.5-pro",
                  displayName: "Gemini 2.5 Pro",
                  supportedGenerationMethods: ["generateContent"],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected request to: ${urlStr}`);
      },
    });

    const status = await bridge.loginWithGoogle();
    assert.equal(status.authenticated, true);
    assert.equal(status.userEmail, "authenticated.user@google.com");
    assert.equal(status.userName, "Google Antigravity User");
    assert.equal(status.models.length, 1);
    assert.equal(status.models[0]?.id, "gemini-2.5-pro");

    // Verify token was saved to ~/.gemini/jetski-standalone-oauth-token
    const savedTokenPath = join(tempDir, ".gemini", "jetski-standalone-oauth-token");
    assert.ok(existsSync(savedTokenPath));

    // Test logout
    const logoutStatus = await bridge.logout();
    assert.equal(logoutStatus.authenticated, false);
    assert.equal(logoutStatus.models.length, 0);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
