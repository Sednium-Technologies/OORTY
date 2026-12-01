import { memo, useCallback } from "react";
import { SparklesIcon } from "lucide-react";
import { TID_V4_COMPOSER_HARNESS2_TOGGLE } from "@oorty/shared";
import { Button } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { useOptionalServices } from "@/hooks/useServices.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { useOortyIntl } from "@/i18n/IntlProvider.js";

function V4ComposerHarness2ToggleImpl({ disabled }: { disabled?: boolean }) {
  const services = useOptionalServices();
  if (!services) return null;
  return <V4ComposerHarness2ToggleMounted disabled={disabled} />;
}

function V4ComposerHarness2ToggleMounted({ disabled }: { disabled?: boolean }) {
  const { intl } = useOortyIntl();
  const { settings, update } = useSettings();
  const enabled = settings?.harness2?.enabled === true;
  const maxProposals = settings?.harness2?.maxProposals ?? 3;

  const handleToggle = useCallback(() => {
    void update({
      harness2: {
        enabled: !enabled,
        maxProposals,
      },
    });
  }, [enabled, maxProposals, update]);

  const label = intl.formatMessage({ id: "chat.toolbar.harness2.label" });
  const tooltip = intl.formatMessage({
    id: enabled
      ? "chat.toolbar.harness2.tooltip.enabled"
      : "chat.toolbar.harness2.tooltip.disabled",
  });

  return (
    <ControlHintTooltip title={tooltip}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        aria-pressed={enabled}
        aria-label={label}
        data-testid={TID_V4_COMPOSER_HARNESS2_TOGGLE}
        data-harness2-enabled={enabled ? "true" : "false"}
        data-composer-collapse-priority="3"
        onClick={handleToggle}
        className={cn(
          "group/harness2 h-7 w-fit justify-center gap-1 rounded-lg px-2 text-ui-base data-[composer-compact=true]:size-7 data-[composer-compact=true]:gap-0 data-[composer-compact=true]:p-0",
          enabled
            ? "bg-accent/60 text-foreground"
            : "text-foreground-subtle hover:text-foreground",
        )}
      >
        <SparklesIcon className="size-3.5 shrink-0" aria-hidden />
        <span className="inline whitespace-nowrap group-data-[composer-compact=true]/harness2:hidden">
          {label}
        </span>
      </Button>
    </ControlHintTooltip>
  );
}

export const V4ComposerHarness2Toggle = memo(V4ComposerHarness2ToggleImpl);
