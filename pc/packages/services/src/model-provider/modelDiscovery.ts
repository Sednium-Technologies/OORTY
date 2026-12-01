/* oxlint-disable eslint(max-lines) */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type ProviderModelApiType =
  | "anthropic-messages"
  | "openai-chat-completions"
  | "openai-responses";

export function getLocalAntigravityToken(): string | null {
  const envToken =
    (typeof process !== "undefined" && process?.env?.GEMINI_TOKEN) ||
    (typeof process !== "undefined" && process?.env?.ANTIGRAVITY_TOKEN) ||
    (typeof process !== "undefined" && process?.env?.GOOGLE_TOKEN) ||
    (typeof process !== "undefined" && process?.env?.GEMINI_API_KEY) ||
    (typeof process !== "undefined" && process?.env?.ANTIGRAVITY_API_KEY);
  if (typeof envToken === "string" && envToken.trim()) return envToken.trim();

  try {
    const home = typeof homedir === "function" ? homedir() : "";
    if (home) {
      const candidatePaths = [
        join(home, ".gemini", "jetski-standalone-oauth-token"),
        join(home, ".antigravity", "token.json"),
        join(home, ".antigravity", "oauth-token"),
      ];
      for (const filePath of candidatePaths) {
        if (existsSync(filePath)) {
          const raw = readFileSync(filePath, "utf-8");
          try {
            const parsed = JSON.parse(raw);
            const token =
              (typeof parsed.token === "object" &&
                parsed.token !== null &&
                typeof parsed.token.access_token === "string" &&
                parsed.token.access_token) ||
              (typeof parsed.token === "string" && parsed.token) ||
              (typeof parsed.access_token === "string" && parsed.access_token) ||
              (typeof parsed.apiKey === "string" && parsed.apiKey);
            if (token && typeof token === "string" && token.trim()) {
              return token.trim();
            }
          } catch {
            if (raw.trim()) return raw.trim();
          }
        }
      }
    }
  } catch {
    // Ignore error
  }
  return null;
}

export interface DiscoveredProviderModel {
  modelId: string;
  displayName: string;
  contextWindow?: number;
  maxOutputTokens?: number;
}

export interface ModelDiscoveryResult {
  source: "google" | "anthropic" | "openai-compatible" | "ollama" | "opencode-local";
  models: DiscoveredProviderModel[];
}

export interface ModelTokenLimits {
  contextWindow: number;
  maxOutputTokens: number;
}

