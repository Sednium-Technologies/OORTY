import type { OrchestratorConfig, ModelSelection } from "@oorty/shared";
import { DEFAULT_ORCHESTRATOR_CONFIG } from "@oorty/shared";
import { encodeCustomModelValue } from "@/lib/oortyCustomModelValue.js";
import { parseModelPickerValue } from "@/lib/oortySessionProjection.js";
import type { ModelSelectGroup } from "@/ModelConfigSelect.js";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.js";
import { Switch } from "@/components/ui/switch.js";
import { useOortyIntl } from "@/i18n/IntlProvider.js";

function selectionValue(selection: ModelSelection | null | undefined): string {
  return selection ? encodeCustomModelValue(selection.providerId, selection.modelId) : "";
}

function parseSelection(value: string): ModelSelection | null {
  try {
    const selection = parseModelPickerValue(value);
    return selection.providerId && selection.modelId ? selection : null;
  } catch {
    return null;
  }
}

function sameModel(left: ModelSelection, right: ModelSelection): boolean {
  return left.providerId === right.providerId && left.modelId === right.modelId;
}

export function OrchestratorSettingsPanel({
  config,
  disabled,
  groups,
  onChange,
}: {
  config: OrchestratorConfig;
  disabled?: boolean;
  groups: readonly ModelSelectGroup[];
  onChange: (next: OrchestratorConfig) => void;
}) {
  const { intl } = useOortyIntl();
  const options = groups.flatMap((group) => group.items);
  const leaderValue = selectionValue(config.leader);

  return (
    <section className="space-y-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-ui-base font-medium text-foreground">
            {intl.formatMessage({ id: "settings.orchestrator.title" })}
          </h3>
          <p className="mt-1 text-ui-sm text-foreground-subtle">
            {intl.formatMessage({ id: "settings.orchestrator.description" })}
          </p>
        </div>
        <Switch
          checked={config.enabled}
          disabled={disabled}
          onCheckedChange={(enabled) =>
            onChange({
              ...config,
              enabled,
              leader: enabled
                ? (config.leader ?? parseSelection(options[0]?.value ?? "") ?? null)
                : config.leader,
            })
          }
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5 text-ui-sm">
          <span className="font-medium text-foreground">
            {intl.formatMessage({ id: "settings.orchestrator.leader" })}
          </span>
          <Select
            value={leaderValue}
            disabled={disabled || !config.enabled}
            onValueChange={(value) => {
              const selection = parseSelection(value);
              if (selection) onChange({ ...config, leader: selection });
            }}
          >
            <SelectTrigger>
              <SelectValue
                placeholder={intl.formatMessage({ id: "settings.orchestrator.selectModel" })}
              />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={`leader:${option.key}`} value={option.value}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <label className="space-y-1.5 text-ui-sm">
          <span className="font-medium text-foreground">
            {intl.formatMessage({ id: "settings.orchestrator.maxConcurrency" })}
          </span>
          <Input
            type="number"
            min={1}
            max={8}
            value={config.maxConcurrency}
            disabled={disabled || !config.enabled}
            onChange={(event) => {
              const next = Number(event.target.value);
              onChange({
                ...config,
                maxConcurrency: Number.isFinite(next)
                  ? Math.min(8, Math.max(1, Math.trunc(next)))
                  : DEFAULT_ORCHESTRATOR_CONFIG.maxConcurrency,
              });
            }}
          />
        </label>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-ui-sm font-medium text-foreground">
            {intl.formatMessage({ id: "settings.orchestrator.pool" })}
          </span>
          {config.subagents.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => onChange({ ...config, subagents: [] })}
            >
              {intl.formatMessage({ id: "settings.orchestrator.clearPool" })}
            </Button>
          ) : null}
        </div>
        <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
          {options.map((option) => {
            const selection = parseSelection(option.value);
            if (!selection) return null;
            const checked = config.subagents.some((candidate) => sameModel(candidate, selection));
            return (
              <label
                key={`pool:${option.key}`}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-ui-sm hover:bg-hover"
              >
                <input
                  type="checkbox"
                  className="size-4"
                  checked={checked}
                  disabled={disabled || !config.enabled}
                  onChange={(event) => {
                    onChange({
                      ...config,
                      subagents: event.target.checked
                        ? [...config.subagents, selection]
                        : config.subagents.filter((candidate) => !sameModel(candidate, selection)),
                    });
                  }}
                />
                <span className="min-w-0 flex-1 truncate">{option.name}</span>
              </label>
            );
          })}
        </div>
        <p className="text-ui-xs text-foreground-subtle">
          {intl.formatMessage({ id: "settings.orchestrator.poolHint" })}
        </p>
      </div>

      {config.enabled && !config.leader ? (
        <p className="text-ui-sm text-destructive">
          {intl.formatMessage({ id: "settings.orchestrator.leaderRequired" })}
        </p>
      ) : null}
    </section>
  );
}
