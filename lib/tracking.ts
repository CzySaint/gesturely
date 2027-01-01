import type { FrameSource, NormalizedFrame, TrackedFrame } from "./normalizeLandmarks";
import type { FrameScheduler } from "./videoFrames";

/** letters: one hand, A-Z (Stage A). words: hands, pose and face over time (Stage B). */
export type StageName = "letters" | "words";
export type Delegate = "GPU" | "CPU";

/** Messages to workers/landmarker.worker.ts */
export type WorkerRequest =
  | { type: "init"; stage: StageName; delegate: Delegate; modelUrls: string[]; wasmBase: string }
  | { type: "frame"; bitmap: ImageBitmap; timestampMs: number };

/** Messages from workers/landmarker.worker.ts */
export type WorkerResponse =
  | { type: "progress"; loadedBytes: number; totalBytes: number }
  /** Everything is downloaded; a failure from here on is the GPU's or CPU's, not the network's */
  | { type: "starting" }
  | { type: "ready" }
  | { type: "result"; frame: TrackedFrame; detectMs: number }
  | { type: "error"; phase: "init" | "detect"; message: string };

/** One frame handed to the UI and recognizers. */
export interface TrackerPacket {
  source: FrameSource;
  frame: TrackedFrame;
  normalized: NormalizedFrame;
  /** The scripted letter in demo mode, else null */
  demoLetter: string | null;
}

/** Everything here is measured. null means "not measured yet", never a guess. */
export interface TrackerTelemetry {
  /** Picture size the camera itself reports */
  camera: { width: number; height: number } | null;
  /** How new camera frames are noticed in this browser */
  scheduler: FrameScheduler | null;
  /** Screen refreshes skipped because the picture had not changed. Always 0 with requestVideoFrameCallback. */
  repeatedFrames: number;
  delegate: Delegate | null;
  /** Frames fully processed per second */
  fps: number | null;
  /** Frames the camera delivered per second */
  cameraFps: number | null;
  /** Size of the last picture given to the tracker, such as "640x480" */
  inputSize: string | null;
  /** Time inside MediaPipe for the last frame */
  detectMs: number | null;
  /** Camera frames skipped because the tracker was still busy */
  droppedFrames: number;
  processedFrames: number;
  /** Worker restarts, each of which frees all MediaPipe memory */
  restarts: number;
  lastRestartReason: string | null;
  loadedBytes: number;
  totalBytes: number;
}

export const EMPTY_TELEMETRY: TrackerTelemetry = {
  camera: null,
  scheduler: null,
  repeatedFrames: 0,
  delegate: null,
  fps: null,
  cameraFps: null,
  inputSize: null,
  detectMs: null,
  droppedFrames: 0,
  processedFrames: 0,
  restarts: 0,
  lastRestartReason: null,
  loadedBytes: 0,
  totalBytes: 0,
};
