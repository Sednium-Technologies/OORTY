import { memo, useEffect, useState, useCallback } from "react";
import { Cpu, HardDrive, Play, Square, FolderOpen, CheckCircle, AlertCircle } from "lucide-react";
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

interface GGUFStatus {
  running: boolean;
  port: number | null;
  modelPath: string | null;
  modelName: string | null;
  gpuLayers: number;
  contextSize: number;
  endpoint: string | null;
  error?: string;
}

export const OortyGGUFDialog = memo(function OortyGGUFDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [status, setStatus] = useState<GGUFStatus | null>(null);
  const [modelPath, setModelPath] = useState("");
  const [gpuLayers, setGpuLayers] = useState(99);
  const [contextSize, setContextSize] = useState(8192);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const oorty = (window as any).oorty;
      if (!oorty?.gguf) return;
      const s: GGUFStatus = await oorty.gguf.getStatus();
      setStatus(s);
      if (s.modelPath && !modelPath) {
        setModelPath(s.modelPath);
      }
    } catch (e) {
      console.error("[OortyGGUF] Error fetching status:", e);
    }
  }, [modelPath]);

  useEffect(() => {
    if (!open) return;
    fetchStatus();
    const timer = setInterval(fetchStatus, 3000);
    return () => clearInterval(timer);
  }, [open, fetchStatus]);

  const handleSelectFile = async () => {
    try {
      const oorty = (window as any).oorty;
      if (!oorty?.gguf) return;
      const path = await oorty.gguf.selectModel();
      if (path) {
        setModelPath(path);
      }
    } catch (e) {
      console.error("[OortyGGUF] File select error:", e);
    }
  };

  const handleStart = async () => {
    if (!modelPath) {
      setErrorMessage("Please select a valid .gguf model file.");
      return;
    }
    setErrorMessage(null);
    setLoading(true);
    try {
      const oorty = (window as any).oorty;
      if (oorty?.gguf) {
        await oorty.gguf.startServer({
          modelPath,
          gpuLayers,
          contextSize,
        });
        await fetchStatus();
      }
    } catch (e: any) {
      setErrorMessage(e.message || "Failed to start llama-server");
    } finally {
      setLoading(false);
    }
  };

  const handleStop = async () => {
    setLoading(true);
    try {
      const oorty = (window as any).oorty;
      if (oorty?.gguf) {
        await oorty.gguf.stopServer();
        await fetchStatus();
      }
    } catch (e: any) {
      setErrorMessage(e.message || "Failed to stop server");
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
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Model File (.gguf):
            </label>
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
