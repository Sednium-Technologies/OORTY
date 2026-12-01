import { useCallback, useEffect, useState } from "react";
import { Link2, Check, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import type { CliAgentInfo } from "@oorty/shared";
import { cn } from "@/components/lib/utils.js";

const STORAGE_KEY = "oorty-linked-agents";

function readLinkedAgents(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLinkedAgents(ids: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {}
}

export function AgentLinkerButtonGroup() {
  const platform = usePlatform();
  const [agents, setAgents] = useState<CliAgentInfo[]>([]);
  const [linkedAgentIds, setLinkedAgentIds] = useState<string[]>(readLinkedAgents);
  const [loading, setLoading] = useState(false);

  const refreshAgents = useCallback(async () => {
    const listFn = platform.oortyNative?.listCliAgents;
    if (typeof listFn !== "function") return;
    setLoading(true);
    try {
      const list = await listFn();
      if (Array.isArray(list)) {
        setAgents(list);
      }
    } catch {
      setAgents([]);
    } finally {
      setLoading(false);
    }
  }, [platform]);

  useEffect(() => {
    void refreshAgents();
  }, [refreshAgents]);

  const toggleAgent = (agent: CliAgentInfo) => {
    if (agent.status !== "running" && !agent.installed) {
      return;
    }
    setLinkedAgentIds((prev) => {
      const next = prev.includes(agent.id)
        ? prev.filter((id) => id !== agent.id)
        : [...prev, agent.id];
      writeLinkedAgents(next);
      return next;
    });
  };

  const activeLinkedCount = linkedAgentIds.filter(
    (id) => agents.find((a) => a.id === id)?.status === "running",
  ).length;

  const totalLinkedCount = linkedAgentIds.length;

  return (
    <DropdownMenu>
      <ControlHintTooltip title="Link CLI agents" side="bottom" align="center">
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className={cn(
              "h-8 px-2 gap-1.5 transition-colors relative",
              totalLinkedCount > 0
                ? "text-neutral-200 hover:text-white"
                : "text-neutral-600 dark:text-neutral-400 hover:text-[#EC5E27]",
            )}
          >
            <Link2 className={cn("size-4", totalLinkedCount > 0 ? "text-[#EC5E27]" : "")} />
            <span className="text-xs hidden md:inline">Agents</span>
            {totalLinkedCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10px] font-bold bg-[#EC5E27] text-white">
                {activeLinkedCount > 0 ? activeLinkedCount : totalLinkedCount}
              </span>
            )}
          </Button>
        </DropdownMenuTrigger>
      </ControlHintTooltip>
      <DropdownMenuContent
        align="end"
        className="w-64 bg-neutral-950/95 backdrop-blur-md border border-neutral-800 text-neutral-200 shadow-xl p-1.5"
      >
        <div className="flex items-center justify-between px-2 py-1.5">
          <DropdownMenuLabel className="p-0 text-xs font-semibold text-neutral-400 uppercase tracking-wider">
            Linked CLI Agents
          </DropdownMenuLabel>
          <Button
            variant="ghost"
            size="icon"
            className="size-5 rounded text-neutral-500 hover:text-neutral-300"
            onClick={(e) => {
              e.preventDefault();
              void refreshAgents();
            }}
          >
            <RefreshCw className={cn("size-3", loading ? "animate-spin" : "")} />
          </Button>
        </div>
        <DropdownMenuSeparator className="bg-neutral-800" />
        <div className="max-h-60 overflow-y-auto space-y-0.5 py-1">
          {agents.length === 0 ? (
            <div className="px-2 py-4 text-center text-xs text-neutral-500">
              No external CLI agents detected
            </div>
          ) : (
            agents.map((agent) => {
              const isLinked = linkedAgentIds.includes(agent.id);
              const isActive = agent.status === "running";
              const isInstalled = agent.installed || agent.status === "idle";

              let statusColor = "bg-neutral-600";
              let statusText = "Not installed";
              if (isActive) {
                statusColor = "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]";
                statusText = "Active / Running";
              } else if (isInstalled) {
                statusColor = "bg-amber-500";
                statusText = "Idle / Installed";
              }

              return (
                <DropdownMenuItem
                  key={agent.id}
                  onClick={(e) => {
                    e.preventDefault();
                    toggleAgent(agent);
                  }}
                  disabled={!isInstalled && !isActive}
                  className={cn(
                    "flex items-center justify-between px-2 py-1.5 rounded-md cursor-pointer text-xs transition-colors",
                    isLinked
                      ? "bg-[#EC5E27]/10 text-neutral-100 font-medium"
                      : "text-neutral-300 hover:bg-neutral-800/60",
                    !isInstalled && !isActive && "opacity-40 cursor-not-allowed",
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={cn("size-2 rounded-full shrink-0", statusColor)} title={statusText} />
                    <span className="truncate">{agent.displayName}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {agent.version && (
                      <span className="text-[10px] text-neutral-500 font-mono">
                        v{agent.version}
                      </span>
                    )}
                    <div
                      className={cn(
                        "size-4 rounded border flex items-center justify-center transition-colors",
                        isLinked
                          ? "bg-[#EC5E27] border-[#EC5E27] text-white"
                          : "border-neutral-700 bg-neutral-900",
                      )}
                    >
                      {isLinked && <Check className="size-3" strokeWidth={3} />}
                    </div>
                  </div>
                </DropdownMenuItem>
              );
            })
          )}
        </div>
        <DropdownMenuSeparator className="bg-neutral-800" />
        <div className="px-2 py-1 text-[11px] text-neutral-500 flex items-center justify-between">
          <span>{linkedAgentIds.length} linked</span>
          <span className="text-neutral-400 font-mono">{activeLinkedCount} active</span>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
