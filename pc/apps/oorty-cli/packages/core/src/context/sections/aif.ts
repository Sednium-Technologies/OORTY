// ============================================================
// AIF Cognitive Memory & Synaptic Bridge Section Builder
// ============================================================

import type { ContextSection } from "../types.js";
import { estimateTokens } from "../utils.js";

export function buildAifContextSection(_memoryRoot?: string): ContextSection {
  const content = buildAifContent();

  return {
    name: "AIF Cognitive Memory & Synaptic Bridge",
    source: "aif",
    injectionTarget: "system",
    cacheHint: "stable",
    chars: content.length,
    tokens: estimateTokens(content),
    content,
    preview: content.slice(0, 100),
  };
}

function buildAifContent(): string {
  return [
    "# AIF Cognitive Memory & Synaptic Bridge (v4.1)",
    "",
    "You have access to the AIF cognitive memory framework. Follow the operational protocol across turns:",
    "",
    "## Operational Protocol",
    "1. **Chat Boot Radar**: Run `aif start` at the beginning of a session or task to initialize your cognitive radar and inspect active project contexts.",
    "2. **Context Search**: Run `aif search \"<keywords>\"` before planning or modifying code. Query prior patterns, architecture decisions, and bug resolutions.",
    "3. **Pre-Task Volatile Scratch**: Run `aif scratch \"<current goal, task spec, working state>\"` before multi-step tasks, multi-file edits, or subagent fan-outs.",
    "4. **End-of-Turn Cognitive Commit**: Run `aif note --importance <0.0-1.0> --summary \"<concise summary of decisions and code modifications>\"` before completing any turn.",
    "",
    "## Cognitive Ring Hierarchy",
    "- **0.70 - 1.00 (Red Core / INT16_CORE)**: Critical architecture, breaking changes, database schemas, cryptographic contracts, and fundamental invariants.",
    "- **0.30 - 0.69 (Black Middle Ring / INT8_RING)**: Feature implementation notes, bug fixes, edge-case handlers, and reusable component patterns.",
    "- **0.00 - 0.29 (Blue Outer Crust / INT2_CRUST)**: Transient observations, exploratory findings, scratch notes, and conversation-local context.",
  ].join("\n");
}
