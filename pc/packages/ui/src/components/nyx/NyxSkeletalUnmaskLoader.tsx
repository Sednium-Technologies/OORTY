import { useEffect, useMemo, useRef } from "react";
import type { NyxDiffusionFrame } from "@oorty/shared";
import { AlertTriangle, CheckCircle2, Sparkles } from "lucide-react";

export interface NyxSkeletalUnmaskLoaderProps {
  frame: NyxDiffusionFrame | null;
  isGenerating: boolean;
  error?: string | null;
  prompt?: string;
  displaySize?: number;
  className?: string;
}

function decodeFramePixels(frame: NyxDiffusionFrame): Uint8ClampedArray | null {
  if (frame.pixels instanceof Uint8Array) {
    return new Uint8ClampedArray(frame.pixels.buffer, frame.pixels.byteOffset, frame.pixels.byteLength);
  }
  if (Array.isArray(frame.pixels)) {
    return new Uint8ClampedArray(frame.pixels);
  }
  if (typeof frame.pixelsBase64 === "string" && frame.pixelsBase64.length > 0) {
    const binary = globalThis.atob(frame.pixelsBase64);
    const bytes = new Uint8ClampedArray(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return null;
}

export function NyxSkeletalUnmaskLoader({
  frame,
  isGenerating,
  error,
  prompt,
  displaySize = 192,
  className = "",
}: NyxSkeletalUnmaskLoaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const width = frame?.width && frame.width > 0 ? frame.width : 16;
  const height = frame?.height && frame.height > 0 ? frame.height : 16;

  const unmaskedPct = useMemo(() => {
    if (!frame) return 0;
    if (frame.isFinal) return 100;
    if (typeof frame.maskedRatio === "number" && Number.isFinite(frame.maskedRatio)) {
      return Math.round(Math.max(0, Math.min(1, 1 - frame.maskedRatio)) * 100);
    }
    if (frame.totalSteps > 0) {
      return Math.round(Math.max(0, Math.min(1, frame.step / frame.totalSteps)) * 100);
    }
    return 0;
  }, [frame]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const imgData = ctx.createImageData(width, height);
    const decoded = frame ? decodeFramePixels(frame) : null;

    if (decoded && decoded.length >= width * height * 4) {
      imgData.data.set(decoded.subarray(0, width * height * 4));
      ctx.putImageData(imgData, 0, 0);
      return;
    }

    if (!isGenerating || error) {
      ctx.clearRect(0, 0, width, height);
      return;
    }

    let rafId = 0;
    let tick = 0;
    const renderShimmer = () => {
      tick += 1;
      const shimmerImg = ctx.createImageData(width, height);
      const data = shimmerImg.data;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const idx = (y * width + x) * 4;
          const wave = Math.sin((x + y) * 0.6 - tick * 0.18) * 0.5 + 0.5;
          const checker = (x + y) % 2 === 0 ? 1 : 0.65;
          data[idx] = 0xec;
          data[idx + 1] = 0x5e;
          data[idx + 2] = 0x27;
          data[idx + 3] = Math.round((48 + wave * 130) * checker);
        }
      }
      ctx.putImageData(shimmerImg, 0, 0);
      rafId = globalThis.requestAnimationFrame(renderShimmer);
    };
    rafId = globalThis.requestAnimationFrame(renderShimmer);
    return () => globalThis.cancelAnimationFrame(rafId);
  }, [error, frame, height, isGenerating, width]);

  const showShimmerOverlay = Boolean(
    isGenerating &&
      !error &&
      (!frame || (!frame.isFinal && (frame.maskedRatio === undefined || frame.maskedRatio > 0))),
  );

  return (
    <div
      className={`rounded-xl border border-zinc-800 bg-[#0F0F10] p-4 text-[#FDFBF7] ${className}`}
      data-testid="nyx-skeletal-unmask-loader"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider">
          <span
            className={`h-2 w-2 rounded-full ${
              error
                ? "bg-red-500"
                : frame?.isFinal
                  ? "bg-emerald-400"
                  : isGenerating
                    ? "animate-pulse bg-[#EC5E27]"
                    : "bg-zinc-600"
            }`}
          />
          <span>
            {error
              ? "Nyx Diffusion Failed"
              : frame?.isFinal
                ? `Unmasked ${width}x${height}`
                : isGenerating
                  ? `Unmasking ${width}x${height}`
                  : "Nyx Sprite Canvas"}
          </span>
        </div>
        <div className="font-mono text-xs text-zinc-400">
          {frame ? `Step ${frame.step}/${frame.totalSteps} • ${unmaskedPct}%` : isGenerating ? "Initializing..." : "Idle"}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="mb-3 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/30 p-3 font-mono text-xs text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div className="min-w-0 break-words">{error}</div>
        </div>
      ) : null}

      <div className="flex flex-col items-center gap-3">
        <div
          className="relative overflow-hidden rounded-lg border border-zinc-800 bg-[#18181B]"
          style={{
            width: `${displaySize}px`,
            height: `${displaySize}px`,
            backgroundImage:
              "linear-gradient(45deg, #222227 25%, transparent 25%), linear-gradient(-45deg, #222227 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #222227 75%), linear-gradient(-45deg, transparent 75%, #222227 75%)",
            backgroundSize: "16px 16px",
            backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
          }}
        >
          <canvas
            ref={canvasRef}
            width={width}
            height={height}
            style={{
              width: "100%",
              height: "100%",
              imageRendering: "pixelated",
            }}
            className="block"
          />
          {showShimmerOverlay ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 animate-pulse border border-[#EC5E27]/40 bg-gradient-to-br from-[#EC5E27]/10 via-transparent to-[#EC5E27]/15"
            />
          ) : null}
        </div>

        <div className="w-full">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full transition-all duration-150 ${
                error ? "bg-red-500" : "bg-[#EC5E27]"
              }`}
              style={{ width: `${error ? 0 : unmaskedPct}%` }}
            />
          </div>
          {prompt ? (
            <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
              <span className="flex min-w-0 items-center gap-1.5 truncate">
                {frame?.isFinal && !error ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#EC5E27]" />
                )}
                <span className="truncate">{prompt}</span>
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
