import { memo, useEffect, useState, useCallback } from "react";
import { Cpu, HardDrive, Play, Square, FolderOpen, CheckCircle, AlertCircle } from "lucide-react";
import type { OortyGGUFStatus } from "@oorty/shared";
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

export const OortyGGUFDialog = memo(function OortyGGUFDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const platform = usePlatform();
  const native = platform.oortyNative;
  const [status, setStatus] = useState<OortyGGUFStatus | null>(null);
  const [modelPath, setModelPath] = useState("");
  const [mmprojPath, setMmprojPath] = useState("");
  const [gpuLayers, setGpuLayers] = useState(99);
  const [contextSize, setContextSize] = useState(8192);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hardwareInfo, setHardwareInfo] = useState<string>("");

  const fetchStatus = useCallback(async () => {
    if (!native) return;
    try {
      const nextStatus = await native.getGGUFStatus();
      setStatus(nextStatus);
      setModelPath((currentPath) => currentPath || nextStatus.modelPath || "");
      setMmprojPath((currentMmproj) => currentMmproj || nextStatus.mmprojPath || "");
      if (native.getHardwareProfile) {
        const profile = await native.getHardwareProfile();
        setHardwareInfo(
          `${profile.gpuVendor.toUpperCase()} (${profile.vulkanAvailable ? "Vulkan" : profile.cudaAvailable ? "CUDA" : "CPU"}) • ${profile.cpuCores} Cores • ${profile.totalRamGb}GB RAM`
        );
      }
    } catch (error) {
      logger.warn("Oorty GGUF status unavailable", error);
    }
  }, [native]);

  useEffect(() => {
    if (!open) return;
    void fetchStatus();
    const timer = setInterval(() => void fetchStatus(), 3000);
    return () => clearInterval(timer);
  }, [open, fetchStatus]);

  const handleSelectFile = async () => {
    if (!native) return;
    try {
      const path = await native.selectGGUFModel();
      if (path) {
        setModelPath(path);
        if (native.inspectModel) {
          const cap = await native.inspectModel(path, mmprojPath);
          if (cap.vision) {
            logger.info("Selected model has vision capabilities");
          }
        }
      }
    } catch (error) {
      logger.warn("Oorty GGUF model selection failed", error);
    }
  };

  const handleSelectMmproj = async () => {
    if (!native) return;
    try {
      const path = await native.selectMmproj?.();
      if (path) setMmprojPath(path);
    } catch (error) {
      logger.warn("Oorty GGUF mmproj selection failed", error);
    }
  };

  const handleStart = async () => {
    if (!modelPath) {
      setErrorMessage("Please select a valid .gguf model file.");
      return;
    }
    if (!native) return;
    setErrorMessage(null);
    setLoading(true);
    try {
      await native.startGGUFServer({
        modelPath,
        gpuLayers,
        contextSize,
        mmprojPath: mmprojPath.trim() || undefined,
      });
      await fetchStatus();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to start llama-server");
    } finally {
      setLoading(false);
    }
  };

  const handleStop = async () => {
    if (!native) return;
    setLoading(true);
    try {
      await native.stopGGUFServer();
      await fetchStatus();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to stop server");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-[#FDFBF7] dark:bg-[#181818] border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 font-sans">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <Cpu className="w-5 h-5 text-[#EC5E27]" />
            <DialogTitle className="text-xl font-bold tracking-tight">
              Local GGUF Engine (llama.cpp)
            </DialogTitle>
          </div>
          <DialogDescription className="text-neutral-600 dark:text-neutral-400 text-sm">
            Load local quantized GGUF weights directly on your PC with full crash-isolation and GPU
            offload.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Status Banner */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-neutral-100 dark:bg-[#202020] border border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">Engine Status:</span>
              {status?.running ? (
                <Badge
                  variant="outline"
                  className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 gap-1"
                >
                  <CheckCircle className="w-3 h-3" />
                  Running ({status.modelName})
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="bg-neutral-500/10 text-neutral-600 dark:text-neutral-400 border-neutral-500/30"
                >
                  Stopped
                </Badge>
              )}
            </div>
            {status?.endpoint && (
              <span className="text-[11px] font-mono text-[#EC5E27]">{status.endpoint}</span>
            )}
          </div>

          {errorMessage && (
            <div className="p-3 text-xs rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Model File Selection */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Model File (.gguf):
              </label>
              {status?.isVisionReady && (
                <Badge variant="outline" className="text-[10px] bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/30">
                  Vision Ready
                </Badge>
              )}
            </div>
            <div className="flex gap-2">
              <Input
                value={modelPath}
                onChange={(e) => setModelPath(e.target.value)}
                placeholder="/path/to/qwen2.5-coder-7b.Q4_K_M.gguf"
                disabled={status?.running || loading}
                className="text-xs font-mono bg-white dark:bg-[#222222] border-neutral-200 dark:border-neutral-700"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={handleSelectFile}
                disabled={status?.running || loading}
                className="shrink-0 gap-1.5 text-xs border-neutral-200 dark:border-neutral-700"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#EC5E27]" />
                Browse
              </Button>
            </div>
          </div>

          {/* Optional Vision Projector (mmproj) */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
              <span>Vision Projector (optional .gguf mmproj):</span>
              {mmprojPath && (
                <span className="text-[10px] text-purple-500 font-normal">Enabled</span>
              )}
            </label>
            <div className="flex gap-2">
              <Input
                value={mmprojPath}
                onChange={(e) => setMmprojPath(e.target.value)}
                placeholder="/path/to/mmproj-model-f16.gguf"
                disabled={status?.running || loading}
                className="text-xs font-mono bg-white dark:bg-[#222222] border-neutral-200 dark:border-neutral-700"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={handleSelectMmproj}
                disabled={status?.running || loading}
                className="shrink-0 gap-1.5 text-xs border-neutral-200 dark:border-neutral-700"
              >
                <FolderOpen className="w-3.5 h-3.5 text-purple-500" />
                Browse
              </Button>
            </div>
          </div>

          {hardwareInfo && (
            <div className="text-[11px] font-mono text-neutral-500 px-1">
              ⚡ Hardware: {hardwareInfo}
            </div>
          )}

          {/* Execution Configuration */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-[#EC5E27]" />
                GPU Offload Layers:
              </label>
              <Input
                type="number"
                min={0}
                max={99}
                value={gpuLayers}
                onChange={(e) => setGpuLayers(parseInt(e.target.value, 10) || 0)}
                disabled={status?.running || loading}
                className="text-xs bg-white dark:bg-[#222222] border-neutral-200 dark:border-neutral-700"
              />
              <span className="text-[10px] text-neutral-500">
                99 = All layers offloaded to VRAM
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#EC5E27]" />
                Context Window (Tokens):
              </label>
              <Input
                type="number"
                step={4096}
                min={2048}
                max={65536}
                value={contextSize}
                onChange={(e) => setContextSize(parseInt(e.target.value, 10) || 8192)}
                disabled={status?.running || loading}
                className="text-xs bg-white dark:bg-[#222222] border-neutral-200 dark:border-neutral-700"
              />
              <span className="text-[10px] text-neutral-500">Default 8192 for coding agents</span>
            </div>
          </div>
        </div>

        <div className="flex justify-between items-center mt-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="text-xs text-neutral-600 dark:text-neutral-400"
          >
            Close
          </Button>

          {status?.running ? (
            <Button
              variant="destructive"
              size="sm"
              onClick={handleStop}
              disabled={loading}
              className="gap-1.5 text-xs font-medium"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop Local Engine
            </Button>
          ) : (
            <Button
              variant="default"
              size="sm"
              onClick={handleStart}
              disabled={loading || !modelPath}
              className="bg-[#EC5E27] hover:bg-[#d8511e] text-white gap-1.5 text-xs font-medium px-4"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {loading ? "Starting..." : "Start Local Engine"}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
});
