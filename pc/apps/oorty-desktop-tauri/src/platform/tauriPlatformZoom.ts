import type { WindowControlsOverlayMetrics } from "@oorty/shared";

const DESKTOP_ZOOM_MIN_LEVEL = -3;
const DESKTOP_ZOOM_MAX_LEVEL = 5;
const DESKTOP_ZOOM_FACTOR_STEP = 1.1;

export function clampDesktopZoomLevel(level: number): number {
  return Math.min(DESKTOP_ZOOM_MAX_LEVEL, Math.max(DESKTOP_ZOOM_MIN_LEVEL, level));
}

export function resolveDesktopZoomFactor(level: number): number {
  return Math.pow(DESKTOP_ZOOM_FACTOR_STEP, clampDesktopZoomLevel(level));
}

export function resolveOverlayMetrics(level: number): WindowControlsOverlayMetrics {
  const factor = resolveDesktopZoomFactor(level);
  const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/Mac/i.test(userAgent)) {
    return { leftPaddingPx: Math.round(96 / factor) };
  }
  if (/Windows/i.test(userAgent)) {
    return {
      rightPaddingPx: Math.round(136 / factor),
      titleBarHeightPx: Math.round(48 * factor),
    };
  }
  return {};
}
