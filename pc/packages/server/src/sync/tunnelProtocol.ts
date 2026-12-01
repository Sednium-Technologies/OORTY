import { createHash, randomUUID } from "node:crypto";

export const OORTY_TUNNEL_FRAME_PROTOCOL = "oorty.tunnel-frame" as const;
export const OORTY_TUNNEL_FRAME_VERSION = 1 as const;
export const MAX_TUNNEL_CHUNK_BYTES = 256 * 1024;
export const DEFAULT_WINDOW_FRAMES = 32;
export const DEFAULT_WINDOW_BYTES = 384 * 1024;

const SHA256_HEX = /^[0-9a-f]{64}$/u;

export type TunnelFrameKind =
  | "raw"
  | "http-request"
  | "http-response"
  | "ws-open"
  | "ws-frame"
  | "ws-close";

const TUNNEL_FRAME_KINDS = new Set<string>([
  "raw",
  "http-request",
  "http-response",
  "ws-open",
  "ws-frame",
  "ws-close",
]);

export interface TunnelChunkFrame {
  protocol: typeof OORTY_TUNNEL_FRAME_PROTOCOL;
  version: typeof OORTY_TUNNEL_FRAME_VERSION;
  type: "tunnel-chunk";
  streamId: string;
  kind?: TunnelFrameKind;
  chunkIndex: number;
  chunkCount: number;
  totalBytes: number;
  byteLength: number;
  sha256: string;
  encoding: "base64url";
  payload: string;
  meta?: Record<string, unknown>;
}

export interface TunnelAckFrame {
  protocol: typeof OORTY_TUNNEL_FRAME_PROTOCOL;
  version: typeof OORTY_TUNNEL_FRAME_VERSION;
  type: "tunnel-ack";
  streamId: string;
  ackedIndex: number;
  ackedBytes: number;
  windowFrames: number;
  windowBytes: number;
}

export type TunnelFrame = TunnelChunkFrame | TunnelAckFrame;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isTunnelFrame(value: unknown): value is TunnelFrame {
  if (!isRecord(value)) return false;
  if (value.protocol !== OORTY_TUNNEL_FRAME_PROTOCOL || value.version !== OORTY_TUNNEL_FRAME_VERSION) {
    return false;
  }
  if (typeof value.streamId !== "string" || value.streamId.length === 0) return false;
  if (value.type === "tunnel-chunk") {
    if (value.kind !== undefined && (typeof value.kind !== "string" || !TUNNEL_FRAME_KINDS.has(value.kind))) return false;
    if (value.meta !== undefined && !isRecord(value.meta)) return false;
    return (
      Number.isInteger(value.chunkIndex) &&
      Number.isInteger(value.chunkCount) &&
      Number.isInteger(value.totalBytes) &&
      Number.isInteger(value.byteLength) &&
      typeof value.sha256 === "string" &&
      value.encoding === "base64url" &&
      typeof value.payload === "string"
    );
  }
  if (value.type === "tunnel-ack") {
    return (
      Number.isInteger(value.ackedIndex) &&
      Number.isInteger(value.ackedBytes) &&
      Number.isInteger(value.windowFrames) &&
      Number.isInteger(value.windowBytes)
    );
  }
  return false;
}

export function serializeTunnelFrame(frame: TunnelFrame): string {
  return JSON.stringify(frame);
}

export function estimateTunnelFrameWireBytes(frame: TunnelFrame): number {
  return Buffer.byteLength(serializeTunnelFrame(frame), "utf8");
}

export function parseTunnelFrame(raw: string | Buffer | Uint8Array): TunnelFrame {
  const text = typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8");
  const parsed: unknown = JSON.parse(text);
  if (!isTunnelFrame(parsed)) {
    throw new Error("invalid tunnel frame");
  }
  return parsed;
}

export function chunkTunnelPayload(
  payload: Uint8Array,
  options: { streamId?: string; chunkBytes?: number; kind?: TunnelFrameKind; meta?: Record<string, unknown> } = {},
): TunnelChunkFrame[] {
  const chunkBytes = options.chunkBytes ?? MAX_TUNNEL_CHUNK_BYTES;
  if (!Number.isInteger(chunkBytes) || chunkBytes <= 0 || chunkBytes > MAX_TUNNEL_CHUNK_BYTES) {
    throw new Error(`chunkBytes must be between 1 and ${MAX_TUNNEL_CHUNK_BYTES}`);
  }
  const buffer = Buffer.from(payload);
  const streamId = options.streamId?.trim() || randomUUID();
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const totalBytes = buffer.byteLength;
  const chunkCount = Math.max(1, Math.ceil(totalBytes / chunkBytes));
  const frames: TunnelChunkFrame[] = [];
  for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex += 1) {
    const start = chunkIndex * chunkBytes;
    const end = Math.min(start + chunkBytes, totalBytes);
    const slice = buffer.subarray(start, end);
    frames.push({
      protocol: OORTY_TUNNEL_FRAME_PROTOCOL,
      version: OORTY_TUNNEL_FRAME_VERSION,
      type: "tunnel-chunk",
      streamId,
      ...(options.kind ? { kind: options.kind } : {}),
      chunkIndex,
      chunkCount,
      totalBytes,
      byteLength: slice.byteLength,
      sha256,
      encoding: "base64url",
      payload: slice.toString("base64url"),
      ...(chunkIndex === 0 && options.meta ? { meta: options.meta } : {}),
    });
  }
  return frames;
}

