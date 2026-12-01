import type {
  RosetteChatRequest,
  RosetteGatewayConfig,
  RosetteReply,
  RosetteRunTelemetry,
} from "@oorty/shared";

export interface RosetteOrchestrateRequest {
  prompt: string;
  models?: string[];
  history?: Array<{ role?: string; content?: string; sender?: string }>;
  ghostMode?: boolean;
  opaqueGatewayState?: Record<string, unknown>;
}

export interface RosetteOrchestrateResult {
  runId?: string;
  leader?: string;
  collaborators: string[];
  finalOutput: string;
  conversation: unknown[];
  opaqueGatewayState?: Record<string, unknown>;
  telemetry?: RosetteRunTelemetry;
}

export interface RosetteModelEntry {
  id: string;
  name?: string;
  provider?: string;
  ownedBy?: string;
}

export type RosetteFetchFn = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

const ROCKY_STATE_KEYS = [
  "_rocky_telemetry",
  "_rocky_logs",
  "_rocky_rotation",
  "_rocky_breaker",
  "_rocky_rpm",
  "_rocky_cache",
  "_rocky_cache_index",
  "_rocky_context",
] as const;

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeOpaqueState(
  configState?: Record<string, unknown>,
  requestState?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!configState && !requestState) return undefined;
  const merged: Record<string, unknown> = {
    ...configState,
    ...requestState,
  };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function resolveWaterfallHeader(config: RosetteGatewayConfig): string | undefined {
  const state = config.opaqueGatewayState;
  if (state) {
    if (Array.isArray(state.waterfallOrder)) {
      return JSON.stringify(state.waterfallOrder);
    }
    const raw = state["x-rocky-waterfall"];
    if (typeof raw === "string" && raw.trim()) {
      return raw;
    }
    if (raw !== undefined) {
      return JSON.stringify(raw);
    }
  }
  if (config.waterfall !== undefined) {
    return config.waterfall ? "true" : "false";
  }
  return undefined;
}

function buildHeaders(config: RosetteGatewayConfig): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  const bearer =
    config.bearerToken?.trim() ||
    (config.flavor === "rosette-server" ? config.apiKey?.trim() : undefined);
  if (bearer) {
    headers.Authorization = `Bearer ${bearer}`;
  }

  if (config.flavor === "vercel-gateway") {
    if (config.scopedKey?.trim()) {
      headers["x-rocky-scoped-key"] = config.scopedKey.trim();
    }
    if (config.keysHeader?.trim()) {
      headers["x-rocky-keys"] = config.keysHeader.trim();
    }
    const wf = resolveWaterfallHeader(config);
    if (wf !== undefined) {
      headers["x-rocky-waterfall"] = wf;
    }
  } else {
    if (config.apiKey?.trim()) {
      headers["x-api-key"] = config.apiKey.trim();
    }
    if (config.scopedKey?.trim()) {
      headers["x-rocky-scoped-key"] = config.scopedKey.trim();
    }
  }

  return headers;
}