export function inferModelTokenLimits(modelId: string): ModelTokenLimits {
  const id = modelId.toLowerCase();

  // GPT-6 & GPT-5 frontier models
  if (id.includes("gpt-6-astra") || id.includes("gpt-6")) {
    return { contextWindow: 1_050_000, maxOutputTokens: 128_000 };
  }
  if (id.includes("gpt-5.6") || id.includes("gpt-5.5")) {
    return { contextWindow: 400_000, maxOutputTokens: 128_000 };
  }
  if (id.includes("gpt-5.4") || id.includes("gpt-5.3") || id.includes("gpt-5")) {
    return { contextWindow: 400_000, maxOutputTokens: 128_000 };
  }

  // Claude Next-Gen & Fable models
  if (id.includes("claude-fable") || id.includes("fable")) {
    return { contextWindow: 500_000, maxOutputTokens: 128_000 };
  }
  if (id.includes("claude-opus-5") || id.includes("claude-opus-4")) {
    return { contextWindow: 500_000, maxOutputTokens: 128_000 };
  }
  if (id.includes("claude-sonnet-5") || id.includes("claude-sonnet-4")) {
    return { contextWindow: 400_000, maxOutputTokens: 64_000 };
  }
  if (id.includes("claude-haiku-4")) {
    return { contextWindow: 256_000, maxOutputTokens: 32_000 };
  }

  // xAI Grok-4 frontier models
  if (id.includes("grok-4.6") || id.includes("grok-4")) {
    return { contextWindow: 512_000, maxOutputTokens: 64_000 };
  }
  if (id.includes("grok-4.3")) {
    return { contextWindow: 256_000, maxOutputTokens: 32_000 };
  }

  // DeepSeek V4 frontier models
  if (id.includes("deepseek-v4")) {
    return { contextWindow: 256_000, maxOutputTokens: 64_000 };
  }

  // GLM-5 frontier models
  if (id.includes("glm-5")) {
    return { contextWindow: 256_000, maxOutputTokens: 64_000 };
  }

  // Kimi K3 & K2.7 models
  if (id.includes("kimi-k3") || id.includes("kimi-k2") || id.includes("k3")) {
    return { contextWindow: 256_000, maxOutputTokens: 32_000 };
  }

  // Qwen 3 frontier models
  if (id.includes("qwen3")) {
    return { contextWindow: 256_000, maxOutputTokens: 32_000 };
  }

  // Xiaomi MiMo models
  if (id.includes("mimo-v2")) {
    return { contextWindow: 256_000, maxOutputTokens: 32_000 };
  }

  // Claude models
  if (id.includes("claude-3-7") || id.includes("claude-3.7")) {
    return { contextWindow: 200_000, maxOutputTokens: 64_000 };
  }
  if (id.includes("claude-3-5-sonnet") || id.includes("claude-3.5-sonnet")) {
    return { contextWindow: 200_000, maxOutputTokens: 8_192 };
  }
  if (id.includes("claude-3-5-haiku") || id.includes("claude-3.5-haiku")) {
    return { contextWindow: 200_000, maxOutputTokens: 8_192 };
  }
  if (id.includes("claude-3-opus") || id.includes("claude-3.0-opus")) {
    return { contextWindow: 200_000, maxOutputTokens: 4_096 };
  }
  if (id.includes("claude")) {
    return { contextWindow: 200_000, maxOutputTokens: 8_192 };
  }

  // OpenAI reasoning & frontier models
  if (
    /^o[13](?:-mini|-preview)?(?:-[\d-]+)?$/i.test(id) ||
    id.includes("o1-") ||
    id.includes("o3-") ||
    id === "o1" ||
    id === "o3"
  ) {
    return { contextWindow: 200_000, maxOutputTokens: 100_000 };
  }
  if (id.includes("gpt-4o-mini")) {
    return { contextWindow: 128_000, maxOutputTokens: 16_384 };
  }
  if (id.includes("gpt-4o") || id.includes("gpt-4.5")) {
    return { contextWindow: 128_000, maxOutputTokens: 16_384 };
  }
  if (id.includes("gpt-4-turbo") || id.includes("gpt-4-32k")) {
    return { contextWindow: 128_000, maxOutputTokens: 4_096 };
  }
  if (id.includes("gpt-4")) {
    return { contextWindow: 128_000, maxOutputTokens: 8_192 };
  }

  // DeepSeek models
  if (id.includes("deepseek-reasoner") || id.includes("deepseek-r1") || id.includes("r1")) {
    return { contextWindow: 128_000, maxOutputTokens: 64_000 };
  }
  if (id.includes("deepseek-chat") || id.includes("deepseek-v3") || id.includes("deepseek")) {
    return { contextWindow: 128_000, maxOutputTokens: 8_192 };
  }

  // Gemini models
  if (id.includes("gemini-2.0-pro") || id.includes("gemini-2-pro")) {
    return { contextWindow: 2_097_152, maxOutputTokens: 65_536 };
  }
  if (id.includes("gemini-2.0") || id.includes("gemini-2.5") || id.includes("gemini-2")) {
    return { contextWindow: 1_048_576, maxOutputTokens: 65_536 };
  }
  if (id.includes("gemini-1.5-pro")) {
    return { contextWindow: 2_097_152, maxOutputTokens: 8_192 };
  }
  if (id.includes("gemini-1.5-flash")) {
    return { contextWindow: 1_048_576, maxOutputTokens: 8_192 };
  }
  if (id.includes("gemini")) {
    return { contextWindow: 1_048_576, maxOutputTokens: 8_192 };
  }

  // xAI Grok models
  if (id.includes("grok-2") || id.includes("grok")) {
    return { contextWindow: 131_072, maxOutputTokens: 8_192 };
  }

  // Qwen models
  if (id.includes("qwen-2.5") || id.includes("qwen2.5") || id.includes("qwen")) {
    return { contextWindow: 131_072, maxOutputTokens: 8_192 };
  }

  // Llama models
  if (
    id.includes("llama-3.3") ||
    id.includes("llama-3.1") ||
    id.includes("llama3.3") ||
    id.includes("llama3.1")
  ) {
    return { contextWindow: 128_000, maxOutputTokens: 8_192 };
  }
  if (id.includes("llama-3.2") || id.includes("llama3.2")) {
    return { contextWindow: 128_000, maxOutputTokens: 4_096 };
  }

  // Mistral models
  if (id.includes("mistral") || id.includes("codestral")) {
    return { contextWindow: 128_000, maxOutputTokens: 8_192 };
  }

  // GLM models
  if (id.includes("glm-5") || id.includes("glm-4")) {
    return { contextWindow: 128_000, maxOutputTokens: 8_192 };
  }

  // Default conservative fallback
  return { contextWindow: 128_000, maxOutputTokens: 8_192 };
}

