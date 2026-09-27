export type ProviderModelApiType =
  | "anthropic-messages"
  | "openai-chat-completions"
  | "openai-responses";

export interface DiscoveredProviderModel {
  modelId: string;
  displayName: string;
}

export interface ModelDiscoveryResult {
  source: "google" | "anthropic" | "openai-compatible" | "ollama";
  models: DiscoveredProviderModel[];
}

export interface ModelDiscoveryRequest {
  providerId: string;
  apiType: ProviderModelApiType;
  baseUrl: string;
  apiKey?: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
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
    return [{ modelId, displayName }];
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
    return [{ modelId, displayName }];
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
    return modelId ? [{ modelId, displayName: modelId }] : [];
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
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...request.headers,
    ...authHeaders(request.apiType, apiKey),
  };

  if (isGoogle) {
    const nativeBaseUrl = baseUrl.replace(/\/openai$/u, "");
    const url = new URL(joinUrl(nativeBaseUrl, "models"));
    if (apiKey) headers["x-goog-api-key"] = apiKey;
    const response = await fetchWithTimeout(fetchImpl, url.toString(), { method: "GET", headers });
    if (!response.ok) throw new Error("model discovery failed");
    return { source: "google", models: uniqueModels(parseGoogleModels(await readJson(response))) };
  }

  if (isOllama && !baseUrl.endsWith("/v1")) {
    const response = await fetchWithTimeout(fetchImpl, joinUrl(baseUrl, "api/tags"), {
      method: "GET",
      headers,
    });
    if (!response.ok) throw new Error("model discovery failed");
    return { source: "ollama", models: uniqueModels(parseOllamaModels(await readJson(response))) };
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
