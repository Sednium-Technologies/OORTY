import { memo, useEffect, useState, useCallback } from "react";
import QRCode from "qrcode";
import { QrCode, Smartphone, RefreshCw, Wifi, CheckCircle2, ShieldCheck } from "lucide-react";
import type {
  OortyLANSyncStatus,
  QuickTunnelProvider,
  RemoteGatewayStatus,
  TunnelStatus,
  TunnelTransportMode,
} from "@oorty/shared";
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

export const OortyLANSyncDialog = memo(function OortyLANSyncDialog({
  open,
  onOpenChange,
  workspacePath,
  workspaceIdentity,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspacePath?: string;
  workspaceIdentity?: string;
}) {
  const platform = usePlatform();
  const native = platform.oortyNative;
  const supportsRemoteGateway = Boolean(
    native?.startRemoteGateway && native?.getRemoteGatewayStatus,
  );
  const [syncStatus, setSyncStatus] = useState<OortyLANSyncStatus | null>(null);
  const [gatewayStatus, setGatewayStatus] = useState<RemoteGatewayStatus | null>(null);
  const [tunnelStatus, setTunnelStatus] = useState<TunnelStatus | null>(null);
  const [tunnelMode, setTunnelMode] = useState<TunnelTransportMode>("lan_direct");
  const [quickProvider, setQuickProvider] = useState<QuickTunnelProvider>("cloudflared");
  const [tunnelError, setTunnelError] = useState<string | null>(null);
  const [tunnelBusy, setTunnelBusy] = useState(false);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [relayUrlInput, setRelayUrlInput] = useState("");
  const [relaySaving, setRelaySaving] = useState(false);

  const renderQrCode = useCallback(async (payload: string) => {
    if (!payload) {
      setQrCodeDataUrl("");
      return;
    }
    const url = await QRCode.toDataURL(payload, {
      width: 256,
      margin: 1,
      color: {
        dark: "#1E1E1E",
        light: "#FDFBF7",
      },
    });
    setQrCodeDataUrl(url);
  }, []);

  const fetchStatus = useCallback(async () => {
    if (!native) return;
    try {
      if (supportsRemoteGateway && native.getRemoteGatewayStatus) {
        const status = await native.getRemoteGatewayStatus();
        setGatewayStatus(status);
        const activePayload = tunnelStatus?.active
          ? (tunnelStatus.pairingUrl ?? status.qrPayload)
          : status.qrPayload;
        await renderQrCode(activePayload);
        return;
      }
      const status = await native.getLANSyncStatus();
      setSyncStatus(status);
      await renderQrCode(status.qrPayload);
    } catch (error) {
      logger.warn("Oorty sync status unavailable", error);
    }
  }, [native, renderQrCode, supportsRemoteGateway, tunnelStatus?.active, tunnelStatus?.pairingUrl]);

  useEffect(() => {
    if (syncStatus?.relay?.url) setRelayUrlInput(syncStatus.relay.url);
  }, [syncStatus?.relay?.url]);

  useEffect(() => {
    if (!open || !native) return;
    if (supportsRemoteGateway && native.getRemoteGatewayStatus && native.startRemoteGateway) {
      void native
        .getRemoteGatewayStatus()
        .then(async (status) => {
          if (status.active) {
            setGatewayStatus(status);
            await renderQrCode(
              tunnelStatus?.active
                ? (tunnelStatus.pairingUrl ?? status.qrPayload)
                : status.qrPayload,
            );
            return;
          }
          const started = await native.startRemoteGateway!({
            workspaceRoot: workspacePath,
          });
          setGatewayStatus(started);
          await renderQrCode(started.qrPayload);
        })
        .catch((error) => {
          logger.warn("Oorty remote gateway could not start", error);
        });
    } else {
      void fetchStatus();
      void native
        .startLANSync(undefined, workspacePath, workspaceIdentity)
        .then(() => fetchStatus())
        .catch((error) => {
          logger.warn("Oorty sync server could not start", error);
        });
    }
    const timer = setInterval(() => void fetchStatus(), 3000);
    return () => clearInterval(timer);
  }, [
    open,
    fetchStatus,
    native,
    renderQrCode,
    supportsRemoteGateway,
    tunnelStatus?.active,
    tunnelStatus?.pairingUrl,
    workspacePath,
    workspaceIdentity,
  ]);

  const handleToggleTunnel = async () => {
    if (!native?.startRemoteTunnel || !native?.stopRemoteTunnel || !gatewayStatus) return;
    setTunnelBusy(true);
    setTunnelError(null);
    try {
      if (tunnelStatus?.active) {
        const stopped = await native.stopRemoteTunnel();
        setTunnelStatus(stopped);
        await renderQrCode(gatewayStatus.qrPayload);
      } else {
        const next = await native.startRemoteTunnel({
          mode: tunnelMode,
          localPort: gatewayStatus.port,
          quickProvider: tunnelMode === "quick_tunnel" ? quickProvider : undefined,
          userRelayUrl:
            tunnelMode === "user_sync_relay" ? relayUrlInput.trim() || undefined : undefined,
          lanHost: tunnelMode === "lan_direct" ? gatewayStatus.localIp : undefined,
          pairingSecret: gatewayStatus.pairingSecret ?? undefined,
          gatewayAuthToken: gatewayStatus.authToken ?? undefined,
        });
        setTunnelStatus(next);
        await renderQrCode(next.pairingUrl ?? gatewayStatus.qrPayload);
      }
    } catch (error) {
      setTunnelError(error instanceof Error ? error.message : String(error));
    } finally {
      setTunnelBusy(false);
    }
  };

  const handleSaveRelay = async () => {
    if (supportsRemoteGateway) {
      setTunnelMode("user_sync_relay");
      if (!native?.startRemoteTunnel || !gatewayStatus) return;
      setRelaySaving(true);
      setTunnelError(null);
      try {
        const next = await native.startRemoteTunnel({
          mode: "user_sync_relay",
          localPort: gatewayStatus.port,
          userRelayUrl: relayUrlInput.trim(),
          pairingSecret: gatewayStatus.pairingSecret ?? undefined,
          gatewayAuthToken: gatewayStatus.authToken ?? undefined,
        });
        setTunnelStatus(next);
        await renderQrCode(next.pairingUrl ?? gatewayStatus.qrPayload);
      } catch (error) {
        setTunnelError(error instanceof Error ? error.message : String(error));
      } finally {
        setRelaySaving(false);
      }
      return;
    }
    if (!native?.setLANSyncRelayUrl) return;
    setRelaySaving(true);
    try {
      const status = await native.setLANSyncRelayUrl(relayUrlInput.trim() || null);
      setSyncStatus(status);
      await fetchStatus();
    } catch (error) {
      logger.warn("Oorty relay URL could not be saved", error);
    } finally {
      setRelaySaving(false);
    }
  };

  const handleRefreshToken = async () => {
    if (!native) return;
    setLoading(true);
    try {
      if (supportsRemoteGateway && native.stopRemoteGateway && native.startRemoteGateway) {
        await native.stopRemoteGateway();
        setTunnelStatus(null);
        const started = await native.startRemoteGateway({
          workspaceRoot: workspacePath,
        });
        setGatewayStatus(started);
        await renderQrCode(started.qrPayload);
      } else {
        await native.refreshLANSync(workspacePath, workspaceIdentity);
        await fetchStatus();
      }
    } finally {
      setLoading(false);
    }
  };

  const connectedClients = supportsRemoteGateway
    ? (gatewayStatus?.connectedClients ?? 0)
    : (syncStatus?.connectedClients ?? 0);
  const activePairingCode = supportsRemoteGateway
    ? gatewayStatus?.pairingCode
    : syncStatus?.pairingCode;
  const activeLocalIp = supportsRemoteGateway ? gatewayStatus?.localIp : syncStatus?.localIp;
  const activePort = supportsRemoteGateway ? gatewayStatus?.port : syncStatus?.port;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-[#FDFBF7] dark:bg-[#181818] border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 font-sans">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <Smartphone className="w-5 h-5 text-[#EC5E27]" />
            <DialogTitle className="text-xl font-bold tracking-tight">
              Oorty Mobile Sync & Remote Control
            </DialogTitle>
          </div>
          <DialogDescription className="text-neutral-600 dark:text-neutral-400 text-sm">
            Scan this QR code from the Oorty Android app. The phone uses the internet relay when
            available and falls back to the local network. Confirm the six-digit code before remote
            control or migration is enabled.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center justify-center p-4 my-2 rounded-xl bg-white dark:bg-[#202020] border border-neutral-200 dark:border-neutral-800 shadow-sm">
          {qrCodeDataUrl ? (
            <div className="p-3 bg-[#FDFBF7] rounded-xl border border-neutral-200/80 shadow-inner">
              <img
                src={qrCodeDataUrl}
                alt="Oorty Sync QR Code"
                className="w-56 h-56 rounded-lg object-contain"
              />
            </div>
          ) : (
            <div className="w-56 h-56 flex flex-col items-center justify-center text-neutral-400 gap-2">
              <QrCode className="w-10 h-10 animate-pulse text-[#EC5E27]" />
              <span className="text-xs">Generating Pairing Token...</span>
            </div>
          )}

          <div className="mt-4 flex items-center gap-2">
            {connectedClients > 0 ? (
              <Badge
                variant="outline"
                className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1.5 py-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {connectedClients} Mobile App Connected
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1.5 py-1"
              >
                <Wifi className="w-3.5 h-3.5" />
                {syncStatus?.relay?.connected || (tunnelStatus?.active && tunnelStatus.mode === "user_sync_relay")
                  ? "Internet relay ready, waiting for phone"
                  : "Waiting for mobile scan"}
              </Badge>
            )}
          </div>
        </div>

        {supportsRemoteGateway ? (
          <div className="flex items-center gap-2">
            <select
              value={tunnelMode}
              onChange={(e) => setTunnelMode(e.target.value as TunnelTransportMode)}
              className="h-8 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#202020] px-2 text-xs"
            >
              <option value="lan_direct">LAN Direct</option>
              <option value="quick_tunnel">Quick Tunnel</option>
              <option value="user_sync_relay">User Sync Relay</option>
            </select>
            {tunnelMode === "quick_tunnel" ? (
              <select
                value={quickProvider}
                onChange={(e) => setQuickProvider(e.target.value as QuickTunnelProvider)}
                className="h-8 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#202020] px-2 text-xs"
              >
                <option value="cloudflared">cloudflared</option>
                <option value="bore">bore</option>
              </select>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              onClick={handleToggleTunnel}
              disabled={tunnelBusy || !gatewayStatus?.active}
              className="h-8 text-xs shrink-0 ml-auto"
            >
              {tunnelBusy ? "Working…" : tunnelStatus?.active ? "Stop Tunnel" : "Start Tunnel"}
            </Button>
          </div>
        ) : null}

        {!supportsRemoteGateway || tunnelMode === "user_sync_relay" ? (
          <div className="flex items-center gap-2">
            <Input
              value={relayUrlInput}
              onChange={(event) => setRelayUrlInput(event.target.value)}
              placeholder="wss://relay.example.com/oorty-sync/v1/relay"
              className="h-8 text-xs font-mono bg-white dark:bg-[#202020] border-neutral-200 dark:border-neutral-800"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={handleSaveRelay}
              disabled={relaySaving || (!supportsRemoteGateway && !native?.setLANSyncRelayUrl)}
              className="h-8 text-xs shrink-0"
            >
              {relaySaving ? "Saving…" : "Use Relay"}
            </Button>
          </div>
        ) : null}

        {tunnelError || tunnelStatus?.lastError ? (
          <p className="text-xs text-red-600 dark:text-red-400 font-mono break-all">
            {tunnelError ?? tunnelStatus?.lastError}
          </p>
        ) : null}

        <div className="space-y-2 text-xs text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-[#1E1E1E] p-3 rounded-lg border border-neutral-200 dark:border-neutral-800">
          <div className="flex justify-between items-center">
            <span className="font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#EC5E27]" />
              Security Protocol:
            </span>
            <span className="text-neutral-800 dark:text-neutral-200 font-mono">
              {syncStatus?.relay?.connected || tunnelStatus?.active ? "WSS / Tunnel" : "Trusted LAN WebSocket"}
            </span>
          </div>
          {tunnelStatus?.publicUrl ? (
            <div className="flex justify-between items-center gap-2">
              <span>Public URL:</span>
              <span className="font-mono text-neutral-800 dark:text-neutral-200 truncate">
                {tunnelStatus.publicUrl}
              </span>
            </div>
          ) : null}
          {syncStatus?.relay?.configured ? (
            <div className="flex justify-between items-center">
              <span>Internet Relay:</span>
              <span className="font-mono text-neutral-800 dark:text-neutral-200">
                {syncStatus.relay.connected
                  ? "Connected"
                  : (syncStatus.relay.error ?? "Connecting…")}
              </span>
            </div>
          ) : null}
          {activePairingCode ? (
            <div className="flex justify-between items-center">
              <span>Pairing code:</span>
              <span className="font-mono text-base font-semibold text-[#EC5E27]">
                {activePairingCode}
              </span>
            </div>
          ) : null}
          <div className="flex justify-between items-center">
            <span>Local Address:</span>
            <span className="font-mono text-neutral-800 dark:text-neutral-200">
              {activeLocalIp}:{activePort}
            </span>
          </div>
        </div>

        <div className="flex justify-between items-center mt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleRefreshToken}
            disabled={loading}
            className="text-xs text-neutral-600 dark:text-neutral-400 hover:text-[#EC5E27] gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Regenerate QR Key
          </Button>

          <Button
            variant="default"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="bg-[#EC5E27] hover:bg-[#d8511e] text-white font-medium px-4"
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
});
