import type { ReactNode } from "react";
import { AlertDialogHost } from "@/AlertDialogHost.js";
import { ConfirmDialogHost } from "@/ConfirmDialog.js";
import { CuaPermissionObservationAttachment } from "@/cua-permission/CuaPermissionObservationAttachment.js";
import { cn } from "@/components/lib/utils.js";
import type { SurfaceMode } from "@/root/types.js";

export function RootShell({
  children,
  surfaceMode = "desktop",
}: {
  children: ReactNode;
  surfaceMode?: SurfaceMode;
}) {
  const isMobileRemote = surfaceMode === "mobile-remote";
  // Web 远控在手机浏览器里不能用固定 100vh，
  // 地址栏收放会让底部输入区被裁到视口外；根节点改用动态视口高度。
  return (
    <div
      data-surface-mode={surfaceMode}
      className={cn(
        "relative h-dvh w-full overflow-hidden",
        isMobileRemote &&
          "pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]",
      )}
    >
      {children}
      <CuaPermissionObservationAttachment />
      <AlertDialogHost />
      <ConfirmDialogHost />
    </div>
  );
}
