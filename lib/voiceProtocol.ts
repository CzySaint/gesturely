export const KOKORO_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";

export type VoiceRequest = { type: "load" } | { type: "speak"; id: number; text: string };

export type VoiceReply =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready" }
  | { type: "audio"; id: number; audio: Blob }
  /** `id` is null when loading failed */
  | { type: "failed"; id: number | null };
