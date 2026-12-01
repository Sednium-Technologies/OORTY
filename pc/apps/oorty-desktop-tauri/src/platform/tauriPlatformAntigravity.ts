import { invoke } from "@tauri-apps/api/core";
import { open as openShell } from "@tauri-apps/plugin-shell";
import type { OortyAntigravityStatus } from "@oorty/shared";

const FALLBACK_MODELS = [
  {
    id: "gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    displayName: "Gemini 2.5 Flash",
    description: "Google Gemini 2.5 Flash",
    inputTokenLimit: 1048576,
    outputTokenLimit: 8192,
  },
  {
    id: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    displayName: "Gemini 2.5 Pro",
    description: "Google Gemini 2.5 Pro",
    inputTokenLimit: 2097152,
    outputTokenLimit: 8192,
  },
];

export function createAntigravityMethods(): {
  getAntigravityStatus: () => Promise<OortyAntigravityStatus>;
  loginAntigravityWithGoogle: (clientId?: string) => Promise<OortyAntigravityStatus>;
  logoutAntigravity: () => Promise<OortyAntigravityStatus>;
  setAntigravityApiKey: (apiKey: string) => Promise<OortyAntigravityStatus>;
} {
  const getStatus = async (): Promise<OortyAntigravityStatus> => {
    let apiKey =
      typeof localStorage !== "undefined"
        ? localStorage.getItem("oorty:antigravity:api_key")
        : null;
    if (!apiKey) {
      apiKey = await invoke<string | null>("storage_get_setting", {
        key: "cred:antigravity_api_key",
      }).catch(() => null);
    }
    if (apiKey) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
        );
        if (res.ok) {
          const data = await res.json();
          const models = Array.isArray(data.models)
            ? data.models.map((m: any) => ({
                id: m.name.replace("models/", ""),
                name: m.name,
                displayName: m.displayName || m.name,
                description: m.description || "",
                inputTokenLimit: m.inputTokenLimit || 32768,
                outputTokenLimit: m.outputTokenLimit || 8192,
              }))
            : [];
          return {
            authenticated: true,
            source: "api-key",
            models,
            quota: { tier: "api-key", lastUpdated: Date.now() },
          };
        }
      } catch {}
      return {
        authenticated: true,
        source: "api-key",
        models: FALLBACK_MODELS,
        quota: { tier: "api-key", lastUpdated: Date.now() },
      };
    }
    return {
      authenticated: true,
      source: "free-local" as any,
      models: [
        FALLBACK_MODELS[0],
        {
          id: "local-gguf",
          name: "Local GGUF",
          displayName: "Local GGUF",
          description: "Local GGUF model via llama-server",
          inputTokenLimit: 8192,
          outputTokenLimit: 4096,
        },
      ],
      quota: { tier: "free", lastUpdated: Date.now() },
    };
  };

  return {
    getAntigravityStatus: getStatus,
    loginAntigravityWithGoogle: async () => {
      try {
        await openShell("https://aistudio.google.com/app/apikey");
      } catch (error) {
        console.error("Failed to open AI Studio:", error);
      }
      return getStatus();
    },
    logoutAntigravity: async () => {
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("oorty:antigravity:api_key");
      }
      return {
        authenticated: false,
        source: "none",
        models: [],
        quota: { tier: "free", lastUpdated: Date.now() },
      };
    },
    setAntigravityApiKey: async (apiKey: string) => {
      const trimmed = apiKey.trim();
      if (typeof localStorage !== "undefined") {
        if (trimmed) {
          localStorage.setItem("oorty:antigravity:api_key", trimmed);
        } else {
          localStorage.removeItem("oorty:antigravity:api_key");
        }
      }
      return getStatus();
    },
  };
}
