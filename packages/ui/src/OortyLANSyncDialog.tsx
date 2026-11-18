import { memo, useEffect, useState, useCallback } from "react";
import QRCode from "qrcode";
import {
  QrCode,
  Smartphone,
  RefreshCw,
  Wifi,
  CheckCircle2,
  ShieldCheck,
  TriangleAlert,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { Badge } from "@/components/ui/badge.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";

interface SyncStatus {
  active: boolean;
  port: number;
  localIp: string;
  qrPayload: string;
  connectedClients: number;
  expiresAt: number | null;
}

interface OortySyncBridge {
  getStatus(): Promise<SyncStatus>;
  start(port?: number): Promise<unknown>;
  refreshToken(): Promise<unknown>;
}

function readSyncBridge(): OortySyncBridge | null {
  const bridge = (window as unknown as { oorty?: { sync?: OortySyncBridge } }).oorty?.sync;
  return bridge ?? null;
}

export const OortyLANSyncDialog = memo(function OortyLANSyncDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { intl } = useZCodeIntl();
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>("");
  const [loading, setLoading] = useState(false);
  // Bugfix: 此前所有 IPC 失败都被吞进 console.error，界面永远停在
  // "Generating Pairing Token..."，用户既看不到原因也没有重试入口，
  // 实际效果就是"进得去出不来"。这里保留一条真实失败状态当作退出路径。
  const [failure, setFailure] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    const bridge = readSyncBridge();
    if (!bridge) return false;
    try {
      const status = await bridge.getStatus();
      setSyncStatus(status);
      setFailure(null);
      if (status.qrPayload) {
        const url = await QRCode.toDataURL(status.qrPayload, {
          width: 256,
          margin: 1,
          color: {
            dark: "#1E1E1E",
            light: "#FFFFFF",
          },
        });
        setQrCodeDataUrl(url);
      } else {
        setQrCodeDataUrl("");
      }
      return true;
    } catch (error) {
      logger.warn("[OortySync] 读取同步状态失败", { error: String(error) });
      setFailure(String(error));
      return false;
    }
  }, []);

  const startSyncServer = useCallback(async () => {
    const bridge = readSyncBridge();
    if (!bridge) return;
    try {
      await bridge.start();
      setFailure(null);
    } catch (error) {
      // Bugfix: 原实现漏了 catch，start() 失败会变成未处理 rejection，
      // 界面既不报错也不重试，直接退化成永久 loading。
      logger.warn("[OortySync] 启动配对服务失败", { error: String(error) });
      setFailure(String(error));
    }
    await fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    if (!open) return;
    void startSyncServer();

    const timer = setInterval(() => void fetchStatus(), 3000);
    return () => clearInterval(timer);
  }, [open, fetchStatus, startSyncServer]);

  const handleRefreshToken = useCallback(async () => {
    setLoading(true);
    try {
      const bridge = readSyncBridge();
      if (bridge) {
        await bridge.refreshToken();
        await fetchStatus();
      }
    } catch (error) {
      logger.warn("[OortySync] 重新生成配对码失败", { error: String(error) });
      setFailure(String(error));
    } finally {
      setLoading(false);
    }
  }, [fetchStatus]);

  const connectedClients = syncStatus?.connectedClients ?? 0;
  const localAddress =
    syncStatus?.localIp && syncStatus.port
      ? `${syncStatus.localIp}:${syncStatus.port}`
      : intl.formatMessage({ id: "oortySync.localAddressUnavailable" });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="max-w-md gap-0 overflow-hidden rounded-2xl p-0"
        data-testid="oorty-sync-dialog"
      >
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          // Bugfix: 该弹窗贴近桌面窗口顶部，默认关闭按钮落在 Electron drag 区里容易点不中，
          // 这是 WebRemoteControlDialog 已记录过的同类问题。这里改成显式 no-drag 关闭按钮，
          // 保证用户永远有一条可见的退出路径（底部还有一个文字"关闭"按钮兜底）。
          className="absolute top-2 right-2 z-20 enabled:cursor-pointer [app-region:no-drag]"
          onClick={() => onOpenChange(false)}
          data-testid="oorty-sync-close"
        >
          <XIcon />
          <span className="sr-only">{intl.formatMessage({ id: "oortySync.close" })}</span>
        </Button>

        <div className="max-h-[calc(100vh-6rem)] min-h-0 overflow-y-auto p-5">
          <DialogHeader className="space-y-2 pr-8">
            <div className="flex items-center gap-2">
              <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-surface text-primary">
                <Smartphone className="size-5" />
              </div>
              <div className="space-y-1">
                <DialogTitle>{intl.formatMessage({ id: "oortySync.title" })}</DialogTitle>
                <DialogDescription>
                  {intl.formatMessage({ id: "oortySync.description" })}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-border bg-card p-4">
            {failure && !qrCodeDataUrl ? (
              <div
                className="flex w-56 min-h-56 flex-col items-center justify-center gap-2 text-center"
                data-testid="oorty-sync-error"
              >
                <TriangleAlert className="size-8 text-destructive" />
                <p className="text-ui-base font-medium text-foreground">
                  {intl.formatMessage({ id: "oortySync.failedTitle" })}
                </p>
                <p className="text-ui-sm text-foreground-subtle">
                  {intl.formatMessage({ id: "oortySync.failedDescription" })}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2 gap-1.5 enabled:cursor-pointer"
                  onClick={() => void startSyncServer()}
                >
                  <RefreshCw className="size-3.5" />
                  {intl.formatMessage({ id: "oortySync.retry" })}
                </Button>
              </div>
            ) : qrCodeDataUrl ? (
              <div className="rounded-xl border border-border bg-background p-3">
                <img
                  src={qrCodeDataUrl}
                  alt={intl.formatMessage({ id: "oortySync.title" })}
                  className="size-56 rounded-lg object-contain"
                />
              </div>
            ) : (
              <div className="flex w-56 min-h-56 flex-col items-center justify-center gap-2 text-foreground-subtle">
                <QrCode className="size-10 animate-pulse text-primary" />
                <span className="text-ui-sm">{intl.formatMessage({ id: "oortySync.preparing" })}</span>
              </div>
            )}

            <div className="mt-4 flex items-center gap-2">
              {connectedClients > 0 ? (
                <Badge variant="outline" className="gap-1.5 border-success/30 bg-success/10 py-1 text-success">
                  <CheckCircle2 className="size-3.5" />
                  {intl.formatMessage({ id: "oortySync.connected" }, { count: String(connectedClients) })}
                </Badge>
              ) : (
                <Badge variant="outline" className="gap-1.5 border-warning/30 bg-warning/10 py-1 text-warning">
                  <Wifi className="size-3.5" />
                  {intl.formatMessage({ id: "oortySync.waiting" })}
                </Badge>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-2 rounded-lg border border-border bg-surface p-3 text-ui-sm text-foreground-subtle">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 font-semibold">
                <ShieldCheck className="size-3.5 text-primary" />
                {intl.formatMessage({ id: "oortySync.security" })}
              </span>
              <span className="font-mono text-foreground">
                {intl.formatMessage({ id: "oortySync.securityValue" })}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>{intl.formatMessage({ id: "oortySync.localAddress" })}</span>
              {/* Bugfix: 此前无条件渲染 `{localIp}:{port}`，状态未就绪时字面显示
                  "undefined:undefined"，看起来像界面坏掉了。 */}
              <span className="truncate font-mono text-foreground">{localAddress}</span>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleRefreshToken()}
              disabled={loading}
              className="gap-1.5 text-foreground-subtle enabled:cursor-pointer"
            >
              <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
              {intl.formatMessage({ id: "oortySync.regenerate" })}
            </Button>

            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="px-4 font-medium"
              data-testid="oorty-sync-done"
            >
              {intl.formatMessage({ id: "oortySync.close" })}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
});
