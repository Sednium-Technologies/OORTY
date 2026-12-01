import { useState } from "react";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { Textarea } from "@/components/ui/textarea.js";

export function AifCommitNoteForm({
  committing,
  error,
  onCancel,
  onSubmit,
}: {
  committing: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (payload: {
    summary: string;
    content?: string;
    importance: number;
    tags: string[];
  }) => Promise<void>;
}) {
  const [summary, setSummary] = useState("");
  const [content, setContent] = useState("");
  const [importance, setImportance] = useState(0.85);
  const [tagsRaw, setTagsRaw] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async () => {
    const trimmed = summary.trim();
    if (!trimmed) {
      setLocalError("Note summary is required.");
      return;
    }
    setLocalError(null);
    const tags = tagsRaw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    await onSubmit({
      summary: trimmed,
      content: content.trim() || undefined,
      importance,
      tags,
    });
    setSummary("");
    setContent("");
    setTagsRaw("");
  };

  const targetRing =
    importance >= 0.7 ? "INT16_CORE" : importance >= 0.3 ? "INT8_RING" : "INT2_CRUST";

  return (
    <div className="mx-5 mt-4 space-y-3 rounded-xl border border-[#EC5E27]/40 bg-[#0F0F10] p-4">
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs uppercase tracking-wider text-[#EC5E27]">
          Atomic Note Commit (AIF_V4 Rewrite)
        </span>
        <span className="font-mono text-xs text-zinc-400">Target Ring: {targetRing}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Summary (e.g. Verified ChaCha20 nonce framing)"
          className="border-zinc-700 bg-[#18181B] font-mono text-xs text-[#FDFBF7]"
        />
        <div className="flex items-center gap-2">
          <Input
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder="Tags (comma-separated: arch,crypto)"
            className="border-zinc-700 bg-[#18181B] font-mono text-xs text-[#FDFBF7]"
          />
          <Input
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={importance}
            onChange={(e) => setImportance(Number(e.target.value) || 0)}
            aria-label="Importance"
            className="w-24 border-zinc-700 bg-[#18181B] font-mono text-xs text-[#FDFBF7]"
          />
        </div>
      </div>
      <Textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="Optional full note body (defaults to summary)"
        rows={2}
        className="border-zinc-700 bg-[#18181B] font-mono text-xs text-[#FDFBF7]"
      />
      {localError || error ? (
        <p className="font-mono text-xs text-red-400">{localError || error}</p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onCancel}
          className="font-mono text-xs text-zinc-400 hover:text-[#FDFBF7]"
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() => void handleSubmit()}
          disabled={committing}
          className="bg-[#EC5E27] font-mono text-xs text-[#FDFBF7] hover:bg-[#EC5E27]/90"
        >
          {committing ? "Encrypting..." : "Write Block"}
        </Button>
      </div>
    </div>
  );
}
