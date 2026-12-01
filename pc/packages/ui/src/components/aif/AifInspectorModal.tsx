import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AifBlockSummary,
  AifDecryptedBlock,
  AifInspectResult,
  AifOrbitalRing,
  AifSearchMatch,
} from "@oorty/shared";
import { AlertTriangle, Plus, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { usePlatform } from "@/hooks/usePlatform.js";
import { Button } from "@/components/ui/button.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.js";
import { Input } from "@/components/ui/input.js";
import { AifBlockDetailPane } from "./AifBlockDetailPane.js";
import { AifCommitNoteForm } from "./AifCommitNoteForm.js";
import {
  formatAifUnixTimestamp,
  getAifErrorMessage,
  RING_BADGE_STYLES,
} from "./aifUiUtils.js";

type RingFilter = "ALL" | AifOrbitalRing;

export interface AifInspectorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filePath: string | null;
  fileName?: string;
}

export function AifInspectorModal({
  open,
  onOpenChange,
  filePath,
  fileName,
}: AifInspectorModalProps) {
  const platform = usePlatform();
  const native = platform.oortyNative;

  const [inspectResult, setInspectResult] = useState<AifInspectResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [ringFilter, setRingFilter] = useState<RingFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMatches, setSearchMatches] = useState<AifSearchMatch[] | null>(null);
  const [searching, setSearching] = useState(false);

  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [decryptedBlock, setDecryptedBlock] = useState<AifDecryptedBlock | null>(null);
  const [decrypting, setDecrypting] = useState(false);
  const [decryptError, setDecryptError] = useState<string | null>(null);

  const [showCommitForm, setShowCommitForm] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);

  const loadHeader = useCallback(async () => {
    if (!filePath || !native?.aifInspect) return;
    setLoading(true);
    setError(null);
    try {
      const result = await native.aifInspect(filePath);
      setInspectResult(result);
    } catch (err) {
      setInspectResult(null);
      setError(getAifErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [filePath, native]);

  useEffect(() => {
    if (!open) return;
    setSelectedBlockId(null);
    setDecryptedBlock(null);
    setDecryptError(null);
    setSearchQuery("");
    setSearchMatches(null);
    setRingFilter("ALL");
    setShowCommitForm(false);
    setCommitError(null);
    void loadHeader();
  }, [open, loadHeader]);

  const handleSelectBlock = useCallback(
    async (blockId: string) => {
      if (!filePath || !native?.aifReadBlock) return;
      setSelectedBlockId(blockId);
      setDecrypting(true);
      setDecryptError(null);
      try {
        const block = await native.aifReadBlock(filePath, blockId);
        setDecryptedBlock(block);
      } catch (err) {
        setDecryptedBlock(null);
        setDecryptError(getAifErrorMessage(err));
      } finally {
        setDecrypting(false);
      }
    },
    [filePath, native],
  );

  const handleSearch = useCallback(async () => {
    if (!filePath || !native?.aifSearch) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchMatches(null);
      return;
    }
    setSearching(true);
    setError(null);
    try {
      const matches = await native.aifSearch(filePath, trimmed);
      setSearchMatches(matches);
    } catch (err) {
      setError(getAifErrorMessage(err));
    } finally {
      setSearching(false);
    }
  }, [filePath, native, searchQuery]);

  const handleCommitNote = useCallback(
    async (payload: {
      summary: string;
      content?: string;
      importance: number;
      tags: string[];
    }) => {
      if (!filePath || !native?.aifAppendNote) return;
      setCommitting(true);
      setCommitError(null);
      try {
        const updated = await native.aifAppendNote({
          path: filePath,
          summary: payload.summary,
          content: payload.content,
          importance: payload.importance,
          tags: payload.tags,
          projectId: inspectResult?.projectId,
          modelId: inspectResult?.modelId,
        });
        setInspectResult(updated);
        setShowCommitForm(false);
        setSearchMatches(null);
        const newest = updated.blocks[0];
        if (newest) {
          void handleSelectBlock(newest.id);
        }
      } catch (err) {
        setCommitError(getAifErrorMessage(err));
      } finally {
        setCommitting(false);
      }
    },
    [
      filePath,
      handleSelectBlock,
      inspectResult?.modelId,
      inspectResult?.projectId,
      native,
    ],
  );

  const visibleBlocks = useMemo<AifBlockSummary[]>(() => {
    const baseBlocks = inspectResult?.blocks ?? [];
    const matchedIds = searchMatches ? new Set(searchMatches.map((m) => m.id)) : null;
    return baseBlocks.filter((block) => {
      if (ringFilter !== "ALL" && block.ring !== ringFilter) return false;
      if (matchedIds && !matchedIds.has(block.id)) return false;
      return true;
    });
  }, [inspectResult, ringFilter, searchMatches]);

  const ringButtons: Array<{ ring: AifOrbitalRing; count: number; labelClass: string }> = [
    {
      ring: "INT16_CORE",
      count: inspectResult?.ringCounts?.INT16_CORE ?? 0,
      labelClass: "text-[#EC5E27]",
    },
    {
      ring: "INT8_RING",
      count: inspectResult?.ringCounts?.INT8_RING ?? 0,
      labelClass: "text-zinc-300",
    },
    {
      ring: "INT2_CRUST",
      count: inspectResult?.ringCounts?.INT2_CRUST ?? 0,
      labelClass: "text-zinc-400",
    },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl border border-zinc-800 bg-[#18181B] p-0 text-[#FDFBF7] shadow-2xl">
        <DialogHeader className="border-b border-zinc-800 bg-[#0F0F10] px-5 py-4 pr-12">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#EC5E27]" />
                <DialogTitle className="truncate font-mono text-sm uppercase tracking-wider text-[#FDFBF7]">
                  AIF v4.1 Inspector // {fileName ?? filePath ?? "memory.ai"}
                </DialogTitle>
              </div>
              <DialogDescription className="mt-1 truncate font-mono text-xs text-zinc-400">
                {filePath ?? "No file selected"}
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadHeader()}
                disabled={loading || !native?.aifInspect}
                className="border-zinc-700 bg-[#18181B] font-mono text-xs text-[#FDFBF7] hover:bg-zinc-800"
              >
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setShowCommitForm((prev) => !prev)}
                disabled={!native?.aifAppendNote}
                className="bg-[#EC5E27] font-mono text-xs text-[#FDFBF7] hover:bg-[#EC5E27]/90"
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Commit Note
              </Button>
            </div>
          </div>
        </DialogHeader>

        {!native?.aifInspect ? (
          <div className="m-5 rounded-xl border border-zinc-800 bg-[#0F0F10] p-6 text-center font-mono text-xs text-zinc-400">
            Native AIF v4.1 codec is only available in Oorty Desktop.
          </div>
        ) : (
          <div className="flex max-h-[75vh] flex-col overflow-hidden">
            <div className="grid grid-cols-2 gap-3 border-b border-zinc-800 bg-[#18181B] px-5 py-3 sm:grid-cols-5">
              <div className="rounded-lg border border-zinc-800 bg-[#0F0F10] px-3 py-2">
                <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Container
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-[#FDFBF7]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#EC5E27]" />
                  <span>{inspectResult?.formatVersion ?? "—"}</span>
                </div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-[#0F0F10] px-3 py-2">
                <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Project // Model
                </div>
                <div className="mt-0.5 truncate font-mono text-xs text-[#FDFBF7]">
                  {inspectResult ? `${inspectResult.projectId} / ${inspectResult.modelId}` : "—"}
                </div>
              </div>
              {ringButtons.map(({ ring, count, labelClass }) => (
                <button
                  key={ring}
                  type="button"
                  onClick={() => setRingFilter((prev) => (prev === ring ? "ALL" : ring))}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                    ringFilter === ring
                      ? "border-[#EC5E27] bg-[#EC5E27]/15"
                      : "border-zinc-800 bg-[#0F0F10] hover:border-zinc-700"
                  }`}
                >
                  <div className={`font-mono text-[10px] uppercase tracking-wider ${labelClass}`}>
                    {ring}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#FDFBF7]">
                    {count}
                  </div>
                </button>
              ))}
            </div>

            {error ? (
              <div className="mx-5 mt-4 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/30 p-3 font-mono text-xs text-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div className="min-w-0 break-words">{error}</div>
              </div>
            ) : null}

            {showCommitForm ? (
              <AifCommitNoteForm
                committing={committing}
                error={commitError}
                onCancel={() => setShowCommitForm(false)}
                onSubmit={handleCommitNote}
              />
            ) : null}

            <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-5 py-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <Input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (!e.target.value.trim()) setSearchMatches(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleSearch();
                  }}
                  placeholder="Search decrypted blocks, summaries, tags..."
                  className="border-zinc-800 bg-[#0F0F10] pl-8 font-mono text-xs text-[#FDFBF7]"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleSearch()}
                disabled={searching}
                className="border-zinc-700 bg-[#0F0F10] font-mono text-xs text-[#FDFBF7] hover:bg-zinc-800"
              >
                {searching ? "Decrypting..." : "Search Payload"}
              </Button>
              {ringFilter !== "ALL" || searchMatches !== null ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setRingFilter("ALL");
                    setSearchQuery("");
                    setSearchMatches(null);
                  }}
                  className="font-mono text-xs text-zinc-400 hover:text-[#FDFBF7]"
                >
                  Clear Filter
                </Button>
              ) : null}
            </div>

            <div className="grid min-h-[340px] flex-1 overflow-hidden md:grid-cols-12">
              <div className="overflow-y-auto border-b border-zinc-800 bg-[#0F0F10] md:col-span-5 md:border-r md:border-b-0">
                {loading && !inspectResult ? (
                  <div className="p-6 font-mono text-xs text-zinc-400">
                    Verifying header HMAC...
                  </div>
                ) : visibleBlocks.length === 0 ? (
                  <div className="p-6 text-center font-mono text-xs text-zinc-500">
                    No blocks match the current filter.
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-800/80">
                    {visibleBlocks.map((block) => (
                      <button
                        key={block.id}
                        type="button"
                        onClick={() => void handleSelectBlock(block.id)}
                        className={`w-full px-4 py-3 text-left transition-colors ${
                          selectedBlockId === block.id ? "bg-[#EC5E27]/12" : "hover:bg-zinc-900"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] ${RING_BADGE_STYLES[block.ring]}`}
                          >
                            {block.ring}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-400">
                            score {block.importance.toFixed(2)} • {block.size}B
                          </span>
                        </div>
                        <div className="mt-1.5 truncate font-mono text-xs font-medium text-[#FDFBF7]">
                          {block.summary || block.id}
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px] text-zinc-500">
                          <span className="truncate">{block.id}</span>
                          <span className="shrink-0">
                            {formatAifUnixTimestamp(block.timestamp)}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col overflow-y-auto bg-[#18181B] p-4 md:col-span-7">
                <AifBlockDetailPane
                  selectedBlockId={selectedBlockId}
                  decrypting={decrypting}
                  decryptError={decryptError}
                  decryptedBlock={decryptedBlock}
                />
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
