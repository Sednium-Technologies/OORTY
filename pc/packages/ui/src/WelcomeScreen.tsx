/* oxlint-disable eslint(max-lines) */
/**
 * WelcomeScreen —— OAuth / API Key 登录入口
 *
 * 通过 useOAuth hook 驱动 OAuth 流程。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRightIcon,
  KeyRoundIcon,
  Loader2Icon,
  LoaderIcon,
  ServerIcon,
  SparklesIcon,
  TriangleAlertIcon,
} from "lucide-react";
import {
  type OAuthProviderMeta,
  BIGMODEL_PROVIDER_ID,
  TID_LOGIN_USE_API_KEY_BUTTON,
  TID_OAUTH_CANCEL,
  TID_OAUTH_ERROR,
  TID_OAUTH_LOGIN_BUTTON,
  ZAI_PROVIDER_ID,
  testId,
} from "@oorty/shared";
import { Alert, AlertDescription } from "./components/ui/alert.js";
import { Button } from "./components/ui/button.js";
import { OortyAboutLogo } from "@/components/ui/OortyAboutLogo.js";
import { usePlatform } from "./hooks/usePlatform.js";
import { useOAuth } from "./hooks/useOAuth.js";
import { useOortyIntl } from "./i18n/IntlProvider.js";
import { LoginApiKeyForm } from "./login/LoginApiKeyForm.js";
import { renderOAuthProviderIcon } from "./lib/oauthProviderIcon.js";
import { ThemeHeroVisual } from "./openWorkspacePageThemeHero.js";
import { useOortyStore } from "./store/StoreProvider.js";
import type { OortyAntigravityStatus } from "@oorty/shared";

interface WelcomeScreenProps {
  onComplete: (reason: LoginCompleteReason) => void | Promise<void>;
}

export type LoginCompleteReason = "oauth" | "apiKey" | "skip";

export function WelcomeScreen({ onComplete }: WelcomeScreenProps) {
  return (
    <main className="relative flex h-full min-h-dvh items-center justify-center overflow-hidden bg-background px-4 py-6 text-foreground sm:px-6">
      <ThemeHeroVisual className="absolute inset-0" />
      <div className="pointer-events-none absolute left-0 top-0 right-0 z-10 flex h-12 w-full items-center [app-region:drag]" />
      <section className="relative z-10 w-full flex flex-col gap-10 max-w-sm rounded-2xl border border-popover-border bg-background p-8 text-ui-base/relaxed shadow-md sm:p-10">
        <LoginPanel active onComplete={onComplete} />
      </section>
    </main>
  );
}

interface LoginPanelProps {
  active: boolean;
  onComplete: (reason: LoginCompleteReason) => void | Promise<void>;
}

interface ActiveLoginEntryAttempt {
  id: number;
  providerId: OAuthProviderMeta["id"];
}

function shouldCompleteProviderLoginAttempt(params: {
  attempt: ActiveLoginEntryAttempt | null;
  successProvider: OAuthProviderMeta["id"] | null;
}): boolean {
  return !params.attempt || params.successProvider === params.attempt.providerId;
}

function shouldCompleteLoginFromExistingUser(params: {
  hasUser: boolean;
  attempt: ActiveLoginEntryAttempt | null;
}): boolean {
  return params.hasUser && !params.attempt;
}

function LoginPanel({ active, onComplete }: LoginPanelProps) {
  const { intl } = useOortyIntl();
  const {
    startLogin,
    cancel,
    reset,
    status,
    error,
    providers,
    loadingProviders,
    pendingProvider,
    refreshProviders,
  } = useOAuth();
  const user = useOortyStore((s) => s.user);
  const oauthError = useOortyStore((s) => s.oauthError);
  const setOAuthError = useOortyStore((s) => s.setOAuthError);
  const oauthSuccessSeq = useOortyStore((s) => s.oauthSuccessSeq);
  const lastOAuthSuccessProvider = useOortyStore((s) => s.lastOAuthSuccessProvider);
  const loginEntryRequest = useOortyStore((s) => s.loginEntryRequest);
  const clearLoginEntryRequest = useOortyStore((s) => s.clearLoginEntryRequest);
  const markLoginEntryAttemptStatus = useOortyStore((s) => s.markLoginEntryAttemptStatus);
  const platform = usePlatform();
  const native = platform.oortyNative;
  const [antigravityStatus, setAntigravityStatus] = useState<OortyAntigravityStatus | null>(null);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [loginMode, setLoginMode] = useState<"providers" | "apiKey">("providers");

  useEffect(() => {
    if (!active || !native?.getAntigravityStatus) return;
    void native.getAntigravityStatus().then(setAntigravityStatus).catch(() => {});
  }, [active, native]);

  const handleGoogleSignIn = useCallback(async () => {
    if (!native?.loginAntigravityWithGoogle) return;
    setGoogleSigningIn(true);
    try {
      const res = await native.loginAntigravityWithGoogle();
      setAntigravityStatus(res);
      if (res.authenticated) {
        void onComplete("oauth");
      }
    } catch {
      // ignore
    } finally {
      setGoogleSigningIn(false);
    }
  }, [native, onComplete]);
  const wasActiveRef = useRef(active);
  const consumedLoginRequestRef = useRef<number | null>(null);
  const observedOAuthSuccessSeqRef = useRef(oauthSuccessSeq);
  const lastAttemptProviderRef = useRef<OAuthProviderMeta["id"] | null>(null);
  const activeLoginEntryAttemptRef = useRef<ActiveLoginEntryAttempt | null>(null);

  const finishActiveLoginEntryAttempt = useCallback(
    (status: "succeeded" | "cancelled" | "failed") => {
      const attempt = activeLoginEntryAttemptRef.current;
      if (!attempt) {
        return;
      }
      activeLoginEntryAttemptRef.current = null;
      markLoginEntryAttemptStatus(attempt.id, status);
    },
    [markLoginEntryAttemptStatus],
  );

  const startTrackedLogin = useCallback(
    (
      provider: OAuthProviderMeta["id"],
      options?: Parameters<typeof startLogin>[1],
      loginEntryAttemptId?: number,
    ) => {
      const activeAttempt = activeLoginEntryAttemptRef.current;
      if (activeAttempt && activeAttempt.id !== loginEntryAttemptId) {
        // 用户在统一登录页开始另一条登录流程时，旧购买意图不能继续等待。
        finishActiveLoginEntryAttempt("cancelled");
      }
      // 上一次失败遗留的 store oauthError 若不清掉，新流程进入等待态后
      // 失败提示会和等待提示同屏（如失败后关闭登录入口，再从设置页自动续接登录）。
      setOAuthError(null);
      if (loginEntryAttemptId !== undefined) {
        activeLoginEntryAttemptRef.current = {
          id: loginEntryAttemptId,
          providerId: provider,
        };
        markLoginEntryAttemptStatus(loginEntryAttemptId, "waiting");
      }
      lastAttemptProviderRef.current = provider;
      return startLogin(provider, options);
    },
    [finishActiveLoginEntryAttempt, markLoginEntryAttemptStatus, setOAuthError, startLogin],
  );

  const providerNameMap = useMemo(
    () => new Map(providers.map((provider) => [provider.id, provider.displayName])),
    [providers],
  );

  const pendingProviderName = pendingProvider
    ? (providerNameMap.get(pendingProvider) ?? pendingProvider)
    : null;
  const visibleProviders = useMemo(() => resolveVisibleLoginProviders(providers), [providers]);

  useEffect(() => {
    if (active) {
      void refreshProviders();
    }
  }, [active, refreshProviders]);

  useEffect(() => {
    if (
      !active ||
      !loginEntryRequest?.providerId ||
      consumedLoginRequestRef.current === loginEntryRequest.id
    ) {
      return;
    }

    consumedLoginRequestRef.current = loginEntryRequest.id;
    clearLoginEntryRequest(loginEntryRequest.id);
    // Model Provider 的登录/连接入口以前绕过统一登录入口直接发起 OAuth，
    // 导致用户看不到统一的等待、取消和错误状态。这里在 WelcomeScreen 打开后自动启动指定 provider，
    // 复用登录入口的 loading 流程，同时用 request id 防止 React 严格模式下重复发起。
    void startTrackedLogin(
      loginEntryRequest.providerId,
      {
        purpose: loginEntryRequest.purpose,
      },
      loginEntryRequest.id,
    );
  }, [active, clearLoginEntryRequest, loginEntryRequest, startTrackedLogin]);

  // Root 层 OAuth 回调失败时写入 Zustand oauthError，统一登录入口负责显示错误。
  useEffect(() => {
    if (oauthError && active) {
      finishActiveLoginEntryAttempt("failed");
      reset(); // 重置 useOAuth 的 waiting 状态
      // oauthError 已在 store 中，下方 UI 会读取并显示
    }
  }, [active, finishActiveLoginEntryAttempt, oauthError, reset]);

  useEffect(() => {
    if (active && status === "error") {
      finishActiveLoginEntryAttempt("failed");
    }
  }, [active, finishActiveLoginEntryAttempt, status]);

  // OAuth 回调成功后 Root 层设置 user，统一登录入口自动关闭。
  useEffect(() => {
    if (
      active &&
      shouldCompleteLoginFromExistingUser({
        hasUser: Boolean(user),
        attempt: activeLoginEntryAttemptRef.current,
      })
    ) {
      // 全局 user 可能来自另一个 Provider，不能把刚发起的购买登录
      // 误判为成功；Provider-specific attempt 只由匹配的 OAuth success 完成。
      reset();
      setOAuthError(null);
      void onComplete("oauth");
    }
  }, [active, finishActiveLoginEntryAttempt, onComplete, reset, setOAuthError, user]);

  useEffect(() => {
    if (!active) {
      observedOAuthSuccessSeqRef.current = oauthSuccessSeq;
      return;
    }

    if (oauthSuccessSeq > observedOAuthSuccessSeqRef.current) {
      observedOAuthSuccessSeqRef.current = oauthSuccessSeq;
    } else {
      return;
    }

    if (
      status === "waiting" &&
      shouldCompleteProviderLoginAttempt({
        attempt: activeLoginEntryAttemptRef.current,
        successProvider: lastOAuthSuccessProvider,
      })
    ) {
      // provider connection 复用同一个登录入口视觉流程，
      // 但成功后不会写 App user；这里用 Root 的成功信号关闭登录入口，保持用户交互不变。
      finishActiveLoginEntryAttempt("succeeded");
      reset();
      setOAuthError(null);
      void onComplete("oauth");
    }
  }, [
    active,
    finishActiveLoginEntryAttempt,
    lastOAuthSuccessProvider,
    oauthSuccessSeq,
    onComplete,
    reset,
    setOAuthError,
    status,
  ]);

  const resetApiKeyForm = useCallback(() => {
    setLoginMode("providers");
  }, []);

  useEffect(() => {
    if (active) {
      wasActiveRef.current = true;
      return;
    }

    if (!wasActiveRef.current) {
      return;
    }
    wasActiveRef.current = false;

    if (status === "waiting") {
      void cancel(pendingProvider ?? undefined);
    }
    finishActiveLoginEntryAttempt("cancelled");
    reset();
    setOAuthError(null);
    clearLoginEntryRequest();
    resetApiKeyForm();
  }, [
    active,
    cancel,
    clearLoginEntryRequest,
    finishActiveLoginEntryAttempt,
    pendingProvider,
    reset,
    resetApiKeyForm,
    setOAuthError,
    status,
  ]);

  return (
    <>
      <LoginPanelHeader
        title={intl.formatMessage({ id: "login.title" })}
        description={intl.formatMessage({ id: "login.description" })}
      >
        {null}
      </LoginPanelHeader>

      <div className="space-y-6">
        {/* Root 层写入 oauthError（轮询/回调失败）后 effect 会把 useOAuth reset 回 idle，
            若只判断 status==="idle" 会让失败块和渠道按钮列表同屏、状态纠缠。
            失败期间统一由下方失败块接管（重新登录/取消），渠道列表等错误清掉后再回来。 */}
        {status === "idle" && !oauthError && loginMode === "providers" && (
          <div className="space-y-3">
            {native?.loginAntigravityWithGoogle ? (
              <Button
                variant="outline"
                className="h-11 w-full text-ui-base gap-2.5 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-[#242424] font-medium"
                size="lg"
                disabled={googleSigningIn}
                onClick={handleGoogleSignIn}
              >
                {googleSigningIn ? (
                  <>
                    <LoaderIcon className="size-4 animate-spin text-[#EC5E27]" />
                    <span>Waiting for Google sign-in...</span>
                  </>
                ) : (
                  <>
                    <GoogleIcon className="size-4 shrink-0" />
                    <span>Sign in with Google (Antigravity)</span>
                  </>
                )}
              </Button>
            ) : null}

            {antigravityStatus?.authenticated && (
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs">
                <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 truncate pr-2">
                  <SparklesIcon className="size-3.5 text-[#EC5E27] shrink-0" />
                  <span className="truncate">Active: {antigravityStatus.userEmail || "Google Antigravity"}</span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[11px] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 shrink-0 font-medium"
                  onClick={() => onComplete("oauth")}
                >
                  Continue
                </Button>
              </div>
            )}

            <Button
              variant="default"
              className="h-11 w-full text-ui-base gap-2"
              size="lg"
              data-testid={TID_LOGIN_USE_API_KEY_BUTTON}
              onClick={() => {
                setLoginMode("apiKey");
              }}
            >
              <KeyRoundIcon className="size-4" />
              <span>{intl.formatMessage({ id: "login.useApiKey" })}</span>
            </Button>
            <Button
              variant="outline"
              className="h-11 w-full text-ui-base gap-2"
              size="lg"
              onClick={() => {
                void onComplete("skip");
              }}
            >
              <ServerIcon className="size-4" />
              <span>{intl.formatMessage({ id: "login.useLocalOrCustom" })}</span>
            </Button>
            <Button
              variant="ghost"
              className="h-9 w-full text-ui-xs text-foreground-subtle hover:text-foreground gap-1.5"
              size="sm"
              onClick={() => {
                void onComplete("skip");
              }}
            >
              <span>{intl.formatMessage({ id: "login.skipToWorkspace" })}</span>
              <ArrowRightIcon className="size-3.5" />
            </Button>
          </div>
        )}

        {status === "idle" && loginMode === "apiKey" ? (
          <LoginApiKeyForm
            onCancel={() => setLoginMode("providers")}
            onSaved={() => {
              resetApiKeyForm();
              return onComplete("apiKey");
            }}
            onSkipped={() => {
              resetApiKeyForm();
              return onComplete("skip");
            }}
          />
        ) : null}

        {status === "waiting" && (
          <div className="space-y-4">
            <div className="flex items-center justify-center gap-2 rounded-lg border border-border bg-surface p-2 text-ui-base text-foreground-subtle">
              <LoaderIcon className="size-4 animate-spin" />
              {intl.formatMessage(
                { id: "login.oauth.waiting" },
                { provider: pendingProviderName ?? "OAuth" },
              )}
            </div>
            <Button
              variant="outline"
              className="h-10 w-full text-ui-base"
              size="lg"
              data-testid={TID_OAUTH_CANCEL}
              onClick={() => {
                // OAuth 等待态里的“取消”只应取消浏览器授权等待，
                // 不能关闭整个登录入口，否则用户需要重新从入口打开才能换登录方式。
                finishActiveLoginEntryAttempt("cancelled");
                void cancel(pendingProvider ?? undefined);
              }}
            >
              {intl.formatMessage({ id: "login.oauth.cancel" })}
            </Button>
          </div>
        )}

        {(status === "error" || oauthError) && (
          <div className="space-y-4">
            <Alert
              variant="warning"
              className="flex items-center justify-center gap-2 text-center"
              data-testid={TID_OAUTH_ERROR}
            >
              <TriangleAlertIcon className="size-4" />
              <AlertDescription className="text-center">
                {/* 登录失败通常是可重试/可切换提供方的状态，不能用 destructive 红色误导为破坏性错误。
                    这里统一用 warning 语义，并居中文案以匹配登录面板的居中视觉节奏。 */}
                {oauthError || error}
              </AlertDescription>
            </Alert>
            <Button
              className="h-10 w-full text-ui-base"
              size="lg"
              onClick={() => {
                const retryProvider = resolveLoginRetryProvider({
                  pendingProvider,
                  lastAttemptProvider: lastAttemptProviderRef.current,
                  providers,
                });
                if (!retryProvider) {
                  return;
                }
                // OAuth 回调失败会触发 reset()，它会清空 pendingProvider。
                // 重新登录必须沿用刚才失败的渠道，不能因为 providers[0] 的原始顺序退回 BigModel。
                // store 残留错误由 startTrackedLogin 发起前统一清理。
                void startTrackedLogin(retryProvider);
              }}
            >
              {intl.formatMessage({ id: "login.oauth.retry" })}
            </Button>
            <Button
              variant="outline"
              className="h-10 w-full text-ui-base"
              size="lg"
              data-testid={TID_OAUTH_CANCEL}
              onClick={() => {
                // 失败态不能只有「重新登录」沿原渠道重试：想换渠道只能关闭
                // 登录入口重开，容易在同一条失败链路上反复失败。这里对齐等待态取消的
                // 语义：结束本次失败流程回到渠道列表，登录入口不关闭。
                finishActiveLoginEntryAttempt("cancelled");
                setOAuthError(null);
                void cancel(pendingProvider ?? undefined);
              }}
            >
              {intl.formatMessage({ id: "login.oauth.cancel" })}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}

function LoginPanelHeader({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <header className="flex flex-col items-center gap-3 text-center">
      <LoginPanelLogo />
      <div className="flex flex-col items-center gap-1.5 text-center">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="text-ui-base/relaxed text-foreground-subtle">{description}</p>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-surface px-2.5 py-0.5 text-ui-xs font-medium text-foreground-subtle mt-0.5">
          <SparklesIcon className="size-3 text-brand" />
          <span>Built by Sednium</span>
        </span>
      </div>
      {children}
    </header>
  );
}

function LoginPanelLogo() {
  return (
    // 登录 logo 壳是固定深色底，边框不能跟随浅色主题 token，否则浅色主题下边框过重。
    <div
      className="relative mb-1 flex size-16 items-center justify-center rounded-2xl bg-[linear-gradient(180deg,#000000_0%,#151718_100%)] text-[#ffffff] shadow-lg/20 before:pointer-events-none before:absolute before:inset-0 before:rounded-2xl before:border before:border-[rgba(255,255,255,0.1)]"
      aria-label="Oorty"
      role="img"
    >
      <OortyAboutLogo className="size-10 object-contain" />
    </div>
  );
}

function getLoginOAuthButtonMessageId(providerId: string): string {
  switch (providerId) {
    case ZAI_PROVIDER_ID:
      return "login.oauth.button.zai";
    case BIGMODEL_PROVIDER_ID:
      return "login.oauth.button.bigmodel";
    default:
      return "login.oauth.button";
  }
}

function getLoginOAuthRegionTagMessageId(providerId: string): string | null {
  switch (providerId) {
    case ZAI_PROVIDER_ID:
      return "login.oauth.regionTag.zai";
    case BIGMODEL_PROVIDER_ID:
      return "login.oauth.regionTag.bigmodel";
    default:
      return null;
  }
}

function LoginOAuthRegionTag({ providerId }: { providerId: string }) {
  const { intl } = useOortyIntl();
  const messageId = getLoginOAuthRegionTagMessageId(providerId);

  if (!messageId) {
    return null;
  }

  return (
    <span className="ml-1 inline-flex h-5 shrink-0 items-center rounded-full border border-primary-foreground/30 px-2 text-ui-xs font-medium leading-none text-primary-foreground/60">
      {intl.formatMessage({ id: messageId })}
    </span>
  );
}

function getProviderPriority(provider: OAuthProviderMeta): number {
  switch (provider.id) {
    // Windows 登录入口里 z.ai 入口需要固定排在最上面，
    // 之前把 BigModel 设成更高优先级后，用户首屏会先看到次要入口。
    // 这里直接调整排序权重，只改展示顺序，不影响 OAuth provider 的真实配置来源。
    case ZAI_PROVIDER_ID:
      return 0;
    case BIGMODEL_PROVIDER_ID:
      return 1;
    default:
      return 10 + provider.order;
  }
}

function resolveVisibleLoginProviders(providers: OAuthProviderMeta[]): OAuthProviderMeta[] {
  // ZAI / BigModel 现在共享 App 登录事实源，未登录时登录入口必须同时展示两个入口。
  // 不能临时隐藏 BigModel，否则用户无法主动选择 BigModel 作为 active provider。
  return [...providers].sort((left, right) => {
    return getProviderPriority(left) - getProviderPriority(right);
  });
}

function resolveLoginRetryProvider({
  pendingProvider,
  lastAttemptProvider,
  providers,
}: {
  pendingProvider: OAuthProviderMeta["id"] | null;
  lastAttemptProvider: OAuthProviderMeta["id"] | null;
  providers: OAuthProviderMeta[];
}): OAuthProviderMeta["id"] | null {
  return pendingProvider ?? lastAttemptProvider ?? providers[0]?.id ?? null;
}

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16">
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
