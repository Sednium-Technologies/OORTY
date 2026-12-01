import assert from "node:assert/strict";
import test from "node:test";
import type { ProviderSettingsFacade } from "@oorty/provider";
import { createProviderSettingsService } from "../src/model-provider/providerFacadeServices.js";

function createMockProviderSettingsFacade(): ProviderSettingsFacade {
  return {
    getView() {
      return { providers: [], revision: 1 } as any;
    },
    onDidChange() {
      return () => {};
    },
    refresh: async () => ({ providers: [], revision: 1 } as any),
    createPersonalProvider: async () => ({ providers: [], revision: 1 } as any),
    savePersonalProviderOverlay: async () => ({ providers: [], revision: 1 } as any),
    deletePersonalProvider: async () => ({ providers: [], revision: 1 } as any),
    reorderPersonalProviders: async () => ({ providers: [], revision: 1 } as any),
    resolveModelConfig(input) {
      return {
        inheritedConfig: {
          enabled: true,
          properties: {
            contextWindow: 200_000,
            inputFormat: { supportsText: true },
            outputFormat: { supportsText: true },
            supportsToolCall: true,
          },
          optionSpecs: {
            maxOutputTokens: { max: 32_000 },
          },
        },
        effectiveConfig: {
          enabled: true,
          properties: {
            contextWindow: 200_000,
            inputFormat: { supportsText: true },
            outputFormat: { supportsText: true },
            supportsToolCall: true,
          },
          optionSpecs: {
            maxOutputTokens: { max: 32_000 },
          },
        },
        issues: [],
      } as any;
    },
  } as any;
}

test("resolveModelConfig accurately overrides generic 200k/32k limits for modern frontier models", async () => {
  const facade = createMockProviderSettingsFacade();
  const service = createProviderSettingsService(facade);

  // GPT-4o: 128k context, 16k output
  const gpt4oRes = await service.resolveModelConfig({
    providerId: "openai",
    modelId: "gpt-4o",
  });
  assert.equal(gpt4oRes.inheritedConfig.properties?.contextWindow, 128_000);
  assert.equal(gpt4oRes.inheritedConfig.optionSpecs?.maxOutputTokens?.max, 16_384);
  assert.equal(gpt4oRes.effectiveConfig.properties?.contextWindow, 128_000);
  assert.equal(gpt4oRes.effectiveConfig.optionSpecs?.maxOutputTokens?.max, 16_384);

  // Gemini 2.0 Flash: 1M context, 64k output
  const geminiRes = await service.resolveModelConfig({
    providerId: "google",
    modelId: "gemini-2.0-flash",
  });
  assert.equal(geminiRes.inheritedConfig.properties?.contextWindow, 1_048_576);
  assert.equal(geminiRes.inheritedConfig.optionSpecs?.maxOutputTokens?.max, 65_536);

  // DeepSeek Chat: 128k context, 8k output
  const deepseekRes = await service.resolveModelConfig({
    providerId: "deepseek",
    modelId: "deepseek-chat",
  });
  assert.equal(deepseekRes.inheritedConfig.properties?.contextWindow, 128_000);
  assert.equal(deepseekRes.inheritedConfig.optionSpecs?.maxOutputTokens?.max, 8_192);

  // Claude 3.7 Sonnet: 200k context, 64k output
  const claudeRes = await service.resolveModelConfig({
    providerId: "anthropic",
    modelId: "claude-3-7-sonnet",
  });
  assert.equal(claudeRes.inheritedConfig.properties?.contextWindow, 200_000);
  assert.equal(claudeRes.inheritedConfig.optionSpecs?.maxOutputTokens?.max, 64_000);

  // o1 / o3-mini: 200k context, 100k output
  const o3Res = await service.resolveModelConfig({
    providerId: "openai",
    modelId: "o3-mini",
  });
  assert.equal(o3Res.inheritedConfig.properties?.contextWindow, 200_000);
  assert.equal(o3Res.inheritedConfig.optionSpecs?.maxOutputTokens?.max, 100_000);

  // GPT-6 Astra: 1.05M context, 128k output
  const gpt6Res = await service.resolveModelConfig({
    providerId: "openai",
    modelId: "gpt-6-astra",
  });
  assert.equal(gpt6Res.inheritedConfig.properties?.contextWindow, 1_050_000);
  assert.equal(gpt6Res.inheritedConfig.optionSpecs?.maxOutputTokens?.max, 128_000);

  // GPT-5.6 Luna: 400k context, 128k output
  const gpt56Res = await service.resolveModelConfig({
    providerId: "openai",
    modelId: "gpt-5.6-luna",
  });
  assert.equal(gpt56Res.inheritedConfig.properties?.contextWindow, 400_000);
  assert.equal(gpt56Res.inheritedConfig.optionSpecs?.maxOutputTokens?.max, 128_000);

  // Grok 4.6: 512k context, 64k output
  const grok46Res = await service.resolveModelConfig({
    providerId: "xai",
    modelId: "grok-4.6",
  });
  assert.equal(grok46Res.inheritedConfig.properties?.contextWindow, 512_000);
  assert.equal(grok46Res.inheritedConfig.optionSpecs?.maxOutputTokens?.max, 64_000);

  // Claude Fable 5.1: 500k context, 128k output
  const fableRes = await service.resolveModelConfig({
    providerId: "anthropic",
    modelId: "claude-fable-5-1",
  });
  assert.equal(fableRes.inheritedConfig.properties?.contextWindow, 500_000);
  assert.equal(fableRes.inheritedConfig.optionSpecs?.maxOutputTokens?.max, 128_000);

  // DeepSeek V4 Pro: 256k context, 64k output
  const deepseekV4Res = await service.resolveModelConfig({
    providerId: "deepseek",
    modelId: "deepseek-v4-pro",
  });
  assert.equal(deepseekV4Res.inheritedConfig.properties?.contextWindow, 256_000);
  assert.equal(deepseekV4Res.inheritedConfig.optionSpecs?.maxOutputTokens?.max, 64_000);
});
