import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(__dirname, "..");
const iconsDir = path.join(uiDir, "src/assets/provider-icons");

test("provider-icons: all 7 official logos exist and are valid SVGs", () => {
  const targetLogos = [
    "model-provider-ollama.svg",
    "model-provider-lmstudio.svg",
    "model-provider-local-native.svg",
    "model-provider-gemini.svg",
    "model-provider-groq.svg",
    "model-provider-nvidia.svg",
    "model-provider-commandcode.svg",
  ];

  for (const filename of targetLogos) {
    const fullPath = path.join(iconsDir, filename);
    assert.equal(fs.existsSync(fullPath), true, `${filename} must exist`);
    const content = fs.readFileSync(fullPath, "utf-8").trim();
    assert.ok(content.startsWith("<svg"), `${filename} must be valid SVG`);
    assert.ok(content.endsWith("</svg>"), `${filename} must close SVG tag`);
    assert.ok(content.length > 100, `${filename} content is non-empty`);
  }
});

test("model-provider-logo-sources.json registers all 7 target providers", () => {
  const sourcesPath = path.join(iconsDir, "model-provider-logo-sources.json");
  const sources = JSON.parse(fs.readFileSync(sourcesPath, "utf-8"));
  const expectedFiles = [
    "model-provider-ollama.svg",
    "model-provider-lmstudio.svg",
    "model-provider-local-native.svg",
    "model-provider-gemini.svg",
    "model-provider-groq.svg",
    "model-provider-nvidia.svg",
    "model-provider-commandcode.svg",
  ];

  for (const file of expectedFiles) {
    const entry = sources.logos.find((item: { file: string }) => item.file === file);
    assert.ok(entry, `Entry for ${file} must exist in model-provider-logo-sources.json`);
    assert.ok(entry.brand, `Brand name must be defined for ${file}`);
    assert.ok(entry.sourceUrl, `Source URL must be defined for ${file}`);
    assert.ok(entry.normalization, `Normalization description must be defined for ${file}`);
  }
});

test("ProviderLogo.tsx: imports and registers all 7 provider keys in BUILTIN_PROVIDER_LOGO_ASSETS without Lucide fallbacks", () => {
  const providerLogoPath = path.join(uiDir, "src/settings/model-provider-section/ProviderLogo.tsx");
  const content = fs.readFileSync(providerLogoPath, "utf-8");

  const expectedKeys = [
    "ollama",
    "lmstudio",
    "local-native",
    "gemini",
    "groq",
    "nvidia",
    "commandcode",
  ];

  for (const key of expectedKeys) {
    assert.ok(
      content.includes(`"${key}":`) || content.includes(`${key}:`),
      `BUILTIN_PROVIDER_LOGO_ASSETS must contain key ${key}`,
    );
  }

  // Ensure Lucide icon fallbacks were removed from switch
  assert.ok(!content.includes("ServerIcon"), "ServerIcon should not be in ProviderLogo");
  assert.ok(!content.includes("HardDriveIcon"), "HardDriveIcon should not be in ProviderLogo");
  assert.ok(!content.includes("ZapIcon"), "ZapIcon should not be in ProviderLogo");
  assert.ok(!content.includes("TerminalIcon"), "TerminalIcon should not be in ProviderLogo");
  assert.ok(!content.includes("SparklesIcon"), "SparklesIcon should not be in ProviderLogo");
});

test("LoginApiKeyForm.tsx: uses ProviderLogo with builtin keys instead of placeholder Lucide icons", () => {
  const formPath = path.join(uiDir, "src/login/LoginApiKeyForm.tsx");
  const content = fs.readFileSync(formPath, "utf-8");

  const expectedProviderKeys = [
    "openai",
    "anthropic",
    "gemini",
    "groq",
    "openrouter",
    "commandcode",
    "deepseek",
    "ollama",
    "lmstudio",
    "local-native",
  ];

  for (const key of expectedProviderKeys) {
    assert.ok(
      content.includes(`key: "${key}"`),
      `LoginApiKeyForm must contain ProviderLogo with key "${key}"`,
    );
  }

  // Confirm Lucide icons are no longer present
  assert.ok(!content.includes("ServerIcon"), "ServerIcon should not be in LoginApiKeyForm");
  assert.ok(!content.includes("HardDriveIcon"), "HardDriveIcon should not be in LoginApiKeyForm");
  assert.ok(!content.includes("ZapIcon"), "ZapIcon should not be in LoginApiKeyForm");
  assert.ok(!content.includes("TerminalIcon"), "TerminalIcon should not be in LoginApiKeyForm");
  assert.ok(!content.includes("SparklesIcon"), "SparklesIcon should not be in LoginApiKeyForm");
});
