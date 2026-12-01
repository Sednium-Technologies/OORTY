import React from "react";

export interface SwarmForkDividerProps {
  traceId: string;
  workerCount: number;
  topology?: string;
  watchdogSeconds?: number;
  isExpanded: boolean;
  onToggleExpand: () => void;
}

export const SwarmForkDivider: React.FC<SwarmForkDividerProps> = ({
  traceId,
  workerCount,
  topology = "SUPERVISED_ISOLATION",
  watchdogSeconds = 300,
  isExpanded,
  onToggleExpand,
}) => {
  return (
    <div className="my-3 font-mono text-ui-xs">
      <div className="flex items-center space-x-2 border-t border-b border-border py-2 px-3 bg-card/60">
        <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
        <span className="font-bold text-primary">[SWARM_FORK]</span>
        <span className="text-foreground">
          DISPATCHING OORTS FLEET ({workerCount} WORKERS) // TOPOLOGY: {topology.toUpperCase()}
        </span>
        <span className="text-foreground-subtlest">|</span>
        <span className="text-foreground-subtle truncate">TRACE_ID: {traceId}</span>
        <span className="text-foreground-subtlest">|</span>
        <span className="text-primary/90 font-mono">WATCHDOG: {watchdogSeconds}S</span>
        <div className="flex-1" />
        <button
          onClick={onToggleExpand}
          className="text-primary hover:underline uppercase tracking-wider font-mono text-ui-xs px-2 py-0.5 rounded border border-border bg-background"
        >
          {isExpanded ? "[COLLAPSE TELEMETRY]" : "[EXPAND TELEMETRY]"}
        </button>
      </div>
    </div>
  );
};
