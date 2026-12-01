import type React from "react";
import { useState } from "react";
import type { OortsMissionCard } from "@oorty/shared";

export interface OortsTelemetryDeckProps {
  cards: OortsMissionCard[];
  onPauseSwarm?: () => void;
  onAbortSwarm?: () => void;
  onResolvePermission?: (cardId: string, requestId: string, decision: "allowed_once" | "allowed_session" | "denied") => void;
  terminalLogs?: string[];
}

export const OortsTelemetryDeck: React.FC<OortsTelemetryDeckProps> = ({
  cards,
  onPauseSwarm,
  onAbortSwarm,
  onResolvePermission,
  terminalLogs = [],
}) => {
  const [activeTab, setActiveTab] = useState<"matrix" | "trace" | "terminal">("matrix");

  const activeCount = cards.filter((c) => c.state === "working" || c.state === "ready").length;
  const pendingPermissions = cards.flatMap((c) =>
    c.permissionRequests
      .filter((r) => r.status === "pending")
      .map((r) => ({ cardId: c.id, request: r }))
  );

  return (
    <div className="w-full bg-card border border-border rounded font-mono text-foreground flex flex-col my-3 overflow-hidden shadow-sm">
      {/* Top Deck Bar */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-background border-b border-border">
        <div className="flex items-center space-x-3">
          <span className="w-2.5 h-2.5 rounded-full bg-primary" />
          <span className="text-ui-xs uppercase tracking-wider font-bold text-foreground">
            OORTS SWARM MATRIX // ACTIVE: {activeCount} WORKERS
          </span>
        </div>
        <div className="flex items-center space-x-2 text-ui-xs">
          <div className="flex rounded border border-border overflow-hidden mr-2">
            <button
              onClick={() => setActiveTab("matrix")}
              className={`px-2.5 py-1 text-ui-xs uppercase transition-colors ${
                activeTab === "matrix" ? "bg-primary text-background font-bold" : "text-foreground-subtle hover:text-foreground"
              }`}
            >
              Matrix
            </button>
            <button
              onClick={() => setActiveTab("trace")}
              className={`px-2.5 py-1 text-ui-xs uppercase transition-colors ${
                activeTab === "trace" ? "bg-primary text-background font-bold" : "text-foreground-subtle hover:text-foreground"
              }`}
            >
              Trace
            </button>
            <button
              onClick={() => setActiveTab("terminal")}
              className={`px-2.5 py-1 text-ui-xs uppercase transition-colors ${
                activeTab === "terminal" ? "bg-primary text-background font-bold" : "text-foreground-subtle hover:text-foreground"
              }`}
            >
              Logs ({terminalLogs.length})
            </button>
          </div>
          {onPauseSwarm && (
            <button
              onClick={onPauseSwarm}
              className="px-2 py-1 border border-border rounded text-foreground hover:bg-background-subtle transition-colors"
            >
              [PAUSE ALL]
            </button>
          )}
          {onAbortSwarm && (
            <button
              onClick={onAbortSwarm}
              className="px-2 py-1 border border-border text-primary hover:bg-primary/10 rounded transition-colors"
            >
              [ABORT]
            </button>
          )}
        </div>
      </div>

      {/* Permission Approval Interception Banner (if any card is in needs_you) */}
      {pendingPermissions.length > 0 && (
        <div className="bg-background-subtle border-b border-border p-3 space-y-2">
          {pendingPermissions.map(({ cardId, request }) => (
            <div
              key={request.requestId}
              className="border border-primary/50 bg-card p-3 rounded text-ui-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-primary uppercase">
                  PERMISSION REQUIRED // {request.riskLevel.toUpperCase()} RISK TOOL INVOCATION
                </span>
                <span className="text-foreground-subtle">AGENT: {request.agentId}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-ui-xs font-mono">
                <div>
                  <span className="text-foreground-subtle">TOOL:</span>{" "}
                  <span className="text-foreground font-bold">{request.toolName}</span>
                </div>
                <div>
                  <span className="text-foreground-subtle">JUSTIFICATION:</span>{" "}
                  <span className="text-foreground">{request.justification || "No justification provided"}</span>
                </div>
              </div>
              <div className="p-2 bg-background border border-border rounded text-ui-xs overflow-x-auto text-foreground-subtle">
                <code>{JSON.stringify(request.parameters)}</code>
              </div>
              <div className="flex items-center justify-end space-x-2 pt-1">
                <button
                  onClick={() => onResolvePermission?.(cardId, request.requestId, "allowed_once")}
                  className="px-3 py-1 bg-primary text-background font-bold rounded hover:opacity-90"
                >
                  [ALLOW ONCE]
                </button>
                <button
                  onClick={() => onResolvePermission?.(cardId, request.requestId, "allowed_session")}
                  className="px-3 py-1 border border-primary text-primary rounded hover:bg-primary/10"
                >
                  [ALLOW FOR SESSION]
                </button>
                <button
                  onClick={() => onResolvePermission?.(cardId, request.requestId, "denied")}
                  className="px-3 py-1 border border-border text-foreground-subtle hover:text-foreground rounded"
                >
                  [DENY ACTION]
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tab 1: Swarm Matrix Grid */}
      {activeTab === "matrix" && (
        <div className="overflow-x-auto" role="table" aria-label="Oorts Swarm Matrix">
          <div className="min-w-[640px] text-left text-ui-xs font-mono">
            {/* Header row */}
            <div
              className="grid grid-cols-[1.5fr_1fr_1fr_1fr_1.5fr] border-b border-border bg-background-subtle/50 text-foreground-subtle py-2 px-3 font-semibold"
              role="row"
            >
              <div role="columnheader">CARD / WORKER ID</div>
              <div role="columnheader">ROLE</div>
              <div role="columnheader">STATUS</div>
              <div role="columnheader">TURNS</div>
              <div role="columnheader">VERIFICATION</div>
            </div>

            {/* Body rows */}
            <div role="rowgroup">
              {cards.length === 0 ? (
                <div className="py-4 text-center text-foreground-subtle italic" role="row">
                  No active mission cards in swarm
                </div>
              ) : (
                cards.map((card) => {
                  const stateColor =
                    card.state === "verified"
                      ? "text-primary font-bold"
                      : card.state === "failed" || card.state === "cancelled"
                        ? "text-foreground-subtle"
                        : card.state === "needs_you"
                          ? "text-primary font-bold underline"
                          : card.state === "working"
                            ? "text-foreground font-bold"
                            : "text-foreground-subtle";

                  return (
                    <div
                      key={card.id}
                      className="grid grid-cols-[1.5fr_1fr_1fr_1fr_1.5fr] border-b border-border/50 hover:bg-background-subtle/30 py-2.5 px-3 items-center"
                      role="row"
                    >
                      <div role="cell" className="font-semibold text-foreground">
                        <div>{card.title}</div>
                        <div className="text-ui-xs text-foreground-subtle font-normal">
                          {card.id} ({card.assignedAgentId || "unassigned"})
                        </div>
                      </div>
                      <div role="cell" className="uppercase text-foreground-subtle">
                        {card.assignedRole}
                      </div>
                      <div role="cell" className={`uppercase ${stateColor}`}>
                        [{card.state}]
                      </div>
                      <div role="cell" className="text-foreground">
                        {card.turnCount} / {card.maxTurns}
                      </div>
                      <div role="cell" className="text-ui-xs">
                        {card.receipt ? (
                          <span className={card.receipt.status === "verified" ? "text-primary font-bold" : "text-foreground-subtle"}>
                            {card.receipt.status.toUpperCase()} (exit {card.receipt.exitCode}, {card.receipt.durationMs}ms)
                          </span>
                        ) : (
                          <span className="text-foreground-subtle truncate block max-w-xs">
                            {card.verificationCommand || "none"}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Trace Waterfall */}
      {activeTab === "trace" && (
        <div className="p-4 space-y-2 text-ui-xs">
          {cards.map((card) => {
            const widthPct = Math.min(100, Math.max(15, (card.turnCount / Math.max(1, card.maxTurns)) * 100));
            return (
              <div key={card.id} className="space-y-1">
                <div className="flex justify-between text-ui-xs text-foreground-subtle">
                  <span>{card.title} ({card.assignedRole})</span>
                  <span className="font-bold text-foreground">[{card.state.toUpperCase()}]</span>
                </div>
                <div className="w-full bg-background border border-border h-4 rounded overflow-hidden">
                  <div
                    className={`h-full ${
                      card.state === "verified"
                        ? "bg-primary"
                        : card.state === "failed" || card.state === "cancelled"
                          ? "bg-foreground-subtlest"
                          : "bg-primary/70"
                    } transition-all duration-300`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 3: Terminal Logs View */}
      {activeTab === "terminal" && (
        <div className="p-3 bg-background text-foreground font-mono text-ui-xs h-48 overflow-y-auto space-y-1 border-t border-border">
          {terminalLogs.length === 0 ? (
            <div className="text-foreground-subtle italic">No console logs recorded yet.</div>
          ) : (
            terminalLogs.map((log, idx) => (
              <div key={idx} className="whitespace-pre-wrap leading-tight text-foreground-subtle">
                {log}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
