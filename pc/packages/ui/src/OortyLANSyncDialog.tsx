import { memo, useEffect, useState, useCallback } from "react";
import QRCode from "qrcode";
import { QrCode, Smartphone, RefreshCw, Wifi, CheckCircle2, ShieldCheck } from "lucide-react";
import type { OortyLANSyncStatus } from "@oorty/shared";
import { logger } from "@/logger.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { Button } from "@/components/ui/button.js";
import { Badge } from "@/components/ui/badge.js";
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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const platform = usePlatform();
  const native = platform.oortyNative;
  const [syncStatus, setSyncStatus] = useState<OortyLANSyncStatus | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>("");
  const [loading, setLoading] = useState(false);

  const fetchStatus = useCallback(async () => {
    if (!native) return;
    try {
      const status = await native.getLANSyncStatus();
      setSyncStatus(status);
      if (status.qrPayload) {
        const url = await QRCode.toDataURL(status.qrPayload, {
          width: 256,
          margin: 1,
          color: {
            dark: "#1E1E1E",
            light: "#FDFBF7",
          },
        });
        setQrCodeDataUrl(url);
      } else {
        setQrCodeDataUrl("");
      }
    } catch (error) {
      logger.warn("Oorty sync status unavailable", error);
    }
  }, [native]);

  useEffect(() => {
    if (!open || !native) return;
    void fetchStatus();
    void native
      .startLANSync()
      .then(() => fetchStatus())
      .catch((error) => {
        logger.warn("Oorty sync server could not start", error);
      });
    const timer = setInterval(() => void fetchStatus(), 3000);
    return () => clearInterval(timer);
  }, [open, fetchStatus, native]);

  const handleRefreshToken = async () => {
    if (!native) return;
    setLoading(true);
    try {
      await native.refreshLANSync();
      await fetchStatus();
    } finally {
      setLoading(false);
    }
  };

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
            Scan this QR code from the Oorty Android app, compare the six-digit pairing code, and
            confirm it on the phone before remote control or migration is enabled.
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
            {syncStatus?.connectedClients && syncStatus.connectedClients > 0 ? (
              <Badge
                variant="outline"
                className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1.5 py-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {syncStatus.connectedClients} Mobile App Connected
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1.5 py-1"
              >
                <Wifi className="w-3.5 h-3.5" />
                Waiting for mobile scan on LAN
              </Badge>
            )}
          </div>
        </div>

        <div className="space-y-2 text-xs text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-[#1E1E1E] p-3 rounded-lg border border-neutral-200 dark:border-neutral-800">
          <div className="flex justify-between items-center">
            <span className="font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#EC5E27]" />
              Security Protocol:
            </span>
            <span className="text-neutral-800 dark:text-neutral-200 font-mono">
              Trusted LAN WebSocket
            </span>
          </div>
          {syncStatus?.pairingCode ? (
            <div className="flex justify-between items-center">
              <span>Pairing code:</span>
              <span className="font-mono text-base font-semibold text-[#EC5E27]">
                {syncStatus.pairingCode}
              </span>
            </div>
          ) : null}
          <div className="flex justify-between items-center">
            <span>Local Address:</span>
            <span className="font-mono text-neutral-800 dark:text-neutral-200">
              {syncStatus?.localIp}:{syncStatus?.port}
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
