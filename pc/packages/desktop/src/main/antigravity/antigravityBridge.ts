import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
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

interface AntigravityCredential {
  token: string;
  source: Exclude<AntigravityStatus["source"], "none">;
  authType: "bearer" | "apikey";
  refreshToken?: string;
  expiry?: string;
  userEmail?: string;
  userName?: string;
}

export class GoogleAntigravityBridge {
  private static instance: GoogleAntigravityBridge | null = null;
  private customApiKey: string | null = null;
  private readonly homeDir: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly fetchImpl: typeof fetch;
  private readonly openExternalImpl?: (url: string) => Promise<void> | void;
  private readonly clientId: string;
  private activeOAuthServer: Server | null = null;
  private cachedUserEmail?: string;
  private cachedUserName?: string;

  public constructor(options: AntigravityBridgeOptions = {}) {
    this.homeDir = options.homeDir ?? homedir();
    this.env = options.env ?? process.env;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.openExternalImpl = options.openExternal;
    this.clientId = options.clientId ?? this.env.GOOGLE_OAUTH_CLIENT_ID ?? DEFAULT_GOOGLE_CLIENT_ID;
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

    const parseTokenFile = (filePath: string, source: AntigravityCredential["source"]): AntigravityCredential | null => {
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
            userEmail: userEmail ?? this.cachedUserEmail,
            userName: userName ?? this.cachedUserName,
          };
        }
      } catch (error) {
        logger.warn(
          `[Antigravity] Failed reading ${filePath}: ${error instanceof Error ? error.message : "invalid JSON"}`,
        );
      }
      return null;
    };

    // Check .antigravity paths first, then .gemini and desktop credentials
    const candidatePaths: Array<{ path: string; source: AntigravityCredential["source"] }> = [
      { path: join(this.homeDir, ".antigravity", "oauth-token"), source: "local-antigravity" },
      { path: join(this.homeDir, ".antigravity", "token.json"), source: "local-antigravity" },
      { path: join(this.homeDir, ".antigravity", "credentials.json"), source: "local-antigravity" },
      { path: join(this.homeDir, ".gemini", "jetski-standalone-oauth-token"), source: "local-gemini" },
      { path: join(this.homeDir, ".config", "Antigravity", "credentials.json"), source: "local-antigravity" },
      { path: join(this.homeDir, ".config", "gcloud", "application_default_credentials.json"), source: "gcloud-adc" },
    ];

    for (const candidate of candidatePaths) {
      const cred = parseTokenFile(candidate.path, candidate.source);
      if (cred) return cred;
    }

    const envKey =
      this.env.GEMINI_API_KEY || this.env.ANTIGRAVITY_API_KEY || this.env.GOOGLE_API_KEY;
    if (envKey?.trim()) return { token: envKey.trim(), source: "api-key", authType: "apikey" };
    return null;
  }

  public async refreshAccessToken(refreshToken: string, clientId?: string): Promise<string | null> {
    const cid = clientId ?? this.clientId;
    try {
      const response = await this.fetchImpl("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: cid,
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }).toString(),
      });

      if (!response.ok) {
        const errText = await response.text();
        logger.warn(`[Antigravity] Token refresh rejected: HTTP ${response.status} - ${errText}`);
        return null;
      }

      const data: unknown = await response.json();
      if (!isRecord(data)) return null;

      const newAccessToken = typeof data.access_token === "string" ? data.access_token : null;
      const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 3600;

      if (newAccessToken) {
        this.saveToken({
          accessToken: newAccessToken,
          refreshToken,
          expiresIn,
          email: this.cachedUserEmail,
          name: this.cachedUserName,
        });
        return newAccessToken;
      }
      return null;
    } catch (e) {
      logger.warn(`[Antigravity] Token refresh error: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  public async loginWithGoogle(customClientId?: string): Promise<AntigravityStatus> {
    if (this.activeOAuthServer) {
      try {
        this.activeOAuthServer.close();
      } catch {}
      this.activeOAuthServer = null;
    }

    const cid = customClientId?.trim() || this.clientId;
    const codeVerifier = randomBytes(32).toString("base64url");
    const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
    const state = randomBytes(16).toString("hex");

    return new Promise<AntigravityStatus>((resolve) => {
      let resolved = false;
      const safeResolve = (status: AntigravityStatus) => {
        if (resolved) return;
        resolved = true;
        cleanup();
        resolve(status);
      };

      const server = createServer(async (req, res) => {
        const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
        if (!reqUrl.pathname.includes("callback")) {
          res.writeHead(404);
          res.end();
          return;
        }

        const queryState = reqUrl.searchParams.get("state");
        const code = reqUrl.searchParams.get("code");
        const errorParam = reqUrl.searchParams.get("error");

        if (errorParam || !code || queryState !== state) {
          res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
          res.end(this.renderAuthResultHtml(false, errorParam ?? "Authentication failed or state mismatch."));
          safeResolve({
            ...this.unauthenticatedStatus("none"),
            error: errorParam ?? "Authentication state mismatch",
          });
          return;
        }

        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(this.renderAuthResultHtml(true));

        try {
          const redirectUri = `http://127.0.0.1:${port}/oauth/callback`;
          const tokenResp = await this.fetchImpl("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              code,
              client_id: cid,
              redirect_uri: redirectUri,
              grant_type: "authorization_code",
              code_verifier: codeVerifier,
            }).toString(),
          });

          if (!tokenResp.ok) {
            const errText = await tokenResp.text();
            logger.warn(`[Antigravity] Token exchange failed: ${errText}`);
            safeResolve({
              ...this.unauthenticatedStatus("none"),
              error: `Token exchange failed: HTTP ${tokenResp.status}`,
            });
            return;
          }

          const tokenData: unknown = await tokenResp.json();
          if (!isRecord(tokenData)) {
            safeResolve({
              ...this.unauthenticatedStatus("none"),
              error: "Invalid token response format",
            });
            return;
          }

          const accessToken = typeof tokenData.access_token === "string" ? tokenData.access_token : "";
          const refreshToken = typeof tokenData.refresh_token === "string" ? tokenData.refresh_token : "";
          const expiresIn = typeof tokenData.expires_in === "number" ? tokenData.expires_in : 3600;

          let userEmail: string | undefined;
          let userName: string | undefined;

          try {
            const userinfoResp = await this.fetchImpl(
              "https://openidconnect.googleapis.com/v1/userinfo",
              {
                headers: { Authorization: `Bearer ${accessToken}` },
              },
            );
            if (userinfoResp.ok) {
              const udata: unknown = await userinfoResp.json();
              if (isRecord(udata)) {
                if (typeof udata.email === "string") userEmail = udata.email;
                if (typeof udata.name === "string") userName = udata.name;
              }
            }
          } catch (e) {
            logger.warn(`[Antigravity] userinfo failed: ${e instanceof Error ? e.message : String(e)}`);
          }

          this.cachedUserEmail = userEmail;
          this.cachedUserName = userName;

          this.saveToken({
            accessToken,
            refreshToken,
            expiresIn,
            email: userEmail,
            name: userName,
          });

          const status = await this.getStatus();
          safeResolve(status);
        } catch (e) {
          logger.error(`[Antigravity] OAuth exchange error: ${e instanceof Error ? e.message : String(e)}`);
          safeResolve({
            ...this.unauthenticatedStatus("none"),
            error: e instanceof Error ? e.message : "Exchange failed",
          });
        }
      });

      let port = 0;
      const timeoutId = setTimeout(() => {
        safeResolve({
          ...this.unauthenticatedStatus("none"),
          error: "Google authentication timed out. Please try again.",
        });
      }, 120_000);

      const cleanup = () => {
        clearTimeout(timeoutId);
        if (this.activeOAuthServer === server) {
          this.activeOAuthServer = null;
        }
        try {
          server.close();
        } catch {}
      };

      server.listen(0, "127.0.0.1", () => {
        const addr = server.address() as AddressInfo;
        port = addr.port;
        this.activeOAuthServer = server;

        const redirectUri = `http://127.0.0.1:${port}/oauth/callback`;
        const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        authUrl.searchParams.set("client_id", cid);
        authUrl.searchParams.set("redirect_uri", redirectUri);
        authUrl.searchParams.set("response_type", "code");
        authUrl.searchParams.set(
          "scope",
          "openid email profile https://www.googleapis.com/auth/generative-language",
        );
        authUrl.searchParams.set("code_challenge", codeChallenge);
        authUrl.searchParams.set("code_challenge_method", "S256");
        authUrl.searchParams.set("state", state);
        authUrl.searchParams.set("access_type", "offline");
        authUrl.searchParams.set("prompt", "consent");

        void this.openBrowser(authUrl.toString());
      });

      server.on("error", (err) => {
        safeResolve({
          ...this.unauthenticatedStatus("none"),
          error: `Loopback server error: ${err.message}`,
        });
      });
    });
  }

  public async logout(): Promise<AntigravityStatus> {
    this.customApiKey = null;
    this.cachedUserEmail = undefined;
    this.cachedUserName = undefined;

    const filesToClear = [
      join(this.homeDir, ".gemini", "jetski-standalone-oauth-token"),
      join(this.homeDir, ".antigravity", "token.json"),
      join(this.homeDir, ".antigravity", "oauth-token"),
    ];

    for (const filePath of filesToClear) {
      if (existsSync(filePath)) {
        try {
          const backupPath = `${filePath}.bak`;
          writeFileSync(backupPath, readFileSync(filePath));
          unlinkSync(filePath);
        } catch (e) {
          logger.warn(`[Antigravity] Failed to backup/remove ${filePath} on logout: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    return this.unauthenticatedStatus("none");
  }

  public async getStatus(): Promise<AntigravityStatus> {
    const credentials = this.detectLocalCredentials();
    if (!credentials) return this.unauthenticatedStatus();

    if (
      (credentials.source === "local-gemini" || credentials.source === "local-antigravity") &&
      credentials.refreshToken &&
      isExpiringSoon(credentials.expiry)
    ) {
      try {
        const refreshed = await this.refreshAccessToken(credentials.refreshToken);
        if (refreshed) {
          credentials.token = refreshed;
        }
      } catch (e) {
        logger.warn(`[Antigravity] Auto-refresh failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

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
          userEmail: credentials.userEmail ?? this.cachedUserEmail,
          userName: credentials.userName ?? this.cachedUserName,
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
        models,
        quota: {
          tier:
            credentials.source === "local-gemini" ? "Google credential" : "Google API credential",
          ...(remainingRequests === undefined ? {} : { remainingRequests }),
          ...(remainingTokens === undefined ? {} : { remainingTokens }),
          ...(resetTime ? { resetTime } : {}),
          lastUpdated: Date.now(),
        },
        userEmail: credentials.userEmail ?? this.cachedUserEmail,
        userName: credentials.userName ?? this.cachedUserName,
      };
    } catch (error) {
      return {
        ...this.unauthenticatedStatus(credentials.source),
        quota: { tier: "Offline", lastUpdated: Date.now() },
        error: error instanceof Error ? error.message : "network error",
        userEmail: credentials.userEmail ?? this.cachedUserEmail,
        userName: credentials.userName ?? this.cachedUserName,
      };
    }
  }

  private async openBrowser(url: string): Promise<void> {
    if (this.openExternalImpl) {
      await this.openExternalImpl(url);
      return;
    }
    try {
      const { shell } = await import("electron");
      await shell.openExternal(url);
    } catch {
      logger.warn(`[Antigravity] Could not launch system browser for URL: ${url}`);
    }
  }

  private saveToken(params: {
    accessToken: string;
    refreshToken?: string;
    expiresIn: number;
    email?: string;
    name?: string;
  }): void {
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

    const targetDirs = [
      join(this.homeDir, ".gemini"),
      join(this.homeDir, ".antigravity"),
    ];

    for (const dir of targetDirs) {
      if (!existsSync(dir)) {
        try {
          mkdirSync(dir, { recursive: true });
        } catch {}
      }
    }

    // Save to .gemini/jetski-standalone-oauth-token
    try {
      const geminiTokenFile = join(this.homeDir, ".gemini", "jetski-standalone-oauth-token");
      writeFileSync(geminiTokenFile, JSON.stringify(payload, null, 2), { mode: 0o600 });
    } catch (e) {
      logger.warn(`[Antigravity] Failed saving .gemini token: ${e instanceof Error ? e.message : String(e)}`);
    }

    // Save to .antigravity/token.json and .antigravity/oauth-token
    try {
      const antigravityTokenFile = join(this.homeDir, ".antigravity", "token.json");
      writeFileSync(antigravityTokenFile, JSON.stringify(payload, null, 2), { mode: 0o600 });
      const antigravityOAuthFile = join(this.homeDir, ".antigravity", "oauth-token");
      writeFileSync(antigravityOAuthFile, JSON.stringify(payload, null, 2), { mode: 0o600 });
    } catch (e) {
      logger.warn(`[Antigravity] Failed saving .antigravity token: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private renderAuthResultHtml(success: boolean, message?: string): string {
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

  private unauthenticatedStatus(source: AntigravityStatus["source"] = "none"): AntigravityStatus {
    return {
      authenticated: false,
      source,
      models: [],
      quota: { tier: "Unauthenticated", lastUpdated: Date.now() },
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isExpiringSoon(expiry?: string): boolean {
  if (!expiry) return false;
  const expiryTime = new Date(expiry).getTime();
  if (Number.isNaN(expiryTime)) return false;
  return expiryTime - Date.now() < 300_000;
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
