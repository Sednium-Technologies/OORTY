import { memo, useEffect, useState, useCallback } from "react";
import {
  Activity,
  CheckCircle,
  Key,
  Loader2,
  LogOut,
  RefreshCw,
  Sparkles,
  User,
} from "lucide-react";
import type { OortyAntigravityStatus } from "@oorty/shared";
import { logger } from "@/logger.js";
import { usePlatform } from "@/hooks/usePlatform.js";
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

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="18" height="18">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      />
    </svg>
  );
}

export const OortyAntigravityDialog = memo(function OortyAntigravityDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const platform = usePlatform();
  const native = platform.oortyNative;
  const [status, setStatus] = useState<OortyAntigravityStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [customKey, setCustomKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);

  const fetchStatus = useCallback(async () => {
    if (!native) return;
    try {
      setStatus(await native.getAntigravityStatus());
    } catch (e) {
      logger.warn("Antigravity status unavailable", e);
    }
  }, [native]);

  useEffect(() => {
    if (!open) return;
    void fetchStatus();
  }, [open, fetchStatus]);

  const handleGoogleLogin = async () => {
    if (!native?.loginAntigravityWithGoogle) return;
    setLoading(true);
    try {
      const res = await native.loginAntigravityWithGoogle();
      setStatus(res);
    } catch (e) {
      logger.error("Failed to sign in with Google", e);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    if (!native?.logoutAntigravity) return;
    setLoading(true);
    try {
      const res = await native.logoutAntigravity();
      setStatus(res);
    } catch (e) {
      logger.error("Failed to logout from Antigravity", e);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveApiKey = async () => {
    if (!native?.setAntigravityApiKey || !customKey.trim()) return;
    setSavingKey(true);
    try {
      const res = await native.setAntigravityApiKey(customKey.trim());
      setStatus(res);
      setCustomKey("");
      setShowKeyInput(false);
    } catch (e) {
      logger.error("Failed to set API key", e);
    } finally {
      setSavingKey(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-[#FDFBF7] dark:bg-[#181818] border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 font-sans max-h-[85vh] flex flex-col">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <Sparkles className="w-5 h-5 text-[#EC5E27]" />
            <DialogTitle className="text-xl font-bold tracking-tight">
              Google Antigravity &amp; Gemini
            </DialogTitle>
          </div>
          <DialogDescription className="text-neutral-600 dark:text-neutral-400 text-sm">
            Sign in with your Google account just like in Google Antigravity, or inherit an active local developer session to unlock the full Gemini model catalog.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 overflow-y-auto flex-1 pr-1">
          {/* Sign In / Active Account Banner */}
          {status?.authenticated ? (
            <div className="p-3.5 rounded-xl bg-white dark:bg-[#202020] border border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-600">
                    <User className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                      {status.userEmail || status.userName || "Connected Google Account"}
                    </div>
                    <div className="text-[11px] text-neutral-500 flex items-center gap-1">
                      <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
                      Source: {status.source}
                    </div>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleLogout}
                  disabled={loading}
                  className="h-7 px-2.5 text-xs text-neutral-600 hover:text-red-600 border-neutral-200 dark:border-neutral-700 gap-1.5"
                >
                  <LogOut className="w-3 h-3" />
                  Sign Out
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <div>
                  <span className="text-neutral-500 text-[11px] block">API rate-limit tier</span>
                  <span className="font-semibold text-[#EC5E27]">
                    {status.quota.tier || "Standard"}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-500 text-[11px] block">Remaining Requests</span>
                  <span className="font-semibold">
                    {status.quota.remainingRequests ?? "Uncapped"}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-white dark:bg-[#202020] border border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="text-center space-y-1 pb-1">
                <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Connect your Google Account
                </div>
                <p className="text-xs text-neutral-500">
                  One click to authenticate via browser OAuth PKCE or inherit local Antigravity credentials.
                </p>
              </div>

              <Button
                variant="outline"
                size="lg"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full h-11 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-[#282828] text-neutral-800 dark:text-neutral-200 font-medium gap-2.5 text-sm shadow-sm"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#EC5E27]" />
                    <span>Waiting for browser sign-in...</span>
                  </>
                ) : (
                  <>
                    <GoogleIcon className="w-4 h-4 shrink-0" />
                    <span>Sign in with Google Account</span>
                  </>
                )}
              </Button>

              <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 text-center">
                {!showKeyInput ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowKeyInput(true)}
                    className="text-[11px] text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 gap-1.5 h-6"
                  >
                    <Key className="w-3 h-3" />
                    Or use custom Gemini API Key
                  </Button>
                ) : (
                  <div className="space-y-2 pt-1 text-left">
                    <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                      Google AI Studio API Key:
                    </label>
                    <div className="flex gap-2">
                      <Input
                        type="password"
                        placeholder="AIzaSy..."
                        value={customKey}
                        onChange={(e) => setCustomKey(e.target.value)}
                        className="h-8 text-xs bg-neutral-50 dark:bg-[#1a1a1a]"
                      />
                      <Button
                        size="sm"
                        onClick={handleSaveApiKey}
                        disabled={savingKey || !customKey.trim()}
                        className="h-8 px-3 text-xs bg-[#EC5E27] hover:bg-[#d8511e] text-white shrink-0"
                      >
                        {savingKey ? <Loader2 className="w-3 h-3 animate-spin" /> : "Save"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowKeyInput(false)}
                        className="h-8 px-2 text-xs text-neutral-500"
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Model Roster */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              <span className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#EC5E27]" />
                Discovered Gemini models ({status?.models.length || 0}):
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={fetchStatus}
                disabled={loading}
                className="h-6 px-1.5 text-[11px] gap-1 text-neutral-500 hover:text-[#EC5E27]"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
            </div>

            {status?.models && status.models.length > 0 ? (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {status.models.map((m) => (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-lg bg-neutral-50 dark:bg-[#222222] border border-neutral-200/70 dark:border-neutral-800 flex items-center justify-between"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="font-medium text-xs text-neutral-800 dark:text-neutral-200 truncate">
                        {m.displayName}
                      </div>
                      <div className="text-[10px] text-neutral-500 truncate">
                        {m.description || m.id}
                      </div>
                    </div>
                    <Badge variant="secondary" className="text-[10px] shrink-0 font-mono">
                      {Math.round(m.inputTokenLimit / 1024)}k ctx
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-neutral-50 dark:bg-[#202020] border border-neutral-200/70 dark:border-neutral-800 text-center text-xs text-neutral-500">
                {status?.authenticated
                  ? "No generative models reported by API."
                  : "Sign in with Google to populate available models."}
              </div>
            )}
          </div>

          <div className="space-y-1.5 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-[11px] text-neutral-600 dark:border-neutral-800 dark:bg-[#202020] dark:text-neutral-300">
            <div className="flex items-start gap-2">
              <CheckCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span>
                Google credentials are encrypted and stored locally in <code>~/.gemini/jetski-standalone-oauth-token</code>. Oorty keeps your token in sync with Google Antigravity without telemetry.
              </span>
            </div>
            {status?.error && (
              <div className="text-amber-600 dark:text-amber-400 font-mono text-[10px] mt-1 pl-5">
                Note: {status.error}
              </div>
            )}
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
