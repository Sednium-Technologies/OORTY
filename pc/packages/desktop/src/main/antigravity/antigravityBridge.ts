import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { logger } from "../logger.js";
import {
  DEFAULT_GOOGLE_CLIENT_ID,
  type AntigravityModelInfo,
  type AntigravityQuotaInfo,
  type AntigravityStatus,
  type AntigravityBridgeOptions,
  type AntigravityCredential,
  isRecord,
  isExpiringSoon,
  parseRateLimit,
  parseModels,
  unauthenticatedStatus,
  renderAuthResultHtml,
  parseTokenFile,
  saveTokenFiles,
  backupAndClearTokens,
} from "./antigravityBridgeHelpers.js";

export {
  DEFAULT_GOOGLE_CLIENT_ID,
  type AntigravityModelInfo,
  type AntigravityQuotaInfo,
  type AntigravityStatus,
  type AntigravityBridgeOptions,
};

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

    const candidatePaths: Array<{ path: string; source: AntigravityCredential["source"] }> = [
      { path: join(this.homeDir, ".antigravity", "oauth-token"), source: "local-antigravity" },
      { path: join(this.homeDir, ".antigravity", "token.json"), source: "local-antigravity" },
      { path: join(this.homeDir, ".antigravity", "credentials.json"), source: "local-antigravity" },
      { path: join(this.homeDir, ".gemini", "jetski-standalone-oauth-token"), source: "local-gemini" },
      { path: join(this.homeDir, ".config", "Antigravity", "credentials.json"), source: "local-antigravity" },
      { path: join(this.homeDir, ".config", "gcloud", "application_default_credentials.json"), source: "gcloud-adc" },
    ];

    for (const candidate of candidatePaths) {
      const cred = parseTokenFile(
        candidate.path,
        candidate.source,
        this.cachedUserEmail,
        this.cachedUserName,
      );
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
        saveTokenFiles(this.homeDir, {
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
          res.end(renderAuthResultHtml(false, errorParam ?? "Authentication failed or state mismatch."));
          safeResolve({
            ...unauthenticatedStatus("none"),
            error: errorParam ?? "Authentication state mismatch",
          });
          return;
        }

        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(renderAuthResultHtml(true));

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
              ...unauthenticatedStatus("none"),
              error: `Token exchange failed: HTTP ${tokenResp.status}`,
            });
            return;
          }

          const tokenData: unknown = await tokenResp.json();
          if (!isRecord(tokenData)) {
            safeResolve({
              ...unauthenticatedStatus("none"),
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

          saveTokenFiles(this.homeDir, {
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
            ...unauthenticatedStatus("none"),
            error: e instanceof Error ? e.message : "Exchange failed",
          });
        }
      });

      let port = 0;
      const timeoutId = setTimeout(() => {
        safeResolve({
          ...unauthenticatedStatus("none"),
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
          ...unauthenticatedStatus("none"),
          error: `Loopback server error: ${err.message}`,
        });
      });
    });
  }

  public async logout(): Promise<AntigravityStatus> {
    this.customApiKey = null;
    this.cachedUserEmail = undefined;
    this.cachedUserName = undefined;

    backupAndClearTokens(this.homeDir);
    return unauthenticatedStatus("none");
  }

  public async getStatus(): Promise<AntigravityStatus> {
    const credentials = this.detectLocalCredentials();
    if (!credentials) return unauthenticatedStatus();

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
          ...unauthenticatedStatus(credentials.source),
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
        ...unauthenticatedStatus(credentials.source),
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
}

export function createGoogleAntigravityBridge(
  options: AntigravityBridgeOptions = {},
): GoogleAntigravityBridge {
  return new GoogleAntigravityBridge(options);
}
