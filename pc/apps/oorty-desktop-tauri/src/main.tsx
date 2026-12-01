import React, { useState, useEffect, useCallback } from "react";
import { createRoot } from "react-dom/client";
import {
  AppErrorBoundary,
  Root,
  OortyIntlProvider,
  registerBaseWorkspaceServices,
  setReactErrorArmsReporter,
  setStreamClientId,
} from "@oorty/ui";
import "@oorty/ui/styles.css";
import { createTauriPlatform } from "./platform/tauriPlatform.js";
import {
  createNativeServiceAccessor,
  ensureSidecarAccessor,
} from "./services/tauriServices.js";

const platform = createTauriPlatform();
const isMac = navigator.userAgent.includes("Mac");
const isWindows = navigator.userAgent.includes("Windows");
const isLinux = !isMac && !isWindows;

// Initialize theme: default Zai dark, matching Electron startup
{
  if (!localStorage.getItem("oorty-theme")) {
    localStorage.setItem("oorty-theme", "zai-dark");
  }
  const saved = localStorage.getItem("oorty-theme") || "zai-dark";
  const resolved =
    saved === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : saved === "dark" || saved === "zai-dark"
        ? "dark"
        : "light";
  const appliedTheme =
    saved === "system"
      ? resolved === "dark"
        ? "zai-dark"
        : "zai-light"
      : saved === "dark"
        ? "zai-dark"
        : saved === "light"
          ? "zai-light"
          : saved;
  if (resolved === "dark") document.documentElement.classList.add("dark");
  document.documentElement.classList.toggle("theme-zai-light", appliedTheme === "zai-light");
  document.documentElement.classList.toggle("theme-zai-dark", appliedTheme === "zai-dark");
}

// Platform classes on document.documentElement
document.documentElement.classList.toggle("platform-mac-desktop", isMac);
document.documentElement.classList.toggle("platform-windows-desktop", isWindows);
document.documentElement.classList.toggle("platform-linux-desktop", isLinux);

setStreamClientId(platform.getDeviceId());
setReactErrorArmsReporter(platform);

const services = createNativeServiceAccessor();
registerBaseWorkspaceServices(services);

function StartupReadyNotifier() {
  useEffect(() => {
    (window as Window & { __OORTY_REACT_COMMIT_AT__?: number }).__OORTY_REACT_COMMIT_AT__ =
      Date.now();
    window.dispatchEvent(new Event("oorty-react-startup-ready"));
  }, []);

  return null;
}

function ConnectionErrorView({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        height: "100vh",
        background: "#121316",
        color: "#e1e4ea",
        fontFamily: "system-ui, -apple-system, sans-serif",
        padding: "24px",
        textAlign: "center",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          width: "48px",
          height: "48px",
          borderRadius: "12px",
          background: "rgba(239, 68, 68, 0.15)",
          color: "#ef4444",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: "24px",
          marginBottom: "16px",
        }}
      >
        ⚠️
      </div>
      <h2 style={{ margin: "0 0 8px 0", fontSize: "20px", fontWeight: 600 }}>
        Oorty Desktop Core Failed to Connect
      </h2>
      <p
        style={{
          margin: "0 0 16px 0",
          color: "#9ca3af",
          maxWidth: "480px",
          fontSize: "14px",
          lineHeight: "1.5",
        }}
      >
        Unable to establish trusted RPC connection with the local background service host.
      </p>
      <pre
        style={{
          background: "#1c1e24",
          padding: "12px 16px",
          borderRadius: "8px",
          color: "#f87171",
          fontSize: "12px",
          maxWidth: "600px",
          whiteSpace: "pre-wrap",
          wordBreak: "break-all",
          margin: "0 0 20px 0",
          border: "1px solid rgba(255,255,255,0.06)",
        }}
      >
        {errorMessage}
      </pre>
      <button
        onClick={onRetry}
        style={{
          background: "#3b82f6",
          color: "#ffffff",
          border: "none",
          padding: "10px 20px",
          borderRadius: "8px",
          fontSize: "14px",
          fontWeight: 500,
          cursor: "pointer",
          transition: "background 0.2s",
        }}
      >
        Retry Connection
      </button>
    </div>
  );
}

function DesktopBootstrap() {
  const [sidecarError, setSidecarError] = useState<unknown>(undefined);

  const warmSidecar = useCallback(() => {
    setSidecarError(undefined);
    void ensureSidecarAccessor().catch((err) => {
      console.error("[Oorty Desktop] Failed to warm Node sidecar:", err);
      setSidecarError(err);
    });
  }, []);

  useEffect(() => {
    warmSidecar();
  }, [warmSidecar]);

  if (sidecarError) {
    return <ConnectionErrorView error={sidecarError} onRetry={warmSidecar} />;
  }

  return (
    <AppErrorBoundary isDesktop isMacDesktop={isMac} isWindowsDesktop={isWindows}>
      <OortyIntlProvider
        settingService={services.settingService}
        broadcastService={services.broadcastService}
        resolveSystemLocale={platform.getSystemLocale}
      >
        <StartupReadyNotifier />
        <Root
          services={services}
          platform={platform}
          isDesktop={true}
          isWindowsDesktop={isWindows}
          isMacDesktop={isMac}
          restoreSession={true}
          supportsSettings={true}
          assistantCodeCommentCardsEnabled={true}
        />
      </OortyIntlProvider>
    </AppErrorBoundary>
  );
}

function start() {
  const rootEl = document.getElementById("root");
  if (!rootEl) return;
  const root = createRoot(rootEl);
  root.render(<DesktopBootstrap />);
}

void start();
