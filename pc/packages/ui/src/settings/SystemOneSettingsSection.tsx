import { useState, useCallback, useEffect } from "react";
import { Loader2, RefreshCw, Sliders } from "lucide-react";
import { type SystemOneConfig } from "@oorty/shared";
import { useSettings } from "@/hooks/useSettingService.js";
import { useServices } from "@/hooks/useServices.js";
import { useOortyIntl } from "@/i18n/IntlProvider.js";
import { Button } from "@/components/ui/button.js";
import {
  SystemOneDiagnosticsCard,
  SystemOneModelPresets,
  SystemOneTogglesCard,
  type ClassifierModelPreset,
  type TestRunResult,
} from "@/settings/SystemOneSettingsCards.js";
import { SystemOneEndpointCard } from "@/settings/SystemOneEndpointCard.js";

export interface SystemOneSettingsSectionProps {
  workspacePath?: string | null;
  workspaceIdentity?: string;
}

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

  const selectPreset = useCallback((preset: ClassifierModelPreset) => {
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

      <SystemOneTogglesCard
        enabled={enabled}
        enableFastPath={enableFastPath}
        enableRiskScreening={enableRiskScreening}
        enableLogPruning={enableLogPruning}
        onToggleEnabled={handleToggleEnabled}
        onToggleFastPath={setEnableFastPath}
        onToggleRiskScreening={setEnableRiskScreening}
        onToggleLogPruning={setEnableLogPruning}
      />

      <SystemOneModelPresets
        source={source}
        providerId={providerId}
        modelId={modelId}
        onSelectPreset={selectPreset}
      />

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

        <SystemOneEndpointCard
          source={source}
          setSource={setSource}
          providerId={providerId}
          setProviderId={setProviderId}
          modelId={modelId}
          setModelId={setModelId}
          baseUrl={baseUrl}
          setBaseUrl={setBaseUrl}
          apiFormat={apiFormat}
          setApiFormat={setApiFormat}
          apiKey={apiKey}
          setApiKey={setApiKey}
          showApiKey={showApiKey}
          setShowApiKey={setShowApiKey}
          timeoutMs={timeoutMs}
          setTimeoutMs={setTimeoutMs}
          isSaving={isSaving}
          saveStatus={saveStatus}
          onSave={handleSave}
        />

        {testResult && <SystemOneDiagnosticsCard testResult={testResult} />}
      </div>
    </div>
  );
}
