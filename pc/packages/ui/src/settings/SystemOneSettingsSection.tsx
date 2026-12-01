import { useState, useCallback, useEffect } from "react";
import {
  Cpu,
  Zap,
  Shield,
  Activity,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  Eye,
  EyeOff,
  Sparkles,
  Sliders,
  Globe,
  Key,
} from "lucide-react";
import { type SystemOneConfig, type SystemOneVerdict } from "@oorty/shared";
import { useSettings } from "@/hooks/useSettingService.js";
import { useServices } from "@/hooks/useServices.js";
import { useOortyIntl } from "@/i18n/IntlProvider.js";
import { SettingsGroupCard, SettingsRow } from "@/settings/SettingsPageParts.js";
import { Switch } from "@/components/ui/switch.js";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { Badge } from "@/components/ui/badge.js";
import { cn } from "@/components/lib/utils.js";

export interface SystemOneSettingsSectionProps {
  workspacePath?: string | null;
  workspaceIdentity?: string;
}

interface TestRunResult {
  success: boolean;
  latencyMs?: number;
  model?: string;
  verdict?: SystemOneVerdict;
  raw?: string;
  error?: string;
}

const CLASSIFIER_MODEL_PRESETS = [
  {
    id: "minimaxai/minimax-m3.1-flash",
    providerId: "nvidia-nim",
    name: "MiniMax M3.1 Flash",
    providerName: "NVIDIA NIM",
    subtitle: "Fast MoE, 1M context, strong pre-turn classification",
    source: "registry" as const,
  },
  {
    id: "deepseek-v4.1-flash",
    providerId: "opencode",
    name: "DeepSeek V4.1 Flash",
    providerName: "OpenCode Zen",
    subtitle: "High-speed reasoning, precise task classification",
    source: "registry" as const,
  },
  {
    id: "baidu/ernie-5.5-flash-preview:free",
    providerId: "openrouter",
    name: "ERNIE 5.5 Flash Preview",
    providerName: "OpenRouter Free",
    subtitle: "Diverse provider fallback & rapid intent screening",
    source: "registry" as const,
  },
];

