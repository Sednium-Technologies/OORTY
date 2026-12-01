import assert from "node:assert/strict";
import test from "node:test";
import type { OortyPluginMarketplaceSummary } from "@oorty/shared";
import {
  classifyMarketplaceRefreshFailure,
  findUnreachableMarketplace,
  isMarketplaceCatalogUnreachable,
} from "../src/settings/pluginStoreRefreshFailure.js";

test("classifyMarketplaceRefreshFailure correctly classifies unreachable network errors", () => {
  assert.equal(
    classifyMarketplaceRefreshFailure({
      code: "plugin_marketplace_fetch_failed",
      failedAt: new Date().toISOString(),
      message: "fetch failed",
    }),
    "unreachable",
  );

  assert.equal(
    classifyMarketplaceRefreshFailure({
      code: "plugin_marketplace_fetch_failed",
      failedAt: new Date().toISOString(),
      message: "getaddrinfo ENOTFOUND cdn-oorty.z.ai",
    }),
    "unreachable",
  );

  assert.equal(
    classifyMarketplaceRefreshFailure({
      code: "plugin_marketplace_fetch_failed",
      failedAt: new Date().toISOString(),
      message: "connect ECONNREFUSED 127.0.0.1:443",
    }),
    "unreachable",
  );
});

test("classifyMarketplaceRefreshFailure classifies http and invalid failures", () => {
  assert.equal(
    classifyMarketplaceRefreshFailure({
      code: "plugin_marketplace_fetch_failed",
      failedAt: new Date().toISOString(),
      message: "Failed to fetch marketplace: HTTP 404 Not Found",
    }),
    "http",
  );

  assert.equal(
    classifyMarketplaceRefreshFailure({
      code: "plugin_marketplace_invalid",
      failedAt: new Date().toISOString(),
      message: "Manifest schema error",
    }),
    "invalid",
  );

  assert.equal(classifyMarketplaceRefreshFailure(undefined), "unknown");
});

test("isMarketplaceCatalogUnreachable returns true for unreachable and unknown errors", () => {
  assert.equal(
    isMarketplaceCatalogUnreachable({
      code: "plugin_marketplace_fetch_failed",
      failedAt: new Date().toISOString(),
      message: "fetch failed",
    }),
    true,
  );

  assert.equal(
    isMarketplaceCatalogUnreachable({
      code: "plugin_marketplace_invalid",
      failedAt: new Date().toISOString(),
      message: "Invalid JSON format",
    }),
    false,
  );
});

test("findUnreachableMarketplace returns the first unreachable marketplace summary", () => {
  const m1: OortyPluginMarketplaceSummary = {
    id: "m1",
    name: "Marketplace 1",
    source: "https://example.com/1",
    pluginCount: 5,
  };
  const m2: OortyPluginMarketplaceSummary = {
    id: "m2",
    name: "Marketplace 2",
    source: "https://example.com/2",
    pluginCount: 0,
    refreshFailure: {
      code: "plugin_marketplace_fetch_failed",
      failedAt: new Date().toISOString(),
      message: "fetch failed",
    },
  };
  const m3: OortyPluginMarketplaceSummary = {
    id: "m3",
    name: "Marketplace 3",
    source: "https://example.com/3",
    pluginCount: 0,
    refreshFailure: {
      code: "plugin_marketplace_invalid",
      failedAt: new Date().toISOString(),
      message: "Invalid syntax",
    },
  };

  assert.equal(findUnreachableMarketplace([m1, m3]), undefined);
  const found = findUnreachableMarketplace([m1, m2, m3]);
  assert.equal(found?.id, "m2");
});
