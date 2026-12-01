import { useState, useCallback, useEffect } from "react";
import {
  Smartphone,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  Eye,
  EyeOff,
  Wrench,
  Binary,
  Layers,
} from "lucide-react";
import { type PocketServerConfig, type SystemOneConfig, buildCompanionPromptContribution } from "@oorty/shared";
import { useSettings } from "@/hooks/useSettingService.js";
import { useOortyIntl } from "@/i18n/IntlProvider.js";
import { SettingsGroupCard, SettingsRow } from "@/settings/SettingsPageParts.js";
import { Switch } from "@/components/ui/switch.js";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { Badge } from "@/components/ui/badge.js";
import { cn } from "@/components/lib/utils.js";

interface ConnectionResult {
  success: boolean;
  model?: string;
  hardware?: string;
  latencyMs?: number;
  error?: string;
}

const MODEL_PRESETS = [
  {
    id: "laya-multilingual-fp16",
    name: "Laya Multilingual System 1",
    subtitle: "Fast Option Judgment & Percentage Scoring",
    partnerRole: "laya_system1" as const,
    icon: Layers,
  },
  {
    id: "needle-3-cactus",
    name: "Needle 3 (Cactus Compute)",
    subtitle: "Agentic Tool-Calling & Schema Validation",
    partnerRole: "needle3_toolcalling" as const,
    icon: Wrench,
  },
  {
    id: "embedding-gemma-2",
    name: "EmbeddingGemma 2",
    subtitle: "Dense Vector Embeddings & Semantic Search",
    partnerRole: "embedding_gemma2" as const,
    icon: Binary,
  },
];