interface PendingTunnelStream {
  streamId: string;
  kind?: TunnelFrameKind;
  meta?: Record<string, unknown>;
  chunkCount: number;
  totalBytes: number;
  sha256: string;
  receivedBytes: number;
  chunks: Map<number, Buffer>;
}

export type TunnelReassemblyStep =
  | { complete: false; ack: TunnelAckFrame }
  | { complete: true; streamId: string; kind?: TunnelFrameKind; meta?: Record<string, unknown>; payload: Buffer; sha256: string; ack: TunnelAckFrame };

export class TunnelFrameReassembler {
  private readonly streams = new Map<string, PendingTunnelStream>();
  private readonly maxStreams: number;
  private readonly maxTotalBytes: number;
  private readonly windowFrames: number;
  private readonly windowBytes: number;

  constructor(
    options: {
      maxStreams?: number;
      maxTotalBytes?: number;
      windowFrames?: number;
      windowBytes?: number;
    } = {},
  ) {
    this.maxStreams = options.maxStreams ?? 64;
    this.maxTotalBytes = options.maxTotalBytes ?? 64 * 1024 * 1024;
    this.windowFrames = options.windowFrames ?? DEFAULT_WINDOW_FRAMES;
    this.windowBytes = options.windowBytes ?? DEFAULT_WINDOW_BYTES;
  }

  get activeStreamCount(): number {
    return this.streams.size;
  }

  hasStream(streamId: string): boolean {
    return this.streams.has(streamId);
  }

  abortStream(streamId: string): boolean {
    return this.streams.delete(streamId);
  }

  push(frame: TunnelChunkFrame): TunnelReassemblyStep {
    if (
      frame.protocol !== OORTY_TUNNEL_FRAME_PROTOCOL ||
      frame.version !== OORTY_TUNNEL_FRAME_VERSION ||
      frame.type !== "tunnel-chunk"
    ) {
      throw new Error("unexpected tunnel frame type");
    }
    if (!Number.isInteger(frame.chunkIndex) || frame.chunkIndex < 0) {
      throw new Error("tunnel chunkIndex must be non-negative");
    }
    if (
      !Number.isInteger(frame.chunkCount) ||
      frame.chunkCount <= 0 ||
      frame.chunkIndex >= frame.chunkCount
    ) {
      throw new Error("tunnel chunk ordering is invalid");
    }
    if (
      !Number.isInteger(frame.byteLength) ||
      frame.byteLength < 0 ||
      frame.byteLength > MAX_TUNNEL_CHUNK_BYTES
    ) {
      throw new Error("tunnel chunk byteLength exceeds limit");
    }
    if (!Number.isInteger(frame.totalBytes) || frame.totalBytes < 0 || frame.totalBytes > this.maxTotalBytes) {
      throw new Error("tunnel stream totalBytes exceeds limit");
    }
    if (!SHA256_HEX.test(frame.sha256)) {
      throw new Error("tunnel stream sha256 must be lowercase hex");
    }

    const decoded = Buffer.from(frame.payload, "base64url");
    if (decoded.byteLength !== frame.byteLength) {
      throw new Error("tunnel chunk payload length mismatch");
    }

    let stream = this.streams.get(frame.streamId);
    if (!stream) {
      if (this.streams.size >= this.maxStreams) {
        throw new Error("too many concurrent tunnel streams");
      }
      stream = {
        streamId: frame.streamId,
        kind: frame.kind,
        meta: frame.meta,
        chunkCount: frame.chunkCount,
        totalBytes: frame.totalBytes,
        sha256: frame.sha256,
        receivedBytes: 0,
        chunks: new Map<number, Buffer>(),
      };
      this.streams.set(frame.streamId, stream);
    } else if (
      stream.chunkCount !== frame.chunkCount ||
      stream.totalBytes !== frame.totalBytes ||
      stream.sha256 !== frame.sha256
    ) {
      this.streams.delete(frame.streamId);
      throw new Error("tunnel stream metadata changed mid-transfer");
    } else {
      if (!stream.kind && frame.kind) stream.kind = frame.kind;
      if (!stream.meta && frame.meta) stream.meta = frame.meta;
    }

    if (!stream.chunks.has(frame.chunkIndex)) {
      if (stream.receivedBytes + decoded.byteLength > stream.totalBytes) {
        this.streams.delete(frame.streamId);
        throw new Error("tunnel stream received bytes exceeded declared totalBytes");
      }
      stream.chunks.set(frame.chunkIndex, decoded);
      stream.receivedBytes += decoded.byteLength;
    }

    const ack: TunnelAckFrame = {
      protocol: OORTY_TUNNEL_FRAME_PROTOCOL,
      version: OORTY_TUNNEL_FRAME_VERSION,
      type: "tunnel-ack",
      streamId: frame.streamId,
      ackedIndex: frame.chunkIndex,
      ackedBytes: decoded.byteLength,
      windowFrames: this.windowFrames,
      windowBytes: this.windowBytes,
    };

    if (stream.chunks.size < stream.chunkCount) {
      return { complete: false, ack };
    }

    const ordered: Buffer[] = [];
    for (let i = 0; i < stream.chunkCount; i += 1) {
      const part = stream.chunks.get(i);
      if (!part) {
        this.streams.delete(frame.streamId);
        throw new Error(`missing tunnel chunk ${i}`);
      }
      ordered.push(part);
    }
    this.streams.delete(frame.streamId);

    const assembled = Buffer.concat(ordered);
    if (assembled.byteLength !== stream.totalBytes) {
      throw new Error("reassembled tunnel payload length mismatch");
    }
    const actualSha256 = createHash("sha256").update(assembled).digest("hex");
    if (actualSha256 !== stream.sha256) {
      throw new Error("reassembled tunnel payload sha256 mismatch");
    }

    return {
      complete: true,
      streamId: frame.streamId,
      ...(stream.kind ? { kind: stream.kind } : {}),
      ...(stream.meta ? { meta: stream.meta } : {}),
      payload: assembled,
      sha256: actualSha256,
      ack,
    };
  }
}

