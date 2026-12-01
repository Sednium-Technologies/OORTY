import type { AifOrbitalRing } from "@oorty/shared";

export const RING_BADGE_STYLES: Record<AifOrbitalRing, string> = {
  INT16_CORE: "border-[#EC5E27]/60 bg-[#EC5E27]/15 text-[#EC5E27]",
  INT8_RING: "border-[#FDFBF7]/25 bg-[#FDFBF7]/10 text-[#FDFBF7]",
  INT2_CRUST: "border-zinc-700 bg-zinc-900 text-zinc-400",
};

export function formatAifUnixTimestamp(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return "—";
  const ms = ts > 1_000_000_000_000 ? ts : ts * 1000;
  try {
    return new Date(ms).toISOString().replace("T", " ").slice(0, 19);
  } catch {
    return String(ts);
  }
}

export function getAifErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