function extractRockyState(payload: Record<string, unknown>): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  for (const key of ROCKY_STATE_KEYS) {
    if (key in payload && payload[key] !== undefined) {
      out[key] = payload[key];
    }
  }
  for (const [key, value] of Object.entries(payload)) {
    if (key.startsWith("_rocky_") && value !== undefined && !(key in out)) {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function extractTelemetry(
  payload: Record<string, unknown>,
  latencyMs: number,
): RosetteRunTelemetry {
  const usage = isRecord(payload.usage) ? payload.usage : undefined;
  const rockyTel = isRecord(payload._rocky_telemetry) ? payload._rocky_telemetry : undefined;
  const rockyCache = isRecord(payload._rocky_cache) ? payload._rocky_cache : undefined;
  const breakerRaw = payload._rocky_breaker ?? payload.breaker_snapshot;

  const num = (v: unknown): number | undefined =>
    typeof v === "number" && Number.isFinite(v) ? v : undefined;
  const str = (v: unknown): string | undefined =>
    typeof v === "string" && v.length > 0 ? v : undefined;

  return {
    provider: str(rockyTel?.provider),
    model: str(rockyTel?.model) ?? str(payload.model),
    latencyMs,
    promptTokens: num(usage?.prompt_tokens ?? usage?.input_tokens),
    completionTokens: num(usage?.completion_tokens ?? usage?.output_tokens),
    totalTokens: num(usage?.total_tokens) ?? num(rockyTel?.tokens),
    breakerState: breakerRaw !== undefined ? JSON.stringify(breakerRaw) : undefined,
    cacheHit: typeof rockyCache?.hit === "boolean" ? rockyCache.hit : undefined,
  };
}

function buildVercelChatBody(
  config: RosetteGatewayConfig,
  request: RosetteChatRequest,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: request.model,
    messages: request.messages,
  };
  if (request.stream !== undefined) body.stream = request.stream;
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens;

  const state = mergeOpaqueState(config.opaqueGatewayState, request.opaqueGatewayState);
  if (state) {
    const gwConfig: Record<string, unknown> = {};
    if (config.keysHeader?.trim()) {
      try {
        gwConfig.providerKeys = JSON.parse(config.keysHeader);
      } catch {
        // Keep header-only when keysHeader is non-JSON.
      }
    }
    if (state.waterfallOrder !== undefined) gwConfig.waterfallOrder = state.waterfallOrder;
    const rot = state._rocky_rotation ?? state.rotationIndexes;
    if (rot !== undefined) gwConfig.rotationIndexes = rot;
    const brk = state._rocky_breaker ?? state.breakerState;
    if (brk !== undefined) gwConfig.breakerState = brk;
    const rpm = state._rocky_rpm ?? state.rpmState;
    if (rpm !== undefined) gwConfig.rpmState = rpm;
    const cache = state._rocky_cache_index ?? state.cacheIndex;
    if (cache !== undefined) gwConfig.cacheIndex = cache;
    if (state.ghostMode !== undefined) gwConfig.ghostMode = state.ghostMode;

    if (Object.keys(gwConfig).length > 0) {
      body.config = gwConfig;
    }
    for (const key of ROCKY_STATE_KEYS) {
      if (key in state && state[key] !== undefined) {
        body[key] = state[key];
      }
    }
  }

  return body;
}

export class RosetteGatewayClient {
  private readonly fetchImpl: RosetteFetchFn;

  constructor(fetchImpl: RosetteFetchFn = globalThis.fetch.bind(globalThis)) {
    this.fetchImpl = fetchImpl;
  }

  async chat(config: RosetteGatewayConfig, request: RosetteChatRequest): Promise<RosetteReply> {
    const base = normalizeBaseUrl(config.baseUrl);
    const headers = buildHeaders(config);
    const url =
      config.flavor === "vercel-gateway" ? `${base}/api/chat` : `${base}/v1/chat/completions`;
    const body =
      config.flavor === "vercel-gateway"
        ? buildVercelChatBody(config, request)
        : {
            model: request.model,
            messages: request.messages,
            ...(request.stream !== undefined ? { stream: request.stream } : {}),
            ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
            ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
          };

    const start = Date.now();
    const res = await this.fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const text = await res.text();
    const latencyMs = Math.max(0, Date.now() - start);

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }

    if (!res.ok) {
      const errMsg =
        isRecord(parsed) && typeof parsed.error === "string" ? parsed.error : text || res.statusText;
      throw new Error(`Rosette chat HTTP ${res.status}: ${errMsg}`);
    }
    if (!isRecord(parsed)) {
      throw new Error("Rosette chat response was not a JSON object");
    }

    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const choice0 = isRecord(choices[0]) ? choices[0] : undefined;
    const msg = choice0 && isRecord(choice0.message) ? choice0.message : undefined;
    const content =
      (typeof msg?.content === "string" ? msg.content : undefined) ??
      (typeof parsed.text === "string" ? parsed.text : "");
    const finishReason =
      typeof choice0?.finish_reason === "string" ? choice0.finish_reason : undefined;

    const telemetry = extractTelemetry(parsed, latencyMs);
    const opaqueGatewayState = extractRockyState(parsed);

    return {
      id:
        typeof parsed.id === "string"
          ? parsed.id
          : typeof parsed.run_id === "string"
            ? parsed.run_id
            : undefined,
      content,
      model: telemetry.model ?? request.model,
      finishReason,
      opaqueGatewayState,
      telemetry,
    };
  }

  async orchestrate(
    config: RosetteGatewayConfig,
    request: RosetteOrchestrateRequest,
  ): Promise<RosetteOrchestrateResult> {
    const base = normalizeBaseUrl(config.baseUrl);
    const headers = buildHeaders(config);
    const mergedState = mergeOpaqueState(config.opaqueGatewayState, request.opaqueGatewayState);

    const isVercel = config.flavor === "vercel-gateway";
    const url = isVercel ? `${base}/api/orchestrate` : `${base}/v1/runs`;

    const body: Record<string, unknown> = {
      prompt: request.prompt,
      ...(request.models?.length ? { models: request.models } : {}),
    };

    if (isVercel) {
      if (request.history?.length) body.history = request.history;
      if (request.ghostMode !== undefined) body.ghostMode = request.ghostMode;
      if (config.keysHeader?.trim()) {
        try {
          body.providerKeys = JSON.parse(config.keysHeader);
        } catch {
          // Ignore non-JSON keysHeader.
        }
      }
      if (mergedState) {
        const brk = mergedState._rocky_breaker ?? mergedState.breakerState;
        if (brk !== undefined) body.breakerState = brk;
        const rpm = mergedState._rocky_rpm ?? mergedState.rpmState;
        if (rpm !== undefined) body.rpmState = rpm;
      }
    } else if (request.history?.length) {
      body.messages = request.history;
    }

    const start = Date.now();
    const res = await this.fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const text = await res.text();
    const latencyMs = Math.max(0, Date.now() - start);

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }

    if (!res.ok) {
      const errMsg =
        isRecord(parsed) && typeof parsed.error === "string" ? parsed.error : text || res.statusText;
      throw new Error(`Rosette orchestrate HTTP ${res.status}: ${errMsg}`);
    }
    if (!isRecord(parsed)) {
      throw new Error("Rosette orchestrate response was not a JSON object");
    }

    const finalOutput =
      (typeof parsed.finalCode === "string" ? parsed.finalCode : undefined) ??
      (typeof parsed.text === "string" ? parsed.text : "");
    const collaborators = Array.isArray(parsed.collaborators)
      ? parsed.collaborators.filter((v): v is string => typeof v === "string")
      : [];
    const conversation = Array.isArray(parsed.conversation) ? parsed.conversation : [];

    return {
      runId:
        typeof parsed.run_id === "string"
          ? parsed.run_id
          : typeof parsed.id === "string"
            ? parsed.id
            : undefined,
      leader:
        typeof parsed.leader === "string"
          ? parsed.leader
          : typeof parsed.winning_squad === "string"
            ? parsed.winning_squad
            : undefined,
      collaborators,
      finalOutput,
      conversation,
      opaqueGatewayState: extractRockyState(parsed),
      telemetry: extractTelemetry(parsed, latencyMs),
    };
  }

  async listModels(
    config: RosetteGatewayConfig,
    provider?: string,
  ): Promise<RosetteModelEntry[]> {
    const base = normalizeBaseUrl(config.baseUrl);
    const headers = buildHeaders(config);

    let res: Response;
    if (config.flavor === "vercel-gateway") {
      const url = `${base}/api/models`;
      if (provider?.trim()) {
        res = await this.fetchImpl(url, {
          method: "POST",
          headers,
          body: JSON.stringify({
            provider: provider.trim(),
            ...(config.apiKey?.trim() ? { key: config.apiKey.trim() } : {}),
          }),
        });
      } else {
        res = await this.fetchImpl(url, { method: "GET", headers });
      }
    } else {
      res = await this.fetchImpl(`${base}/v1/models`, { method: "GET", headers });
    }

    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }

    if (!res.ok) {
      const errMsg =
        isRecord(parsed) && typeof parsed.error === "string" ? parsed.error : text || res.statusText;
      throw new Error(`Rosette models HTTP ${res.status}: ${errMsg}`);
    }
    if (!isRecord(parsed)) {
      return [];
    }

    if (Array.isArray(parsed.configured)) {
      return parsed.configured
        .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.id === "string")
        .map((item) => ({
          id: String(item.id),
          name: typeof item.name === "string" ? item.name : undefined,
          provider: typeof item.provider === "string" ? item.provider : undefined,
          ownedBy: "rosette",
        }));
    }

    if (Array.isArray(parsed.data)) {
      return parsed.data
        .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.id === "string")
        .map((item) => ({
          id: String(item.id),
          name: typeof item.name === "string" ? item.name : undefined,
          provider: typeof item.provider === "string" ? item.provider : undefined,
          ownedBy: typeof item.owned_by === "string" ? item.owned_by : undefined,
        }));
    }

    if (Array.isArray(parsed.models)) {
      return parsed.models
        .filter((item): item is string => typeof item === "string")
        .map((id) => ({ id }));
    }

    return [];
  }
}