export function SystemOneSettingsSection(props: SystemOneSettingsSectionProps) {
  const { workspacePath, workspaceIdentity } = props;
  const { intl } = useOortyIntl();
  const { settings, update } = useSettings();
  const { credentialService, oortyAgentService } = useServices();

  const config = settings?.systemOne;
  const enabled = config?.enabled ?? false;

  const [enableFastPath, setEnableFastPath] = useState(config?.enableFastPathRouting ?? true);
  const [enableRiskScreening, setEnableRiskScreening] = useState(config?.enableRiskScreening ?? true);
  const [enableLogPruning, setEnableLogPruning] = useState(config?.enableLogPruning ?? true);

  const [source, setSource] = useState<"registry" | "custom">(config?.source ?? "registry");
  const [providerId, setProviderId] = useState(config?.providerId ?? "nvidia-nim");
  const [modelId, setModelId] = useState(config?.modelId ?? "minimaxai/minimax-m3.1-flash");
  const [baseUrl, setBaseUrl] = useState(config?.baseUrl ?? "");
  const [apiFormat, setApiFormat] = useState<"openai" | "anthropic">(config?.apiFormat ?? "openai");
  const [timeoutMs, setTimeoutMs] = useState(config?.timeoutMs ?? 10_000);
  const [maxOutputTokens, setMaxOutputTokens] = useState(config?.maxOutputTokens ?? 300);

  const [apiKey, setApiKey] = useState(config?.apiKey ?? "");
  const [showApiKey, setShowApiKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  // Load secure API key from credential service on mount
  useEffect(() => {
    credentialService
      ?.load("system_one:api_key")
      .then((storedKey) => {
        if (storedKey && storedKey.trim()) {
          setApiKey(storedKey.trim());
        }
      })
      .catch(() => undefined);
  }, [credentialService]);

  // Sync settings when loaded
  useEffect(() => {
    if (config) {
      if (config.enableFastPathRouting !== undefined) setEnableFastPath(config.enableFastPathRouting);
      if (config.enableRiskScreening !== undefined) setEnableRiskScreening(config.enableRiskScreening);
      if (config.enableLogPruning !== undefined) setEnableLogPruning(config.enableLogPruning);
      if (config.source !== undefined) setSource(config.source);
      if (config.providerId !== undefined) setProviderId(config.providerId);
      if (config.modelId !== undefined) setModelId(config.modelId);
      if (config.baseUrl !== undefined) setBaseUrl(config.baseUrl);
      if (config.apiFormat !== undefined) setApiFormat(config.apiFormat);
      if (config.timeoutMs !== undefined) setTimeoutMs(config.timeoutMs);
      if (config.maxOutputTokens !== undefined) setMaxOutputTokens(config.maxOutputTokens);
      if (config.apiKey !== undefined && config.apiKey) setApiKey(config.apiKey);
    }
  }, [
    config?.enableFastPathRouting,
    config?.enableRiskScreening,
    config?.enableLogPruning,
    config?.source,
    config?.providerId,
    config?.modelId,
    config?.baseUrl,
    config?.apiFormat,
    config?.timeoutMs,
    config?.maxOutputTokens,
    config?.apiKey,
  ]);

  const selectPreset = useCallback((preset: (typeof CLASSIFIER_MODEL_PRESETS)[number]) => {
    setModelId(preset.id);
    setProviderId(preset.providerId);
    setSource(preset.source);
  }, []);

  const buildDraftConfig = useCallback((): SystemOneConfig => {
    return {
      enabled,
      source,
      providerId: providerId.trim() || "nvidia-nim",
      modelId: modelId.trim() || "minimaxai/minimax-m3.1-flash",
      baseUrl: baseUrl.trim() || undefined,
      apiFormat,
      timeoutMs: Number(timeoutMs) || 10_000,
      maxOutputTokens: Number(maxOutputTokens) || 300,
      enableFastPathRouting: enableFastPath,
      enableRiskScreening,
      enableLogPruning,
    };
  }, [
    enabled,
    source,
    providerId,
    modelId,
    baseUrl,
    apiFormat,
    timeoutMs,
    maxOutputTokens,
    enableFastPath,
    enableRiskScreening,
    enableLogPruning,
  ]);

  const handleToggleEnabled = useCallback(
    async (nextEnabled: boolean) => {
      const next = buildDraftConfig();
      next.enabled = nextEnabled;
      await update({ systemOne: next });
    },
    [buildDraftConfig, update],
  );

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    setSaveStatus(null);
    try {
      const next = buildDraftConfig();
      // Store API key securely in credential storage if provided
      if (apiKey.trim()) {
        await credentialService?.save("system_one:api_key", apiKey.trim()).catch(() => undefined);
      }
      await update({ systemOne: next });
      setSaveStatus("Saved successfully");
      setTimeout(() => setSaveStatus(null), 2500);
    } catch {
      setSaveStatus("Failed to save settings");
    } finally {
      setIsSaving(false);
    }
  }, [apiKey, buildDraftConfig, credentialService, update]);

  // Live Test Classifier probe
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestRunResult | null>(null);

  const handleTestClassifier = useCallback(async () => {
    setIsTesting(true);
    setTestResult(null);

    const draft = buildDraftConfig();
    draft.enabled = true; // force enabled for test probe

    try {
      const testPrompt = "Can you help me write a quick binary search helper function in TypeScript?";
      const targetWorkspace = (workspacePath && workspacePath.trim()) || "";
      const result = await oortyAgentService.classifySystemOneTurn({
        workspacePath: targetWorkspace,
        workspaceIdentity,
        text: testPrompt,
        configOverride: draft,
      });

      setTestResult({
        success: true,
        latencyMs: result.latencyMs,
        model: `${result.model.providerId}/${result.model.modelId}`,
        verdict: result.verdict,
        raw: result.raw,
      });
    } catch (err) {
      setTestResult({
        success: false,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsTesting(false);
    }
  }, [buildDraftConfig, oortyAgentService, workspaceIdentity, workspacePath]);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-ui-base text-foreground-subtle">
          {intl.formatMessage({ id: "settings.systemOne.description" })}
        </p>
      </div>

      {/* Main Activation Switch */}
      <SettingsGroupCard>
        <SettingsRow
          label={
            <div className="flex items-center gap-2">
              <Cpu className="size-4 text-primary" />
              <span>Enable System 1 Classifier</span>
            </div>
          }
          description="Evaluate every user turn before System 2 execution to route fast tasks, prune context, and screen safety risks."
          control={<Switch checked={enabled} onCheckedChange={handleToggleEnabled} />}
        />
        <SettingsRow
          label={
            <div className="flex items-center gap-2">
              <Zap className="size-4 text-amber-500" />
              <span>Fast-Path Routing</span>
            </div>
          }
          description="Route trivial questions and short edits directly to high-throughput flash models to minimize latency and token spend."
          control={
            <Switch
              checked={enableFastPath}
              onCheckedChange={setEnableFastPath}
              disabled={!enabled}
            />
          }
        />
        <SettingsRow
          label={
            <div className="flex items-center gap-2">
              <Shield className="size-4 text-emerald-500" />
              <span>Safety & Risk Screening</span>
            </div>
          }
          description="Run low-latency pre-execution safety screening to catch destructive commands, credential leakage, or sandbox escape attempts."
          control={
            <Switch
              checked={enableRiskScreening}
              onCheckedChange={setEnableRiskScreening}
              disabled={!enabled}
            />
          }
        />
        <SettingsRow
          label={
            <div className="flex items-center gap-2">
              <Activity className="size-4 text-cyan-500" />
              <span>Token Pruning & Compaction</span>
            </div>
          }
          description="Identify and compact repetitive prompt blobs and verbose tool transcripts before sending to System 2."
          control={
            <Switch
              checked={enableLogPruning}
              onCheckedChange={setEnableLogPruning}
              disabled={!enabled}
            />
          }
        />
      </SettingsGroupCard>

      {/* Model Presets */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-ui-base font-semibold text-foreground flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <span>Recommended Classifier Models (2026 Production Presets)</span>
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {CLASSIFIER_MODEL_PRESETS.map((preset) => {
            const isSelected =
              source === preset.source &&
              providerId === preset.providerId &&
              modelId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectPreset(preset)}
                className={cn(
                  "flex flex-col text-left p-3.5 rounded-xl border transition-all",
                  isSelected
                    ? "border-primary bg-primary/5 text-foreground ring-1 ring-primary shadow-sm"
                    : "border-border hover:border-border-hover bg-surface text-foreground-subtle",
                )}
              >
                <div className="flex items-center justify-between gap-2 mb-1 w-full">
                  <span className="font-semibold text-ui-sm text-foreground">{preset.name}</span>
                  <Badge variant="outline" className="text-xs">
                    {preset.providerName}
                  </Badge>
                </div>
                <span className="text-ui-xs text-foreground-subtle">{preset.subtitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Configuration Details Card */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-ui-base font-semibold text-foreground flex items-center gap-2">
            <Sliders className="size-4 text-primary" />
            <span>Classifier Endpoint & Routing Details</span>
          </h3>
          <Button
            variant="outline"
            size="sm"
            onClick={handleTestClassifier}
            disabled={isTesting}
            className="gap-1.5"
          >
            {isTesting ? (
              <Loader2 className="size-3.5 animate-spin text-primary" />
            ) : (
              <RefreshCw className="size-3.5 text-primary" />
            )}
            Test Classifier
          </Button>
        </div>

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
                <div className="text-ui-xs text-foreground-subtle">e.g. nvidia-nim, opencode, openrouter</div>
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
                  <div className="text-ui-xs text-foreground-subtle">Custom OpenAI / Anthropic endpoint</div>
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
                <div className="text-ui-xs text-foreground-subtle">Stored in OS keychain / Tauri vault</div>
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
                <div className="text-ui-xs text-foreground-subtle">Timeout (ms) for pre-turn decision</div>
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
            <Button size="sm" onClick={handleSave} disabled={isSaving} className="gap-1.5">
              {isSaving && <Loader2 className="size-3.5 animate-spin" />}
              Save Classifier Settings
            </Button>
          </div>
        </SettingsGroupCard>

        {/* Live Diagnostics Card */}
        {testResult && (
          <div
            className={cn(
              "p-4 rounded-xl border flex flex-col gap-3",
              testResult.success
                ? "border-emerald-500/25 bg-emerald-500/5 text-foreground"
                : "border-destructive/25 bg-destructive/5 text-foreground",
            )}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {testResult.success ? (
                  <CheckCircle2 className="size-5 text-emerald-500 shrink-0" />
                ) : (
                  <XCircle className="size-5 text-destructive shrink-0" />
                )}
                <span className="font-semibold text-ui-base">
                  {testResult.success ? "System 1 Probe Succeeded" : "Classifier Probe Failed"}
                </span>
                {testResult.latencyMs !== undefined && (
                  <Badge variant="outline" className="border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
                    {testResult.latencyMs} ms
                  </Badge>
                )}
                {testResult.model && (
                  <Badge variant="secondary" className="text-xs">
                    {testResult.model}
                  </Badge>
                )}
              </div>
            </div>

            {testResult.success && testResult.verdict && (
              <div className="space-y-2 pt-1 border-t border-border/50">
                <div className="flex flex-wrap gap-2 text-ui-xs">
                  <Badge variant="outline">Intent: {testResult.verdict.intent}</Badge>
                  <Badge variant="outline">Complexity: {testResult.verdict.complexity}</Badge>
                  <Badge variant="outline">Risk: {testResult.verdict.risk}</Badge>
                  <Badge
                    variant={testResult.verdict.shouldFastPath ? "default" : "secondary"}
                    className={testResult.verdict.shouldFastPath ? "bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/30" : ""}
                  >
                    {testResult.verdict.shouldFastPath ? "Fast-Path Eligible" : "Standard Route"}
                  </Badge>
                  <Badge variant="outline">
                    Confidence: {Math.round((testResult.verdict.confidence ?? 0.5) * 100)}%
                  </Badge>
                </div>
                {testResult.verdict.reason && (
                  <p className="text-ui-xs text-foreground-subtle italic">
                    Reason: {testResult.verdict.reason}
                  </p>
                )}
              </div>
            )}

            {!testResult.success && testResult.error && (
              <p className="text-ui-xs text-destructive">{testResult.error}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