export function PocketServerSettingsSection() {
  const { intl } = useOortyIntl();
  const { settings, update } = useSettings();

  // Prefer dedicated pocketServer config, fallback to legacy systemOne companion fields
  const pocketConfig = settings?.pocketServer;
  const legacyConfig = settings?.systemOne;
  const enabled = pocketConfig?.enabled ?? legacyConfig?.enabled ?? false;

  const [endpointUrl, setEndpointUrl] = useState(
    pocketConfig?.endpointUrl ?? legacyConfig?.endpointUrl ?? "http://localhost:8000",
  );
  const [apiKey, setApiKey] = useState(pocketConfig?.apiKey ?? legacyConfig?.apiKey ?? "");
  const [modelName, setModelName] = useState(
    pocketConfig?.modelName ?? legacyConfig?.modelName ?? "laya-multilingual-fp16",
  );
  const [partnerRole, setPartnerRole] = useState(
    pocketConfig?.partnerRole ?? legacyConfig?.partnerRole ?? "laya_system1",
  );
  const [showApiKey, setShowApiKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  useEffect(() => {
    if (pocketConfig) {
      if (pocketConfig.endpointUrl !== undefined) setEndpointUrl(pocketConfig.endpointUrl);
      if (pocketConfig.apiKey !== undefined) setApiKey(pocketConfig.apiKey);
      if (pocketConfig.modelName !== undefined) setModelName(pocketConfig.modelName);
      if (pocketConfig.partnerRole !== undefined) setPartnerRole(pocketConfig.partnerRole);
    } else if (legacyConfig) {
      if (legacyConfig.endpointUrl !== undefined) setEndpointUrl(legacyConfig.endpointUrl);
      if (legacyConfig.apiKey !== undefined) setApiKey(legacyConfig.apiKey);
      if (legacyConfig.modelName !== undefined) setModelName(legacyConfig.modelName);
      if (legacyConfig.partnerRole !== undefined) setPartnerRole(legacyConfig.partnerRole);
    }
  }, [
    pocketConfig?.endpointUrl,
    pocketConfig?.apiKey,
    pocketConfig?.modelName,
    pocketConfig?.partnerRole,
    legacyConfig?.endpointUrl,
    legacyConfig?.apiKey,
    legacyConfig?.modelName,
    legacyConfig?.partnerRole,
  ]);

  const selectPreset = useCallback((preset: (typeof MODEL_PRESETS)[number]) => {
    setModelName(preset.id);
    setPartnerRole(preset.partnerRole);
  }, []);

  const handleToggleEnabled = useCallback(
    async (nextEnabled: boolean) => {
      const nextPocket: PocketServerConfig = {
        enabled: nextEnabled,
        endpointUrl: endpointUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        modelName: modelName.trim(),
        partnerRole,
      };
      await update({ pocketServer: nextPocket });
    },
    [apiKey, endpointUrl, modelName, partnerRole, update],
  );

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    setSaveStatus(null);
    try {
      const nextPocket: PocketServerConfig = {
        enabled,
        endpointUrl: endpointUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        modelName: modelName.trim(),
        partnerRole,
      };
      await update({ pocketServer: nextPocket });
      setSaveStatus("Saved");
      setTimeout(() => setSaveStatus(null), 2500);
    } catch {
      setSaveStatus("Failed to save");
    } finally {
      setIsSaving(false);
    }
  }, [apiKey, enabled, endpointUrl, modelName, partnerRole, update]);

  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionResult | null>(null);

  const handleTestConnection = useCallback(async () => {
    setIsTesting(true);
    setTestResult(null);
    const start = performance.now();
    const base = endpointUrl.trim().replace(/\/+$/, "");

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (apiKey.trim()) {
        headers["Authorization"] = `Bearer ${apiKey.trim()}`;
      }

      let response: Response;
      try {
        response = await fetch(`${base}/health`, { method: "GET", headers });
      } catch {
        try {
          response = await fetch(`${base}/v1/models`, { method: "GET", headers });
        } catch {
          throw new Error(`Cannot connect to ${base}. Make sure the Oorty Pocket Server is running.`);
        }
      }

      if (response.ok) {
        const data = await response.json();
        const latencyMs = Math.round(performance.now() - start);
        setTestResult({
          success: true,
          model: data.model ?? data.data?.[0]?.id ?? modelName,
          hardware: data.hardware_acceleration ?? data.hardware,
          latencyMs,
        });
        return;
      }

      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    } catch (err) {
      setTestResult({
        success: false,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsTesting(false);
    }
  }, [apiKey, endpointUrl, modelName]);

  const livePreviewPrompt = buildCompanionPromptContribution({
    enabled,
    endpointUrl: endpointUrl.trim(),
    modelName: modelName.trim(),
    partnerRole,
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-ui-lg font-semibold text-foreground">Oorty Pocket Server</h2>
        <p className="text-ui-base text-foreground-subtle">
          Connect to a phone-hosted or local on-device companion engine for offloaded processing and offline task support.
        </p>
      </div>

      <SettingsGroupCard>
        <SettingsRow
          label={
            <div className="flex items-center gap-2">
              <Smartphone className="size-4 text-primary" />
              <span>Enable Oorty Pocket Server Companion</span>
            </div>
          }
          description="Coordinate execution with a mobile phone or local on-device engine."
          control={<Switch checked={enabled} onCheckedChange={handleToggleEnabled} />}
        />
      </SettingsGroupCard>

      {/* Model Presets */}
      <div className="space-y-3">
        <h3 className="text-ui-base font-semibold text-foreground">Companion Model Preset</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {MODEL_PRESETS.map((preset) => {
            const isSelected = modelName === preset.id;
            const Icon = preset.icon;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectPreset(preset)}
                className={cn(
                  "flex flex-col text-left p-3.5 rounded-xl border transition-all",
                  isSelected
                    ? "border-primary bg-primary/5 text-foreground ring-1 ring-primary"
                    : "border-border hover:border-border-hover bg-surface text-foreground-subtle",
                )}
              >
                <div className="flex items-center gap-2 mb-1">
                  <Icon className={cn("size-4", isSelected ? "text-primary" : "text-foreground-subtle")} />
                  <span className="font-semibold text-ui-sm text-foreground">{preset.name}</span>
                </div>
                <span className="text-ui-xs text-foreground-subtle">{preset.subtitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Connection Endpoint Configuration */}
      <div className="space-y-3">
        <h3 className="text-ui-base font-semibold text-foreground">Connection Settings</h3>
        <div className="space-y-4 rounded-xl border border-border bg-surface p-4">
          <div className="space-y-1.5">
            <label className="text-ui-sm font-medium text-foreground">Endpoint URL</label>
            <Input
              value={endpointUrl}
              onChange={(e) => setEndpointUrl(e.target.value)}
              placeholder="http://192.168.1.x:8000 or http://localhost:8000"
            />
            <p className="text-ui-xs text-foreground-subtle">
              The HTTP address where Oorty Pocket Server or local companion is listening.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-ui-sm font-medium text-foreground">API Key (Optional)</label>
            <div className="relative">
              <Input
                type={showApiKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Bearer token if required by the companion server"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowApiKey(!showApiKey)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-foreground-subtle hover:text-foreground"
              >
                {showApiKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleTestConnection}
              disabled={isTesting || !endpointUrl.trim()}
              className="gap-2"
            >
              {isTesting ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              Test Connection
            </Button>

            <div className="flex items-center gap-2">
              {saveStatus ? (
                <span className="text-ui-xs text-foreground-subtle">{saveStatus}</span>
              ) : null}
              <Button type="button" size="sm" onClick={handleSave} disabled={isSaving}>
                {isSaving ? "Saving..." : "Save Configuration"}
              </Button>
            </div>
          </div>

          {testResult ? (
            <div
              className={cn(
                "flex items-start gap-2.5 p-3 rounded-lg text-ui-sm",
                testResult.success
                  ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                  : "bg-destructive/10 text-destructive border border-destructive/20",
              )}
            >
              {testResult.success ? (
                <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="size-4 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <p className="font-medium">
                  {testResult.success
                    ? `Connected successfully (${testResult.latencyMs}ms)`
                    : "Connection Failed"}
                </p>
                {testResult.success && testResult.model ? (
                  <p className="text-ui-xs opacity-90">Model: {testResult.model}</p>
                ) : null}
                {!testResult.success && testResult.error ? (
                  <p className="text-ui-xs opacity-90">{testResult.error}</p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Injected System Prompt Preview Card */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-ui-base font-semibold text-foreground">Injected System Prompt Preview</h3>
          <Badge variant={enabled ? "default" : "secondary"}>
            {enabled ? "Active in Model Prompt" : "Disabled"}
          </Badge>
        </div>
        <pre className="p-3.5 rounded-xl border border-border bg-surface-subtle text-ui-xs font-mono text-foreground-subtle whitespace-pre-wrap select-all">
          {enabled ? livePreviewPrompt.trim() : "(Pocket Server companion disabled — no prompt contribution)"}
        </pre>
      </div>
    </div>
  );
}
