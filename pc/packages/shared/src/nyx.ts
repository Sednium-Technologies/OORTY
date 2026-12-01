export type NyxModelVariant = "nyx-image-23m" | "nyx-image-26m" | "nyx-image-36m";

export interface NyxGenerateRequest {
  prompt: string;
  negativePrompt?: string;
  variant?: NyxModelVariant;
  width?: number;
  height?: number;
  steps?: number;
  guidanceScale?: number;
  seed?: number;
  modelPath?: string;
  textEncoderPath?: string;
}

export interface NyxDiffusionFrame {
  step: number;
  totalSteps: number;
  width: number;
  height: number;
  pixelsBase64?: string;
  pixels?: Uint8Array;
  maskedRatio?: number;
  isFinal: boolean;
}
