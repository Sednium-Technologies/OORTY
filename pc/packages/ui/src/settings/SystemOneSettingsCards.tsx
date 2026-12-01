import {
  Cpu,
  Zap,
  Shield,
  Activity,
  CheckCircle2,
  XCircle,
  Sparkles,
} from "lucide-react";
import { type SystemOneVerdict } from "@oorty/shared";
import { SettingsGroupCard, SettingsRow } from "@/settings/SettingsPageParts.js";
import { Switch } from "@/components/ui/switch.js";
import { Badge } from "@/components/ui/badge.js";
import { cn } from "@/components/lib/utils.js";

export interface TestRunResult {
  success: boolean;
  latencyMs?: number;
  model?: string;
  verdict?: SystemOneVerdict;
  raw?: string;
  error?: string;
}

export const CLASSIFIER_MODEL_PRESETS = [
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

export type ClassifierModelPreset = (typeof CLASSIFIER_MODEL_PRESETS)[number];

interface SystemOneTogglesCardProps {
  enabled: boolean;
  enableFastPath: boolean;
  enableRiskScreening: boolean;
  enableLogPruning: boolean;
  onToggleEnabled: (next: boolean) => void;
  onToggleFastPath: (next: boolean) => void;
  onToggleRiskScreening: (next: boolean) => void;
  onToggleLogPruning: (next: boolean) => void;
}

export function SystemOneTogglesCard({
  enabled,
  enableFastPath,
  enableRiskScreening,
  enableLogPruning,
  onToggleEnabled,
  onToggleFastPath,
  onToggleRiskScreening,
  onToggleLogPruning,
}: SystemOneTogglesCardProps) {
  return (
    <SettingsGroupCard>
      <SettingsRow
        label={
          <div className="flex items-center gap-2">
            <Cpu className="size-4 text-primary" />
            <span>Enable System 1 Classifier</span>
          </div>
        }
        description="Evaluate every user turn before System 2 execution to route fast tasks, prune context, and screen safety risks."
        control={<Switch checked={enabled} onCheckedChange={onToggleEnabled} />}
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
            onCheckedChange={onToggleFastPath}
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
            onCheckedChange={onToggleRiskScreening}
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
            onCheckedChange={onToggleLogPruning}
            disabled={!enabled}
          />
        }
      />
    </SettingsGroupCard>
  );
}

interface SystemOneModelPresetsProps {
  source: "registry" | "custom";
  providerId: string;
  modelId: string;
  onSelectPreset: (preset: ClassifierModelPreset) => void;
}

export function SystemOneModelPresets({
  source,
  providerId,
  modelId,
  onSelectPreset,
}: SystemOneModelPresetsProps) {
  return (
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
              onClick={() => onSelectPreset(preset)}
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
  );
}

export function SystemOneDiagnosticsCard({ testResult }: { testResult: TestRunResult }) {
  return (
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
            <Badge
              variant="outline"
              className="border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
            >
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
              className={
                testResult.verdict.shouldFastPath
                  ? "bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/30"
                  : ""
              }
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
  );
}
