export type RosetteEndpointFlavor = "vercel-gateway" | "rosette-server";

export interface RosetteGatewayConfig {
  flavor: RosetteEndpointFlavor;
  baseUrl: string;
  apiKey?: string;
  bearerToken?: string;
  scopedKey?: string;
  keysHeader?: string;
  waterfall?: boolean;
  opaqueGatewayState?: Record<string, unknown>;
}

export interface RosetteChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
}

export interface RosetteChatRequest {
  model: string;
  messages: RosetteChatMessage[];
  stream?: boolean;
  temperature?: number;
  maxTokens?: number;
  opaqueGatewayState?: Record<string, unknown>;
}

export interface RosetteRunTelemetry {
  provider?: string;
  model?: string;
  latencyMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  breakerState?: string;
  cacheHit?: boolean;
}

export interface RosetteReply {
  id?: string;
  content: string;
  model?: string;
  finishReason?: string;
  opaqueGatewayState?: Record<string, unknown>;
  telemetry?: RosetteRunTelemetry;
}