export interface ModelDiscoveryRequest {
  providerId: string;
  apiType: ProviderModelApiType;
  baseUrl: string;
  apiKey?: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  templateId?: string;
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_MODELS = 1_000;
const DISCOVERY_TIMEOUT_MS = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeBaseUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("model discovery requires an HTTP(S) endpoint");
  }
  if (url.username || url.password) {
    throw new Error("model discovery endpoint must not contain credentials");
  }
  return url.toString().replace(/\/$/u, "");
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/$/u, "")}/${path.replace(/^\//u, "")}`;
}

async function readJson(response: Response): Promise<unknown> {
  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (contentLength > MAX_RESPONSE_BYTES) throw new Error("model discovery response is too large");
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
    throw new Error("model discovery response is too large");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("model discovery returned invalid JSON");
  }
}

function uniqueModels(models: DiscoveredProviderModel[]): DiscoveredProviderModel[] {
  const seen = new Set<string>();
  return models
    .filter((model) => {
      if (!model.modelId || seen.has(model.modelId)) return false;
      seen.add(model.modelId);
      return true;
    })
    .slice(0, MAX_MODELS);
}

function parseOpenAiModels(value: unknown): DiscoveredProviderModel[] {
  const root = isRecord(value) ? value : {};
  const data = Array.isArray(root.data) ? root.data : [];
  return data.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const modelId = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!modelId) return [];
    const displayName =
      typeof entry.display_name === "string" && entry.display_name.trim()
        ? entry.display_name.trim()
        : typeof entry.name === "string" && entry.name.trim()
          ? entry.name.trim()
          : modelId;
    const contextWindow =
      typeof entry.context_window === "number"
        ? entry.context_window
        : typeof entry.context_length === "number"
          ? entry.context_length
          : typeof entry.max_context_length === "number"
            ? entry.max_context_length
            : undefined;
    const maxOutputTokens =
      typeof entry.max_tokens === "number"
        ? entry.max_tokens
        : typeof entry.max_output_tokens === "number"
          ? entry.max_output_tokens
          : typeof entry.max_completion_tokens === "number"
            ? entry.max_completion_tokens
            : isRecord(entry.top_provider) &&
                typeof entry.top_provider.max_completion_tokens === "number"
              ? entry.top_provider.max_completion_tokens
              : isRecord(entry.per_request_limits) &&
                  typeof entry.per_request_limits.max_tokens === "number"
                ? entry.per_request_limits.max_tokens
                : undefined;
    const inferred = inferModelTokenLimits(modelId);
    return [
      {
        modelId,
        displayName,
        contextWindow: contextWindow ?? inferred.contextWindow,
        maxOutputTokens: maxOutputTokens ?? inferred.maxOutputTokens,
      },
    ];
  });
}