export class TunnelFlowControlTracker {
  private readonly maxWindowFrames: number;
  private readonly maxWindowBytes: number;
  private readonly inFlight = new Map<string, number>();
  private inFlightBytes = 0;
  private waiters: Array<() => void> = [];

  constructor(
    options: {
      maxWindowFrames?: number;
      maxWindowBytes?: number;
    } = {},
  ) {
    this.maxWindowFrames = options.maxWindowFrames ?? DEFAULT_WINDOW_FRAMES;
    this.maxWindowBytes = options.maxWindowBytes ?? DEFAULT_WINDOW_BYTES;
  }

  private static key(streamId: string, chunkIndex: number): string {
    return `${streamId}:${chunkIndex}`;
  }

  getStats(): {
    inFlightFrames: number;
    inFlightBytes: number;
    maxWindowFrames: number;
    maxWindowBytes: number;
  } {
    return {
      inFlightFrames: this.inFlight.size,
      inFlightBytes: this.inFlightBytes,
      maxWindowFrames: this.maxWindowFrames,
      maxWindowBytes: this.maxWindowBytes,
    };
  }

  canSend(frameBytes: number): boolean {
    if (frameBytes < 0) return false;
    if (this.inFlight.size >= this.maxWindowFrames) return false;
    if (frameBytes > this.maxWindowBytes) {
      return this.inFlight.size === 0;
    }
    return this.inFlightBytes + frameBytes <= this.maxWindowBytes;
  }

  recordSent(streamId: string, chunkIndex: number, frameBytes: number): void {
    const key = TunnelFlowControlTracker.key(streamId, chunkIndex);
    if (this.inFlight.has(key)) return;
    this.inFlight.set(key, frameBytes);
    this.inFlightBytes += frameBytes;
  }

  recordAck(ack: TunnelAckFrame): void {
    const key = TunnelFlowControlTracker.key(ack.streamId, ack.ackedIndex);
    const trackedBytes = this.inFlight.get(key);
    if (trackedBytes !== undefined) {
      this.inFlight.delete(key);
      this.inFlightBytes = Math.max(0, this.inFlightBytes - trackedBytes);
    }
    const pending = this.waiters;
    this.waiters = [];
    for (const resolve of pending) {
      resolve();
    }
  }

  async waitForWindow(frameBytes: number, signal?: AbortSignal): Promise<void> {
    while (!this.canSend(frameBytes)) {
      if (signal?.aborted) {
        throw new Error("tunnel send aborted while waiting for ACK window");
      }
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          signal?.removeEventListener("abort", onAbort);
          reject(new Error("tunnel send aborted while waiting for ACK window"));
        };
        if (signal) {
          signal.addEventListener("abort", onAbort, { once: true });
        }
        this.waiters.push(() => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        });
      });
    }
  }
}

export async function sendTunnelPayloadWithFlowControl(options: {
  payload: Uint8Array;
  sendFrame: (frame: TunnelChunkFrame, serialized: string) => void | Promise<void>;
  tracker: TunnelFlowControlTracker;
  streamId?: string;
  chunkBytes?: number;
  signal?: AbortSignal;
}): Promise<{ streamId: string; chunkCount: number; totalBytes: number }> {
  const frames = chunkTunnelPayload(options.payload, {
    streamId: options.streamId,
    chunkBytes: options.chunkBytes,
  });
  const streamId = frames[0]?.streamId ?? options.streamId ?? randomUUID();

  for (const frame of frames) {
    const serialized = serializeTunnelFrame(frame);
    const wireBytes = Buffer.byteLength(serialized, "utf8");
    await options.tracker.waitForWindow(wireBytes, options.signal);
    options.tracker.recordSent(frame.streamId, frame.chunkIndex, wireBytes);
    await options.sendFrame(frame, serialized);
  }

  return {
    streamId,
    chunkCount: frames.length,
    totalBytes: options.payload.byteLength,
  };
}
