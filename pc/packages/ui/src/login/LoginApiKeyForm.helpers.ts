import {
  BUILTIN_PROVIDER_TEMPLATE_IDS,
  type AppSettings,
  type Locale,
  type ProviderFamilyDomain,
} from "@oorty/shared";
import type { ModelSelectionView } from "@oorty/services";
import { encodeCustomModelValue } from "@/lib/oortyCustomModelValue.js";

export type ApiKeyProviderChoice =
  | "openai"
  | "anthropic"
  | "google-gemini"
  | "groq"
  | "openrouter"
  | "commandcode"
  | "deepseek"
  | "ollama-local"
  | "lmstudio-local"
  | "local-native"
  | "zai"
  | "bigmodel";

export function resolveLoginApiKeyDefaultProvider(_locale: Locale): ApiKeyProviderChoice {
  return "openai";
}

export function resolveLoginApiKeyTemplateId(choice: ApiKeyProviderChoice): string {
  switch (choice) {
    case "openai":
      return "openai";
    case "anthropic":
      return "anthropic";
    case "google-gemini":
      return "google-gemini";
    case "groq":
      return "groq";
    case "openrouter":
      return "openrouter";
    case "commandcode":
      return "commandcode";
    case "deepseek":
      return "deepseek";
    case "ollama-local":
      return "ollama-local";
    case "lmstudio-local":
      return "lmstudio-local";
    case "local-native":
      return "local-native";
    case "zai":
      return BUILTIN_PROVIDER_TEMPLATE_IDS.zai;
    case "bigmodel":
      return BUILTIN_PROVIDER_TEMPLATE_IDS.bigmodel;
  }
}

export function resolveLoginApiKeyProviderLabel(choice: ApiKeyProviderChoice): string {
  switch (choice) {
    case "openai":
      return "OpenAI";
    case "anthropic":
      return "Anthropic (Claude)";
    case "google-gemini":
      return "Google Gemini";
    case "groq":
      return "Groq";
    case "openrouter":
      return "OpenRouter";
    case "commandcode":
      return "Command Code";
    case "deepseek":
      return "DeepSeek";
    case "ollama-local":
      return "Ollama (Local)";
    case "lmstudio-local":
      return "LM Studio (Local)";
    case "local-native":
      return "Local Native (LiteRT/GGUF)";
    case "zai":
      return "Z.ai";
    case "bigmodel":
      return "BigModel";
  }
}

function resolveLoginApiKeyProviderFamilyDomain(
  choice: ApiKeyProviderChoice,
): ProviderFamilyDomain {
  return choice === "bigmodel" ? "bigmodel" : "zai";
}

export function buildLoginApiKeySkipSettings(
  choice: ApiKeyProviderChoice,
  now: number,
): Pick<
  AppSettings,
  "providerFamilyDomain" | "providerFamilyDomainUpdatedAt" | "providerFamilyDomainMigrated"
> {
  return {
    providerFamilyDomain: resolveLoginApiKeyProviderFamilyDomain(choice),
    providerFamilyDomainUpdatedAt: now,
    providerFamilyDomainMigrated: true,
  };
}

export function shouldShowLoginApiKeyLink(
  apiKeyValue: string,
  apiKeyUrl: string | undefined,
): boolean {
  return Boolean(apiKeyUrl) && apiKeyValue.trim().length === 0;
}

export function buildLoginApiKeyDefaultModelPreferenceFromSelection(
  view: ModelSelectionView,
  providerId: string,
): string | null {
  const firstModel = view.providers.find((provider) => provider.providerId === providerId)
    ?.models[0]?.modelId;
  return firstModel ? encodeCustomModelValue(providerId, firstModel) : null;
}
