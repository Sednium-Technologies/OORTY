import { memo, useEffect, useState, useCallback } from "react";
import {
  CheckCircle,
  Key,
  Loader2,
  LogOut,
  RefreshCw,
  Sparkles,
  User,
  ShieldCheck,
} from "lucide-react";
import type { OortyAntigravityStatus } from "@oorty/shared";
import { logger } from "@/logger.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { Button } from "@/components/ui/button.js";
import { Badge } from "@/components/ui/badge.js";
import { Input } from "@/components/ui/input.js";
import { SettingsGroupCard } from "@/settings/SettingsPageParts.js";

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

export const AntigravitySettingsSection = memo(function AntigravitySettingsSection() {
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
    void fetchStatus();
  }, [fetchStatus]);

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

  const handleSaveKey = async () => {
    if (!native?.setAntigravityApiKey || !customKey.trim()) return;
    setSavingKey(true);
    try {
      const res = await native.setAntigravityApiKey(customKey.trim());
      setStatus(res);
      setCustomKey("");
      setShowKeyInput(false);
    } catch (e) {
      logger.error("Failed to save custom API key", e);
    } finally {
      setSavingKey(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Account / Connection Card */}
      <div className="space-y-2">
        <h3 className="text-ui-base font-semibold text-foreground">Google Antigravity Authentication</h3>
        <p className="text-ui-base text-foreground-subtle">
          Connect your Google Account via OAuth 2.0 PKCE to unlock Gemini 2.5 Pro and Flash with zero API key configuration.
        </p>
        <SettingsGroupCard>
          <div className="p-4 space-y-4">
            {status?.authenticated ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-green-500/20 bg-green-500/5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-green-500/10 flex items-center justify-center text-green-600 dark:text-green-400">
                    <CheckCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {status.userName || status.userEmail || "Connected"}
                      </span>
                      <Badge variant="outline" className="text-xs border-green-500/30 text-green-600 dark:text-green-400">
                        Active
                      </Badge>
                    </div>
                    {status.userEmail && (
                      <div className="text-xs text-foreground-subtle flex items-center gap-1.5 mt-0.5">
                        <User className="w-3.5 h-3.5" />
                        <span>{status.userEmail}</span>
                      </div>
                    )}
                    <div className="text-xs text-foreground-subtle flex items-center gap-1.5 mt-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-foreground-subtle" />
                      <span>Credentials secured in local storage (~/.antigravity / ~/.gemini)</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={fetchStatus}
                    disabled={loading}
                    className="gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                    Refresh
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleLogout}
                    disabled={loading}
                    className="gap-1.5 text-destructive hover:bg-destructive/10"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-border bg-surface">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#EC5E27]" />
                    <span className="font-medium text-foreground">Sign in with Google</span>
                  </div>
                  <p className="text-xs text-foreground-subtle max-w-md">
                    Click below to authenticate via your browser. Oorty uses RFC 7636 PKCE loopback to safely inherit your Antigravity quotas.
                  </p>
                </div>
                <Button
                  variant="default"
                  size="default"
                  onClick={handleGoogleLogin}
                  disabled={loading}
                  className="gap-2 bg-[#EC5E27] hover:bg-[#D44E1C] text-white shrink-0"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <GoogleIcon className="w-4 h-4" />
                  )}
                  <span>Sign in with Google Account</span>
                </Button>
              </div>
            )}

            {/* Fallback API Key Toggle */}
            <div className="pt-2">
              {!showKeyInput ? (
                <button
                  type="button"
                  onClick={() => setShowKeyInput(true)}
                  className="text-xs text-foreground-subtle hover:text-[#EC5E27] flex items-center gap-1.5 transition-colors"
                >
                  <Key className="w-3.5 h-3.5" />
                  <span>Use Custom Google Gemini API Key instead</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 p-3 rounded-lg border border-border bg-surface-hover">
                  <Input
                    type="password"
                    placeholder="AIzaSy..."
                    value={customKey}
                    onChange={(e) => setCustomKey(e.target.value)}
                    className="h-8 text-xs"
                  />
                  <Button
                    size="sm"
                    onClick={handleSaveKey}
                    disabled={savingKey || !customKey.trim()}
                    className="h-8 text-xs bg-[#EC5E27] hover:bg-[#D44E1C] text-white"
                  >
                    {savingKey ? <Loader2 className="w-3 h-3 animate-spin" /> : "Save Key"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowKeyInput(false)}
                    className="h-8 text-xs"
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          </div>
        </SettingsGroupCard>
      </div>

      {/* Model Roster & Quotas Card */}
      <div className="space-y-2">
        <h3 className="text-ui-base font-semibold text-foreground">Discovered Gemini Models</h3>
        <p className="text-ui-base text-foreground-subtle">
          Available models unlocked through your Google Antigravity credential.
        </p>
        <SettingsGroupCard>
          <div className="p-4 space-y-3">
            {status?.authenticated && status.models && status.models.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {status.models.map((model) => (
                  <div
                    key={model.id}
                    className="p-3 rounded-lg border border-border bg-surface space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-xs text-foreground truncate">
                        {model.displayName || model.id}
                      </span>
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4">
                        {model.id.includes("pro") ? "Pro" : "Flash"}
                      </Badge>
                    </div>
                    {model.description && (
                      <p className="text-[11px] text-foreground-subtle line-clamp-2">
                        {model.description}
                      </p>
                    )}
                    <div className="flex items-center gap-3 pt-1 text-[10px] text-foreground-subtle">
                      <span>Input: {(model.inputTokenLimit / 1024).toFixed(0)}k</span>
                      <span>Output: {(model.outputTokenLimit / 1024).toFixed(0)}k</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-6 text-xs text-foreground-subtle">
                {status?.authenticated
                  ? "Discovering models from Google Generative Language API..."
                  : "Sign in with your Google account above to populate available Gemini models."}
              </div>
            )}
          </div>
        </SettingsGroupCard>
      </div>
    </div>
  );
});
