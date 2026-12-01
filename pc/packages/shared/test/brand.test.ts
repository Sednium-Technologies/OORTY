import assert from "node:assert/strict";
import test from "node:test";
import {
  SEDNIUM_BRAND,
  buildGitHubIssueUrl,
  formatOortyDeepLink,
  parseOortyDeepLink,
} from "../src/brand.js";

test("parseOortyDeepLink accepts oorty:// and silently accepts legacy zcode://", () => {
  const primary = parseOortyDeepLink("oorty://share/import?code=abc_123");
  assert.ok(primary);
  assert.equal(primary.scheme, "oorty");
  assert.equal(primary.isLegacyScheme, false);
  assert.equal(primary.route, "share/import");
  assert.deepEqual(primary.params, { code: "abc_123" });

  const legacy = parseOortyDeepLink("  zcode://oauth/callback?state=s1&code=c2  ");
  assert.ok(legacy);
  assert.equal(legacy.scheme, "zcode");
  assert.equal(legacy.isLegacyScheme, true);
  assert.equal(legacy.route, "oauth/callback");
  assert.deepEqual(legacy.params, { state: "s1", code: "c2" });

  assert.equal(parseOortyDeepLink("https://oorty.sednium.com/share"), null);
  assert.equal(parseOortyDeepLink(""), null);
  assert.equal(parseOortyDeepLink("not a url"), null);
});

test("formatOortyDeepLink always emits oorty:// scheme", () => {
  assert.equal(
    formatOortyDeepLink("/share/import/", { code: "share-42", ignored: undefined }),
    "oorty://share/import?code=share-42",
  );
  assert.equal(
    formatOortyDeepLink("workspace/open", { path: "/tmp/my repo" }),
    "oorty://workspace/open?path=%2Ftmp%2Fmy+repo",
  );
});

test("buildGitHubIssueUrl redacts secrets across title, body, and diagnostics", () => {
  const secrets = [
    "sk-proj-1234567890abcdef",
    "ghp_1234567890abcdefghij",
    "github_pat_1234567890abcdef",
    "AIzaSyDummyKey12345678901234",
    "xoxb-1234567890-abcdef",
    "Bearer super-secret-jwt-token",
    "my_secret_value_123",
    "/Users/alice/private/repo",
  ];

  const issueUrl = buildGitHubIssueUrl({
    title: `Crash with ${secrets[0]}`,
    body: `Token: ${secrets[1]} and apiKey=${secrets[6]} at ${secrets[7]}`,
    diagnostics: `auth="${secrets[5]}"\npat=${secrets[2]}\ngoogle=${secrets[3]}\nslack=${secrets[4]}`,
    labels: ["bug"],
  });

  const parsed = new URL(issueUrl);
  assert.equal(parsed.origin, "https://github.com");
  assert.equal(parsed.pathname, `/${SEDNIUM_BRAND.defaultGitHubRepo}/issues/new`);
  assert.equal(parsed.searchParams.get("labels"), "bug");

  const title = parsed.searchParams.get("title") ?? "";
  const body = parsed.searchParams.get("body") ?? "";
  for (const secret of secrets) {
    assert.equal(issueUrl.includes(secret), false, `URL leaked secret: ${secret}`);
    assert.equal(title.includes(secret), false, `Title leaked secret: ${secret}`);
    assert.equal(body.includes(secret), false, `Body leaked secret: ${secret}`);
  }
  assert.match(title, /sk-\[REDACTED\]/);
  assert.match(body, /\[REDACTED_GITHUB_TOKEN\]/);
  assert.match(body, /\[REDACTED_API_KEY\]/);
  assert.match(body, /\[REDACTED_TOKEN\]/);
  assert.match(body, /Bearer \[REDACTED\]/);
  assert.match(body, /at \[REDACTED\]/);
});