function parseGoogleModels(value: unknown): DiscoveredProviderModel[] {
  const root = isRecord(value) ? value : {};
  const models = Array.isArray(root.models) ? root.models : [];
  return models.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const methods = Array.isArray(entry.supportedGenerationMethods)
      ? entry.supportedGenerationMethods.filter(
          (method): method is string => typeof method === "string",
        )
      : undefined;
    if (methods && !methods.includes("generateContent")) return [];
    const rawName = typeof entry.name === "string" ? entry.name.trim() : "";
    const modelId = rawName.replace(/^models\//u, "");
    if (!modelId) return [];
    const displayName =
      typeof entry.displayName === "string" && entry.displayName.trim()
        ? entry.displayName.trim()
        : modelId;
    const inputTokenLimit =
      typeof entry.inputTokenLimit === "number" ? entry.inputTokenLimit : undefined;
    const outputTokenLimit =
      typeof entry.outputTokenLimit === "number" ? entry.outputTokenLimit : undefined;
    const inferred = inferModelTokenLimits(modelId);
    return [
      {
        modelId,
        displayName,
        contextWindow: inputTokenLimit ?? inferred.contextWindow,
        maxOutputTokens: outputTokenLimit ?? inferred.maxOutputTokens,
      },
    ];
  });
}

function parseOllamaModels(value: unknown): DiscoveredProviderModel[] {
  const root = isRecord(value) ? value : {};
  const models = Array.isArray(root.models) ? root.models : [];
  return models.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const modelId =
      typeof entry.name === "string"
        ? entry.name.trim()
        : typeof entry.model === "string"
          ? entry.model.trim()
          : "";
    if (!modelId) return [];
    const inferred = inferModelTokenLimits(modelId);
    return [
      {
        modelId,
        displayName: modelId,
        contextWindow: inferred.contextWindow,
        maxOutputTokens: inferred.maxOutputTokens,
      },
    ];
  });
}

function parseOpenCodeModels(value: unknown): DiscoveredProviderModel[] {
  let list: unknown[] = [];
  if (Array.isArray(value)) {
    list = value;
  } else if (isRecord(value)) {
    if (Array.isArray(value.data)) {
      list = value.data;
    } else if (Array.isArray(value.models)) {
      list = value.models;
    }
  }

  return list.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const modelId = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!modelId) return [];
    const displayName =
      typeof entry.name === "string" && entry.name.trim()
        ? entry.name.trim()
        : typeof entry.display_name === "string" && entry.display_name.trim()
          ? entry.display_name.trim()
          : modelId;

    let contextWindow: number | undefined;
    let maxOutputTokens: number | undefined;

    if (isRecord(entry.limit)) {
      if (typeof entry.limit.context === "number") {
        contextWindow = entry.limit.context;
      } else if (typeof entry.limit.contextTokens === "number") {
        contextWindow = entry.limit.contextTokens;
      }
      if (typeof entry.limit.output === "number") {
        maxOutputTokens = entry.limit.output;
      } else if (typeof entry.limit.outputTokens === "number") {
        maxOutputTokens = entry.limit.outputTokens;
      }
    }

    if (contextWindow === undefined && typeof entry.context_window === "number") {
      contextWindow = entry.context_window;
    }
    if (maxOutputTokens === undefined && typeof entry.max_tokens === "number") {
      maxOutputTokens = entry.max_tokens;
    }

    const inferred = inferModelTokenLimits(modelId);
    return [
      {
        modelId,
        displayName,
        contextWindow: contextWindow ?? inferred.contextWindow,
        maxOutputTokens: maxOutputTokens ?? inferred.maxOutputTokens,
      },
    ];
  });
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function authHeaders(
  apiType: ProviderModelApiType,
  apiKey: string | undefined,
): Record<string, string> {
  if (!apiKey) return {};
  if (apiType === "anthropic-messages") {
    return { "x-api-key": apiKey, "anthropic-version": "2023-06-01" };
  }
  return { Authorization: `Bearer ${apiKey}` };
}

