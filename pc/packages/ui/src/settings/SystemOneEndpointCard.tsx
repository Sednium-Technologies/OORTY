import { Eye, EyeOff, Globe, Key, Loader2 } from "lucide-react";
import { SettingsGroupCard } from "@/settings/SettingsPageParts.js";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { cn } from "@/components/lib/utils.js";

interface SystemOneEndpointCardProps {
  source: "registry" | "custom";
  setSource: (source: "registry" | "custom") => void;
  providerId: string;
  setProviderId: (providerId: string) => void;
  modelId: string;
  setModelId: (modelId: string) => void;
  baseUrl: string;
  setBaseUrl: (baseUrl: string) => void;
  apiFormat: "openai" | "anthropic";
  setApiFormat: (apiFormat: "openai" | "anthropic") => void;
  apiKey: string;
  setApiKey: (apiKey: string) => void;
  showApiKey: boolean;
  setShowApiKey: (show: boolean) => void;
  timeoutMs: number;
  setTimeoutMs: (timeoutMs: number) => void;
  isSaving: boolean;
  saveStatus: string | null;
  onSave: () => void;
}

export function SystemOneEndpointCard({
  source,
  setSource,
  providerId,
  setProviderId,
  modelId,
  setModelId,
  baseUrl,
  setBaseUrl,
  apiFormat,
  setApiFormat,
  apiKey,
  setApiKey,
  showApiKey,
  setShowApiKey,
  timeoutMs,
  setTimeoutMs,
  isSaving,
  saveStatus,
  onSave,
}: SystemOneEndpointCardProps) {
  return (
    <SettingsGroupCard>
      {/* Source Selection */}
      <div className="border-t border-border px-4 py-3 first:border-t-0">
        <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-4">
          <div>
            <div className="text-ui-base font-medium text-foreground">Endpoint Source</div>
            <div className="text-ui-xs text-foreground-subtle">Provider type</div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSource("registry")}
              className={cn(
                "px-3 py-1.5 rounded-lg text-ui-sm font-medium border transition-colors",
                source === "registry"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border hover:border-border-hover text-foreground-subtle",
              )}
            >
              Configured Registry Provider
            </button>
            <button
              type="button"
              onClick={() => setSource("custom")}
              className={cn(
                "px-3 py-1.5 rounded-lg text-ui-sm font-medium border transition-colors",
                source === "custom"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border hover:border-border-hover text-foreground-subtle",
              )}
            >
              Custom Endpoint / BYO Key
            </button>
          </div>
        </div>
      </div>

      {/* Provider ID */}
      <div className="border-t border-border px-4 py-3">
        <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-4">
          <div>
            <div className="text-ui-base font-medium text-foreground">Provider Identifier</div>
            <div className="text-ui-xs text-foreground-subtle">
              e.g. nvidia-nim, opencode, openrouter
            </div>
          </div>
          <Input
            value={providerId}
            onChange={(e) => setProviderId(e.target.value)}
            placeholder="nvidia-nim"
          />
        </div>
      </div>

      {/* Model ID */}
      <div className="border-t border-border px-4 py-3">
        <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-4">
          <div>
            <div className="text-ui-base font-medium text-foreground">Classifier Model ID</div>
            <div className="text-ui-xs text-foreground-subtle">Fast reasoning model identifier</div>
          </div>
          <Input
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            placeholder="minimaxai/minimax-m3.1-flash"
          />
        </div>
      </div>

      {/* Custom Base URL (if source === custom) */}
      {source === "custom" && (
        <div className="border-t border-border px-4 py-3">
          <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-4">
            <div>
              <div className="text-ui-base font-medium text-foreground flex items-center gap-1.5">
                <Globe className="size-3.5 text-foreground-subtle" />
                <span>Base URL</span>
              </div>
              <div className="text-ui-xs text-foreground-subtle">
                Custom OpenAI / Anthropic endpoint
              </div>
            </div>
            <Input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://integrate.api.nvidia.com/v1"
            />
          </div>
        </div>
      )}

      {/* API Format (if source === custom) */}
      {source === "custom" && (
        <div className="border-t border-border px-4 py-3">
          <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-4">
            <div>
              <div className="text-ui-base font-medium text-foreground">Wire Protocol</div>
              <div className="text-ui-xs text-foreground-subtle">API response shape</div>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setApiFormat("openai")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-ui-sm font-medium border transition-colors",
                  apiFormat === "openai"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border hover:border-border-hover text-foreground-subtle",
                )}
              >
                OpenAI Compatible (/v1/chat/completions)
              </button>
              <button
                type="button"
                onClick={() => setApiFormat("anthropic")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-ui-sm font-medium border transition-colors",
                  apiFormat === "anthropic"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border hover:border-border-hover text-foreground-subtle",
                )}
              >
                Anthropic Compatible (/v1/messages)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* API Key */}
      <div className="border-t border-border px-4 py-3">
        <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-4">
          <div>
            <div className="text-ui-base font-medium text-foreground flex items-center gap-1.5">
              <Key className="size-3.5 text-foreground-subtle" />
              <span>Secure API Key</span>
            </div>
            <div className="text-ui-xs text-foreground-subtle">
              Stored in OS keychain / Tauri vault
            </div>
          </div>
          <div className="relative">
            <Input
              type={showApiKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Optional if already authorized in Provider Settings"
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowApiKey(!showApiKey)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground-subtle hover:text-foreground"
            >
              {showApiKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Timeout & Tokens */}
      <div className="border-t border-border px-4 py-3">
        <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-4">
          <div>
            <div className="text-ui-base font-medium text-foreground">Classifier Deadline</div>
            <div className="text-ui-xs text-foreground-subtle">
              Timeout (ms) for pre-turn decision
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Input
              type="number"
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(Number(e.target.value))}
              className="w-32"
            />
            <span className="text-ui-xs text-foreground-subtle">ms (Default: 10000ms)</span>
          </div>
        </div>
      </div>

      {/* Save Bar */}
      <div className="flex items-center justify-between border-t border-border bg-surface px-4 py-3">
        <span className="text-ui-xs text-foreground-subtle">{saveStatus ?? ""}</span>
        <Button size="sm" onClick={onSave} disabled={isSaving} className="gap-1.5">
          {isSaving && <Loader2 className="size-3.5 animate-spin" />}
          Save Classifier Settings
        </Button>
      </div>
    </SettingsGroupCard>
  );
}
