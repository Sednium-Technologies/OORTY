import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { logger } from "../logger.js";

export const DEFAULT_GOOGLE_CLIENT_ID =
  "742776381457-q3930t5rg9n9mai79as12so7ft982poc.apps.googleusercontent.com";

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
  userEmail?: string;
  userName?: string;
}

export interface AntigravityBridgeOptions {
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  openExternal?: (url: string) => Promise<void> | void;
  clientId?: string;
}

export interface AntigravityCredential {
  token: string;
  source: Exclude<AntigravityStatus["source"], "none">;
  authType: "bearer" | "apikey";
  refreshToken?: string;
  expiry?: string;
  userEmail?: string;
  userName?: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isExpiringSoon(expiry?: string): boolean {
  if (!expiry) return false;
  const expiryTime = new Date(expiry).getTime();
  if (Number.isNaN(expiryTime)) return false;
  return expiryTime - Date.now() < 300_000;
}

export function parseRateLimit(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function parseModels(value: unknown): AntigravityModelInfo[] {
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

export function unauthenticatedStatus(
  source: AntigravityStatus["source"] = "none",
): AntigravityStatus {
  return {
    authenticated: false,
    source,
    models: [],
    quota: { tier: "Unauthenticated", lastUpdated: Date.now() },
  };
}

export function renderAuthResultHtml(success: boolean, message?: string): string {
  const title = success ? "Authentication Complete" : "Authentication Failed";
  const desc = success
    ? "You have successfully signed in with your Google account. You may safely close this browser window and return to Oorty."
    : `Google authentication could not be completed: ${message ?? "Unknown error"}. You may close this window and try again.`;
  const icon = success ? "✓" : "✕";
  const iconBg = success ? "#FFF2EB" : "#FEE2E2";
  const iconColor = success ? "#EC5E27" : "#DC2626";

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Oorty - ${title}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background-color: #FDFBF7;
      color: #181818;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      margin: 0;
    }
    .card {
      background: #ffffff;
      border: 1px solid #e5e5e5;
      border-radius: 16px;
      padding: 36px 32px;
      max-width: 440px;
      text-align: center;
      box-shadow: 0 4px 20px rgba(0,0,0,0.06);
    }
    .icon {
      display: inline-block;
      width: 52px;
      height: 52px;
      border-radius: 50%;
      background: ${iconBg};
      color: ${iconColor};
      font-size: 26px;
      line-height: 52px;
      margin-bottom: 16px;
    }
    h2 {
      margin: 0 0 10px;
      font-size: 20px;
      font-weight: 700;
      color: #181818;
    }
    p {
      margin: 0 0 20px;
      font-size: 14px;
      color: #666;
      line-height: 1.5;
    }
    .tag {
      display: inline-block;
      padding: 6px 14px;
      background: #FFF2EB;
      border-radius: 20px;
      font-size: 12px;
      font-weight: 600;
      color: #EC5E27;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${icon}</div>
    <h2>${title}</h2>
    <p>${desc}</p>
    <div class="tag">Google Antigravity &amp; Gemini</div>
  </div>
</body>
</html>`;
}

export function parseTokenFile(
  filePath: string,
  source: AntigravityCredential["source"],
  cachedUserEmail?: string,
  cachedUserName?: string,
): AntigravityCredential | null {
  if (!existsSync(filePath)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, "utf-8"));
    if (!isRecord(parsed)) return null;

    let tokenStr: string | null = null;
    let refreshToken: string | null = null;
    let expiry: string | null = null;
    const userEmail: string | undefined =
      typeof parsed.email === "string" ? parsed.email : undefined;
    const userName: string | undefined =
      typeof parsed.name === "string" ? parsed.name : undefined;

    if (isRecord(parsed.token)) {
      if (typeof parsed.token.access_token === "string" && parsed.token.access_token.trim()) {
        tokenStr = parsed.token.access_token.trim();
      }
      if (typeof parsed.token.refresh_token === "string" && parsed.token.refresh_token.trim()) {
        refreshToken = parsed.token.refresh_token.trim();
      }
      if (typeof parsed.token.expiry === "string") {
        expiry = parsed.token.expiry;
      }
    } else if (typeof parsed.token === "string" && parsed.token.trim()) {
      tokenStr = parsed.token.trim();
    } else if (typeof parsed.access_token === "string" && parsed.access_token.trim()) {
      tokenStr = parsed.access_token.trim();
    } else if (typeof parsed.apiKey === "string" && parsed.apiKey.trim()) {
      tokenStr = parsed.apiKey.trim();
    }

    if (tokenStr) {
      return {
        token: tokenStr,
        source,
        authType: "bearer",
        refreshToken: refreshToken ?? undefined,
        expiry: expiry ?? undefined,
        userEmail: userEmail ?? cachedUserEmail,
        userName: userName ?? cachedUserName,
      };
    }
  } catch (error) {
    logger.warn(
      `[Antigravity] Failed reading ${filePath}: ${error instanceof Error ? error.message : "invalid JSON"}`,
    );
  }
  return null;
}

export function saveTokenFiles(
  homeDir: string,
  params: {
    accessToken: string;
    refreshToken?: string;
    expiresIn: number;
    email?: string;
    name?: string;
  },
): void {
  const payload = {
    token: {
      access_token: params.accessToken,
      token_type: "Bearer",
      refresh_token: params.refreshToken ?? "",
      expiry: new Date(Date.now() + params.expiresIn * 1000).toISOString(),
    },
    auth_method: "consumer",
    ...(params.email ? { email: params.email } : {}),
    ...(params.name ? { name: params.name } : {}),
  };

  const targetDirs = [join(homeDir, ".gemini"), join(homeDir, ".antigravity")];

  for (const dir of targetDirs) {
    if (!existsSync(dir)) {
      try {
        mkdirSync(dir, { recursive: true });
      } catch {}
    }
  }

  // Save to .gemini/jetski-standalone-oauth-token
  try {
    const geminiTokenFile = join(homeDir, ".gemini", "jetski-standalone-oauth-token");
    writeFileSync(geminiTokenFile, JSON.stringify(payload, null, 2), { mode: 0o600 });
  } catch (e) {
    logger.warn(
      `[Antigravity] Failed saving .gemini token: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  // Save to .antigravity/token.json and .antigravity/oauth-token
  try {
    const antigravityTokenFile = join(homeDir, ".antigravity", "token.json");
    writeFileSync(antigravityTokenFile, JSON.stringify(payload, null, 2), { mode: 0o600 });
    const antigravityOAuthFile = join(homeDir, ".antigravity", "oauth-token");
    writeFileSync(antigravityOAuthFile, JSON.stringify(payload, null, 2), { mode: 0o600 });
  } catch (e) {
    logger.warn(
      `[Antigravity] Failed saving .antigravity token: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

export function backupAndClearTokens(homeDir: string): void {
  const filesToClear = [
    join(homeDir, ".gemini", "jetski-standalone-oauth-token"),
    join(homeDir, ".antigravity", "token.json"),
    join(homeDir, ".antigravity", "oauth-token"),
  ];

  for (const filePath of filesToClear) {
    if (existsSync(filePath)) {
      try {
        const backupPath = `${filePath}.bak`;
        writeFileSync(backupPath, readFileSync(filePath));
        unlinkSync(filePath);
      } catch (e) {
        logger.warn(
          `[Antigravity] Failed to backup/remove ${filePath} on logout: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
  }
}
