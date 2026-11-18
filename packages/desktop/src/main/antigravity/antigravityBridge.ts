import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { logger } from "../logger.js";

export interface AntigravityModelInfo {
  id: string;
  name: string;
  displayName: string;
  description: string;
  inputTokenLimit: number;
  outputTokenLimit: number;
}

export interface AntigravityQuotaInfo {
  tier: string;
  remainingRequests?: number;
  remainingTokens?: number;
  resetTime?: string;
  lastUpdated: number;
}

export interface AntigravityStatus {
  authenticated: boolean;
  source: "local-gemini" | "local-antigravity" | "gcloud-adc" | "api-key" | "none";
  models: AntigravityModelInfo[];
  quota: AntigravityQuotaInfo;
  error?: string;
}

export interface AntigravityBridgeOptions {
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

interface AntigravityCredential {
  token: string;
  source: Exclude<AntigravityStatus["source"], "none">;
  authType: "bearer" | "apikey";
}

export class GoogleAntigravityBridge {
  private static instance: GoogleAntigravityBridge | null = null;
  private customApiKey: string | null = null;
  private readonly homeDir: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly fetchImpl: typeof fetch;

  private constructor(options: AntigravityBridgeOptions = {}) {
    this.homeDir = options.homeDir ?? homedir();
    this.env = options.env ?? process.env;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public static getInstance(): GoogleAntigravityBridge {
    GoogleAntigravityBridge.instance ??= new GoogleAntigravityBridge();
    return GoogleAntigravityBridge.instance;
  }

  public setApiKey(apiKey: string): void {
    this.customApiKey = apiKey.trim() || null;
  }

  public clearApiKey(): void {
    this.customApiKey = null;
  }

  public detectLocalCredentials(): AntigravityCredential | null {
    if (this.customApiKey) {
      return { token: this.customApiKey, source: "api-key", authType: "apikey" };
    }

    const geminiOAuthPath = join(this.homeDir, ".gemini", "jetski-standalone-oauth-token");
    const readToken = (path: string): string | null => {
      if (!existsSync(path)) return null;
      try {
        const parsed: unknown = JSON.parse(readFileSync(path, "utf-8"));
        if (!isRecord(parsed)) return null;
        const value = parsed.token ?? parsed.access_token ?? parsed.apiKey;
        return typeof value === "string" && value.trim() ? value.trim() : null;
      } catch (error) {
        logger.warn(
          `[Antigravity] Failed reading ${path}: ${error instanceof Error ? error.message : "invalid JSON"}`,
        );
        return null;
      }
    };

    const geminiToken = readToken(geminiOAuthPath);
    if (geminiToken) return { token: geminiToken, source: "local-gemini", authType: "bearer" };

    const antigravityDir = join(this.homeDir, ".antigravity");
    for (const path of [
      join(antigravityDir, "token.json"),
      join(antigravityDir, "credentials.json"),
    ]) {
      const token = readToken(path);
      if (token) return { token, source: "local-antigravity", authType: "bearer" };
    }

    const adcPath = join(this.homeDir, ".config", "gcloud", "application_default_credentials.json");
    const adcToken = readToken(adcPath);
    if (adcToken) return { token: adcToken, source: "gcloud-adc", authType: "bearer" };

    const envKey =
      this.env.GEMINI_API_KEY || this.env.ANTIGRAVITY_API_KEY || this.env.GOOGLE_API_KEY;
    if (envKey?.trim()) return { token: envKey.trim(), source: "api-key", authType: "apikey" };
    return null;
  }

  public async getStatus(): Promise<AntigravityStatus> {
    const credentials = this.detectLocalCredentials();
    if (!credentials) return this.unauthenticatedStatus();

    try {
      const headers: Record<string, string> = {};
      if (credentials.authType === "bearer") {
        headers.Authorization = `Bearer ${credentials.token}`;
      } else {
        headers["x-goog-api-key"] = credentials.token;
      }
      const response = await this.fetchImpl(
        "https://generativelanguage.googleapis.com/v1beta/models",
        {
          headers,
        },
      );
      if (!response.ok) {
        return {
          ...this.unauthenticatedStatus(credentials.source),
          quota: { tier: "Unavailable", lastUpdated: Date.now() },
          error: `HTTP ${response.status}`,
        };
      }
      const payload: unknown = await response.json();
      const models = parseModels(payload);
      const remainingRequests = parseRateLimit(
        response.headers.get("x-ratelimit-remaining-requests"),
      );
      const remainingTokens = parseRateLimit(response.headers.get("x-ratelimit-remaining-tokens"));
      const resetTime = response.headers.get("x-ratelimit-reset") ?? undefined;
      return {
        authenticated: true,
        source: credentials.source,
        models: models.length > 0 ? models : this.getFallbackModels(),
        quota: {
          tier:
            credentials.source === "local-gemini" ? "Google credential" : "Google API credential",
          ...(remainingRequests === undefined ? {} : { remainingRequests }),
          ...(remainingTokens === undefined ? {} : { remainingTokens }),
          ...(resetTime ? { resetTime } : {}),
          lastUpdated: Date.now(),
        },
      };
    } catch (error) {
      return {
        ...this.unauthenticatedStatus(credentials.source),
        quota: { tier: "Offline", lastUpdated: Date.now() },
        error: error instanceof Error ? error.message : "network error",
      };
    }
  }

  private unauthenticatedStatus(source: AntigravityStatus["source"] = "none"): AntigravityStatus {
    return {
      authenticated: false,
      source,
      models: this.getFallbackModels(),
      quota: { tier: "Unauthenticated", lastUpdated: Date.now() },
    };
  }

  private getFallbackModels(): AntigravityModelInfo[] {
    return [
      {
        id: "gemini-2.5-pro",
        name: "models/gemini-2.5-pro",
        displayName: "Gemini 2.5 Pro",
        description: "Google's premier model for deep reasoning and complex coding.",
        inputTokenLimit: 2097152,
        outputTokenLimit: 8192,
      },
      {
        id: "gemini-2.5-flash",
        name: "models/gemini-2.5-flash",
        displayName: "Gemini 2.5 Flash",
        description: "Fast, highly intelligent model optimized for agentic tool loops.",
        inputTokenLimit: 1048576,
        outputTokenLimit: 8192,
      },
      {
        id: "gemini-2.0-flash",
        name: "models/gemini-2.0-flash",
        displayName: "Gemini 2.0 Flash",
        description: "High-speed multimodal agentic model.",
        inputTokenLimit: 1048576,
        outputTokenLimit: 8192,
      },
    ];
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRateLimit(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function parseModels(value: unknown): AntigravityModelInfo[] {
  if (!isRecord(value) || !Array.isArray(value.models)) return [];
  return value.models.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const methods = Array.isArray(entry.supportedGenerationMethods)
      ? entry.supportedGenerationMethods.filter(
          (method): method is string => typeof method === "string",
        )
      : [];
    if (!methods.includes("generateContent")) return [];
    const name = typeof entry.name === "string" ? entry.name : "";
    const id = name.replace(/^models\//u, "");
    if (!id) return [];
    return [
      {
        id,
        name,
        displayName:
          typeof entry.displayName === "string" && entry.displayName ? entry.displayName : id,
        description: typeof entry.description === "string" ? entry.description : "",
        inputTokenLimit:
          typeof entry.inputTokenLimit === "number" ? entry.inputTokenLimit : 1048576,
        outputTokenLimit:
          typeof entry.outputTokenLimit === "number" ? entry.outputTokenLimit : 8192,
      },
    ];
  });
}

export function createGoogleAntigravityBridge(
  options: AntigravityBridgeOptions = {},
): GoogleAntigravityBridge {
  return new GoogleAntigravityBridge(options);
}
