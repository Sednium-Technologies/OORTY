import React from "react";

export interface CompanionHUDProps {
  name: string;
  state: "dormant" | "listening" | "reflecting" | "delegating" | "guarding";
  aifCoreCount: number;
  aifRingCount: number;
  recentReminders: Array<{ id: string; title: string; priority: string }>;
  onClose: () => void;
}

export const CompanionHUD: React.FC<CompanionHUDProps> = ({
  name,
  state,
  aifCoreCount,
  aifRingCount,
  recentReminders,
  onClose,
}) => {
  return (
    <aside
      className="w-80 h-full bg-card border-l border-border flex flex-col font-sans text-foreground"
      aria-label="Ort Companion HUD"
    >
      {/* Top Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center space-x-2">
          {/* Inseparable Brand Pair: Orange dot + Milk White text */}
          <span className="w-2 h-2 rounded-full bg-primary" />
          <span className="font-mono text-ui-xs uppercase tracking-wider text-foreground">
            {name} // {state}
          </span>
        </div>
        <button
          onClick={onClose}
          className="text-foreground-subtle hover:text-foreground font-mono text-ui-xs transition-colors p-2 min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded"
          aria-label="Close Companion HUD"
        >
          [ESC]
        </button>
      </div>

      {/* AIF Memory Section */}
      <div className="p-4 border-b border-border space-y-2">
        <h3 className="font-mono text-ui-xs uppercase tracking-wider text-foreground-subtle">
          Cognitive Memory (AIF v4.1)
        </h3>
        <div className="grid grid-cols-2 gap-2 text-ui-xs font-mono">
          <div className="p-2 bg-background border border-border rounded">
            <span className="text-foreground-subtle block">INT16_CORE</span>
            <span className="text-primary font-bold text-ui-sm">{aifCoreCount} blocks</span>
          </div>
          <div className="p-2 bg-background border border-border rounded">
            <span className="text-foreground-subtle block">INT8_RING</span>
            <span className="text-foreground font-bold text-ui-sm">{aifRingCount} blocks</span>
          </div>
        </div>
      </div>

      {/* Reminders List */}
      <div className="p-4 flex-1 overflow-y-auto space-y-3">
        <h3 className="font-mono text-ui-xs uppercase tracking-wider text-foreground-subtle">
          Active Reminders
        </h3>
        {recentReminders.length === 0 ? (
          <p className="text-ui-xs text-foreground-subtlest italic">No pending reminders</p>
        ) : (
          recentReminders.map((r) => (
            <div
              key={r.id}
              className="p-2.5 bg-background border border-border rounded text-ui-xs flex justify-between items-center"
            >
              <span className="text-foreground truncate pr-2">{r.title}</span>
              <span className="font-mono text-ui-xs uppercase text-primary">
                [{r.priority}]
              </span>
            </div>
          ))
        )}
      </div>

      {/* Footer Notice */}
      <div className="p-3 border-t border-border text-center font-mono text-ui-xs text-foreground-subtle">
        SEDNIUM // SOVEREIGN RUNTIME
      </div>
    </aside>
  );
};
