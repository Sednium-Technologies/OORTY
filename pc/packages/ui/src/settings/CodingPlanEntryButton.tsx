import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button.js";

export function useCodingPlanEntryGate(): {
  status: "ready" | "loading" | "error";
  label: string | undefined;
  retry: (() => void) | undefined;
} {
  const status: "ready" | "loading" | "error" = "ready";
  return { status, label: undefined, retry: undefined };
}

export function CodingPlanEntryButton(
  _props: ComponentProps<typeof Button> & { bypassGate?: boolean },
) {
  return null;
}
