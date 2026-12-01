import type { OrchestratorConfig } from "@oorty/shared";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.js";
import { useOortyIntl } from "@/i18n/IntlProvider.js";
import type { ModelSelectGroup } from "@/ModelConfigSelect.js";
import { OrchestratorSettingsPanel } from "@/settings/OrchestratorSettingsPanel.js";

export function OrchestratorConfigDialog({
  open,
  onOpenChange,
  config,
  groups,
  disabled,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: OrchestratorConfig;
  groups: readonly ModelSelectGroup[];
  disabled?: boolean;
  onChange: (next: OrchestratorConfig) => void;
}) {
  const { intl } = useOortyIntl();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader className="sr-only">
          <DialogTitle>{intl.formatMessage({ id: "settings.orchestrator.title" })}</DialogTitle>
          <DialogDescription>
            {intl.formatMessage({ id: "settings.orchestrator.description" })}
          </DialogDescription>
        </DialogHeader>
        <OrchestratorSettingsPanel
          config={config}
          disabled={disabled}
          groups={groups}
          onChange={onChange}
        />
      </DialogContent>
    </Dialog>
  );
}
