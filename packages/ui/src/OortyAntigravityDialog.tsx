import { memo, useEffect, useState, useCallback } from "react";
import { Sparkles, Key, CheckCircle, RefreshCw, Activity, ShieldCheck } from "lucide-react";
import { logger } from "@/logger.js";
import { Button } from "@/components/ui/button.js";
import { Badge } from "@/components/ui/badge.js";
import { Input } from "@/components/ui/input.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.js";

interface AntigravityModel {
  id: string;
  name: string;
  displayName: string;
  description: string;
  inputTokenLimit: number;
}

interface AntigravityStatus {
  authenticated: boolean;
  source: string;
  models: AntigravityModel[];
  quota: {
    tier: string;
    remainingRequests?: number;
    remainingTokens?: number;
    resetTime?: string;
    lastUpdated: number;
  };
  error?: string;
}

export const OortyAntigravityDialog = memo(function OortyAntigravityDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [status, setStatus] = useState<AntigravityStatus | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [loading, setLoading] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const oorty = (window as any).oorty;
      if (!oorty?.antigravity) return;
      const s: AntigravityStatus = await oorty.antigravity.getStatus();
      setStatus(s);
    } catch (e) {
      logger.warn("Antigravity status unavailable", e);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    fetchStatus();
  }, [open, fetchStatus]);

  const handleSaveApiKey = async () => {
    if (!apiKeyInput.trim()) return;
    setLoading(true);
    try {
      const oorty = (window as any).oorty;
      if (oorty?.antigravity) {
        await oorty.antigravity.setApiKey(apiKeyInput.trim());
        setApiKeyInput("");
        await fetchStatus();
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-[#FDFBF7] dark:bg-[#181818] border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 font-sans max-h-[85vh] flex flex-col">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <Sparkles className="w-5 h-5 text-[#EC5E27]" />
            <DialogTitle className="text-xl font-bold tracking-tight">
              Google Antigravity & Gemini Integration
            </DialogTitle>
          </div>
          <DialogDescription className="text-neutral-600 dark:text-neutral-400 text-sm">
            Detects an authorized Google credential from Gemini/Antigravity-compatible local files
            or an API key, then verifies the Gemini model catalog. It does not claim Antigravity
            plan entitlement.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 overflow-y-auto flex-1 pr-1">
          {/* Status & Quota Banner */}
          <div className="p-3 rounded-xl bg-white dark:bg-[#202020] border border-neutral-200 dark:border-neutral-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">Session Status:</span>
                {status?.authenticated ? (
                  <Badge
                    variant="outline"
                    className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1 text-[11px]"
                  >
                    <CheckCircle className="w-3 h-3" />
                    Connected via {status.source}
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 text-[11px]"
                  >
                    No Local Session
                  </Badge>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-neutral-100 dark:border-neutral-800">
              <div>
                <span className="text-neutral-500 text-[11px] block">Quota Tier</span>
                <span className="font-semibold text-[#EC5E27]">
                  {status?.quota.tier || "Standard"}
                </span>
              </div>
              <div>
                <span className="text-neutral-500 text-[11px] block">Remaining Requests</span>
                <span className="font-semibold">
                  {status?.quota.remainingRequests ?? "High / Unlimited"}
                </span>
              </div>
            </div>
          </div>

          {/* Model Roster */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#EC5E27]" />
                Available Antigravity Models ({status?.models.length || 0}):
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={fetchStatus}
                className="h-6 px-1.5 text-[11px] gap-1 text-neutral-500 hover:text-[#EC5E27]"
              >
                <RefreshCw className="w-3 h-3" />
                Refresh
              </Button>
            </label>

            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {(status?.models || []).map((m) => (
                <div
                  key={m.id}
                  className="p-2 rounded-lg bg-neutral-50 dark:bg-[#222222] border border-neutral-200/70 dark:border-neutral-800 flex items-center justify-between"
                >
                  <div>
                    <div className="font-medium text-xs text-neutral-800 dark:text-neutral-200">
                      {m.displayName}
                    </div>
                    <div className="text-[10px] text-neutral-500 truncate max-w-xs">
                      {m.description}
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-[10px] shrink-0 font-mono">
                    {Math.round(m.inputTokenLimit / 1024)}k ctx
                  </Badge>
                </div>
              ))}
            </div>
          </div>

          {/* API Key Fallback */}
          <div className="space-y-1.5 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
              <Key className="w-3.5 h-3.5 text-[#EC5E27]" />
              Manual Google AI Studio API Key (Optional Override):
            </label>
            <div className="flex gap-2">
              <Input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="AIzaSy..."
                className="text-xs bg-white dark:bg-[#222222] border-neutral-200 dark:border-neutral-700"
              />
              <Button
                size="sm"
                onClick={handleSaveApiKey}
                disabled={loading || !apiKeyInput.trim()}
                className="bg-[#EC5E27] hover:bg-[#d8511e] text-white text-xs shrink-0"
              >
                Apply
              </Button>
            </div>
            <span className="text-[10px] text-neutral-500 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-500" />
              Applied in memory for this PC session only; it is not written to settings or migration
              data.
            </span>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-neutral-200 dark:border-neutral-800">
          <Button
            variant="default"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="bg-[#EC5E27] hover:bg-[#d8511e] text-white text-xs px-4"
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
});
