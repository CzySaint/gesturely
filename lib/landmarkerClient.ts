import { trackerModelUrls } from "./assets";
import type { TrackedFrame } from "./normalizeLandmarks";
import type { Delegate, StageName, WorkerRequest, WorkerResponse } from "./tracking";

/** Errors in a row before the worker is replaced */
const MAX_DETECT_ERRORS = 3;
/** Restarts allowed, besides the change from GPU to CPU, before giving up */
const MAX_RESTARTS = 2;
/** A frame that takes longer than this means the worker is stuck */
const FRAME_TIMEOUT_MS = 10_000;
/** Downloading and starting may be slow on old phones, but not this long without any progress */
const START_TIMEOUT_MS = 30_000;

export interface LandmarkerCallbacks {
  onReady: (delegate: Delegate) => void;
  onFrame: (frame: TrackedFrame, detectMs: number) => void;
  onProgress: (loadedBytes: number, totalBytes: number) => void;
  /** Every file is here; the tracker is being started */
  onStarting?: () => void;
  /** The worker was replaced; tracking resumes by itself */
  onRestart: (reason: string) => void;
  /** Tracking stopped for good */
  onFailed: (reason: string) => void;
}

/**
 * Owns the MediaPipe worker. Starts on the GPU and falls back to the CPU on any failure, at
 * startup or later, by replacing the whole worker. A failed download only starts again.
 */
export class LandmarkerClient {
  private worker: Worker | null = null;
  private delegate: Delegate = "GPU";
  private ready = false;
  private busy = false;
  private detectErrors = 0;
  private restarts = 0;
  private downloading = true;
  private lastTimestampMs = 0;
  private watchdog: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly stage: StageName,
    private readonly callbacks: LandmarkerCallbacks,
    private readonly createWorker: () => Worker = () =>
      new Worker(new URL("../workers/landmarker.worker.ts", import.meta.url))
  ) {
    this.start();
  }

  /** True when a frame sent now would be processed rather than queued */
  get idle(): boolean {
    return this.ready && !this.busy;
  }

  /** `maxWidth` shrinks large frames first, which costs detail but saves upload time. */
  async send(source: HTMLVideoElement | HTMLCanvasElement, maxWidth?: number): Promise<void> {
    const worker = this.worker;
    if (!worker || !this.idle) return;
    this.busy = true;
    // Also covers copying the picture, which could hang as well.
    this.watchdog = setTimeout(() => this.replace("Tracking stopped responding"), FRAME_TIMEOUT_MS);
    try {
      const width = "videoWidth" in source ? source.videoWidth : source.width;
      const bitmap = await (maxWidth && width > maxWidth
        ? createImageBitmap(source, { resizeWidth: maxWidth, resizeQuality: "low" })
        : createImageBitmap(source));
      if (worker !== this.worker) return bitmap.close();
      // MediaPipe rejects timestamps that do not increase.
      this.lastTimestampMs = Math.max(this.lastTimestampMs + 1, Math.round(performance.now()));
      this.post({ type: "frame", bitmap, timestampMs: this.lastTimestampMs }, [bitmap]);
    } catch {
      // The video had no frame to copy. Try again on the next one.
      if (worker === this.worker) this.finishFrame();
    }
  }

  dispose(): void {
    clearTimeout(this.watchdog);
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
  }

  private start(): void {
    const worker = this.createWorker();
    this.worker = worker;
    this.ready = false;
    this.busy = false;
    this.detectErrors = 0;
    this.downloading = true;
    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (worker === this.worker) this.handle(data);
    };
    worker.onerror = (event) => {
      if (worker === this.worker) this.replace(event.message || "Tracking worker crashed");
    };
    this.expectStart();
    this.post({
      type: "init",
      stage: this.stage,
      delegate: this.delegate,
      modelUrls: trackerModelUrls(this.stage),
      wasmBase: new URL("/vendor/mediapipe", location.origin).href,
    });
  }

  private expectStart(): void {
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.replace("Tracking took too long to start"), START_TIMEOUT_MS);
  }

  private handle(message: WorkerResponse): void {
    if (message.type === "progress") {
      this.expectStart();
      this.callbacks.onProgress(message.loadedBytes, message.totalBytes);
    } else if (message.type === "starting") {
      this.expectStart();
      this.downloading = false;
      this.callbacks.onStarting?.();
    } else if (message.type === "ready") {
      clearTimeout(this.watchdog);
      this.downloading = false;
      this.ready = true;
      this.callbacks.onReady(this.delegate);
    } else if (message.type === "result") {
      this.finishFrame();
      this.detectErrors = 0;
      this.callbacks.onFrame(message.frame, message.detectMs);
    } else if (message.phase === "init") {
      this.replace(message.message);
    } else {
      this.finishFrame();
      this.detectErrors += 1;
      if (this.detectErrors >= MAX_DETECT_ERRORS) this.replace(message.message);
    }
  }

  private finishFrame(): void {
    clearTimeout(this.watchdog);
    this.busy = false;
  }

  private replace(reason: string): void {
    this.dispose();
    if (this.delegate === "GPU" && !this.downloading) {
      this.delegate = "CPU";
    } else {
      this.restarts += 1;
      if (this.restarts > MAX_RESTARTS) return this.callbacks.onFailed(reason);
    }
    this.callbacks.onRestart(reason);
    this.start();
  }

  private post(message: WorkerRequest, transfer: Transferable[] = []): void {
    this.worker?.postMessage(message, transfer);
  }
}
