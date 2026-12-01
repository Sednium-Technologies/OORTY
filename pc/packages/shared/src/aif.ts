export type AifOrbitalRing = "INT16_CORE" | "INT8_RING" | "INT2_CRUST";

export interface AifBlockSummary {
  id: string;
  ring: AifOrbitalRing;
  importance: number;
  timestamp: number;
  size: number;
  offset: number;
  topicTags: string[];
  metadata: Record<string, unknown>;
  summary?: string;
}

export interface AifGraphLink {
  source: string;
  target: string;
  relationship: string;
  parentFileHash?: string;
}

export interface AifInspectResult {
  path: string;
  formatVersion: string;
  projectId: string;
  modelId: string;
  globalMetadata: Record<string, unknown>;
  ringCounts: Record<AifOrbitalRing | string, number>;
  blockCount: number;
  blocks: AifBlockSummary[];
  graphLinks: AifGraphLink[];
}

export interface AifDecryptedBlock {
  id: string;
  entry: AifBlockSummary;
  data: unknown;
  text?: string;
  summary?: string;
  tags: string[];
}

export interface AifSearchMatch {
  id: string;
  ring: AifOrbitalRing;
  importance: number;
  timestamp: number;
  summary?: string;
  tags: string[];
  preview: string;
  data: unknown;
}

export interface AifAppendNoteRequest {
  path: string;
  summary: string;
  content?: string;
  importance: number;
  tags: string[];
  projectId?: string;
  modelId?: string;
}
