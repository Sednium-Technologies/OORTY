import type { AifDecryptedBlock } from "@oorty/shared";
import { Database, Lock, Tag } from "lucide-react";
import { formatAifUnixTimestamp, RING_BADGE_STYLES } from "./aifUiUtils.js";

export function AifBlockDetailPane({
  selectedBlockId,
  decrypting,
  decryptError,
  decryptedBlock,
}: {
  selectedBlockId: string | null;
  decrypting: boolean;
  decryptError: string | null;
  decryptedBlock: AifDecryptedBlock | null;
}) {
  if (!selectedBlockId) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center font-mono text-xs text-zinc-500">
        <Database className="h-6 w-6 text-zinc-600" />
        <span>Select a block from the orbital index to verify &amp; decrypt.</span>
      </div>
    );
  }

  if (decrypting) {
    return (
      <div className="flex flex-1 items-center justify-center font-mono text-xs text-zinc-400">
        Deriving ChaCha20 block key &amp; verifying HMAC-SHA256...
      </div>
    );
  }

  if (decryptError) {
    return (
      <div className="rounded-lg border border-red-500/40 bg-red-950/30 p-3 font-mono text-xs text-red-200">
        {decryptError}
      </div>
    );
  }

  if (!decryptedBlock) {
    return null;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-[#EC5E27]" />
            <span className="font-mono text-xs font-semibold text-[#FDFBF7]">
              {decryptedBlock.id}
            </span>
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-400">
            {formatAifUnixTimestamp(decryptedBlock.entry.timestamp)} • offset{" "}
            {decryptedBlock.entry.offset} • {decryptedBlock.entry.size} bytes
          </div>
        </div>
        <span
          className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] ${RING_BADGE_STYLES[decryptedBlock.entry.ring]}`}
        >
          {decryptedBlock.entry.ring} ({decryptedBlock.entry.importance.toFixed(2)})
        </span>
      </div>

      {decryptedBlock.tags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag className="h-3 w-3 text-zinc-500" />
          {decryptedBlock.tags.map((tag) => (
            <span
              key={tag}
              className="rounded border border-zinc-700 bg-[#0F0F10] px-2 py-0.5 font-mono text-[10px] text-zinc-300"
            >
              {tag}
            </span>
          ))}
        </div>
      ) : null}

      {decryptedBlock.text ? (
        <div className="rounded-lg border border-zinc-800 bg-[#0F0F10] p-3">
          <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
            Decrypted Text
          </div>
          <p className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-[#FDFBF7]">
            {decryptedBlock.text}
          </p>
        </div>
      ) : null}

      <div className="rounded-lg border border-zinc-800 bg-[#0F0F10] p-3">
        <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
          Verified JSON Payload
        </div>
        <pre className="max-h-56 overflow-auto font-mono text-[11px] leading-relaxed text-zinc-300">
          {JSON.stringify(decryptedBlock.data, null, 2)}
        </pre>
      </div>
    </div>
  );
}