export async function discoverProviderModels(
  request: ModelDiscoveryRequest,
): Promise<ModelDiscoveryResult> {
  const baseUrl = normalizeBaseUrl(request.baseUrl);
  const apiKey = request.apiKey?.trim() || undefined;
  const fetchImpl = request.fetchImpl ?? fetch;
  const isGoogle = /google|gemini/i.test(request.providerId);
  const isOllama = /ollama/i.test(request.providerId) || /:11434(?:\/|$)/u.test(baseUrl);
  const isOpenCode =
    /opencode/i.test(request.providerId) ||
    /opencode/i.test(request.apiType) ||
    request.templateId === "opencode-local" ||
    /:(?:4096|4097)(?:\/|$)/u.test(baseUrl) ||
    /opencode/i.test(baseUrl);
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...request.headers,
    ...authHeaders(request.apiType, apiKey),
  };

  if (isGoogle) {
    const googleHeaders: Record<string, string> = {
      Accept: "application/json",
      ...request.headers,
    };
    if (apiKey) {
      googleHeaders["x-goog-api-key"] = apiKey;
    } else {
      const token = getLocalAntigravityToken();
      if (token) {
        googleHeaders["Authorization"] = `Bearer ${token}`;
      }
    }
    const nativeBaseUrl = baseUrl.replace(/\/openai$/u, "");
    const url = new URL(joinUrl(nativeBaseUrl, "models"));
    try {
      const response = await fetchWithTimeout(fetchImpl, url.toString(), {
        method: "GET",
        headers: googleHeaders,
      });
      if (response.ok) {
        return { source: "google", models: uniqueModels(parseGoogleModels(await readJson(response))) };
      }
    } catch {
      // Fallback to OpenAI-compatible endpoint below
    }

    // Fallback: query /openai/models endpoint with standard Bearer authentication
    const openAiUrl = joinUrl(baseUrl, "models");
    const openAiHeaders: Record<string, string> = {
      Accept: "application/json",
      ...request.headers,
      ...authHeaders(request.apiType, apiKey),
    };
    const response = await fetchWithTimeout(fetchImpl, openAiUrl, {
      method: "GET",
      headers: openAiHeaders,
    });
    if (!response.ok) throw new Error(`Google model discovery failed with status ${response.status}`);
    return { source: "google", models: uniqueModels(parseOpenAiModels(await readJson(response))) };
  }

  if (isOllama && !baseUrl.endsWith("/v1")) {
    const response = await fetchWithTimeout(fetchImpl, joinUrl(baseUrl, "api/tags"), {
      method: "GET",
      headers,
    });
    if (!response.ok) throw new Error("model discovery failed");
    return { source: "ollama", models: uniqueModels(parseOllamaModels(await readJson(response))) };
  }

  if (isOpenCode) {
    try {
      const response = await fetchWithTimeout(fetchImpl, joinUrl(baseUrl, "api/model"), {
        method: "GET",
        headers,
      });
      if (response.ok) {
        return {
          source: "opencode-local",
          models: uniqueModels(parseOpenCodeModels(await readJson(response))),
        };
      }
    } catch {
      // Fallback to standard /models on 404 or network failure
    }

    const fallbackResponse = await fetchWithTimeout(fetchImpl, joinUrl(baseUrl, "models"), {
      method: "GET",
      headers,
    });
    if (!fallbackResponse.ok) throw new Error("model discovery failed");
    return {
      source: "opencode-local",
      models: uniqueModels(parseOpenAiModels(await readJson(fallbackResponse))),
    };
  }

  const response = await fetchWithTimeout(fetchImpl, joinUrl(baseUrl, "models"), {
    method: "GET",
    headers,
  });
  if (!response.ok) throw new Error("model discovery failed");
  const models = parseOpenAiModels(await readJson(response));
  return {
    source: request.apiType === "anthropic-messages" ? "anthropic" : "openai-compatible",
    models: uniqueModels(models),
  };
}
