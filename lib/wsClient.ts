import {
  DEMO_SEQUENCE_LETTERS,
  generateSyntheticGlove,
  generateSyntheticHandLandmarks,
  getDemoPose,
  type SignPredictionCandidate,
} from "./demoSigns";
import {
  DIALECT,
  type FrameSource,
  type GloveTelemetry,
  type HandObservation,
  LANGUAGE,
  type LandmarkPoint,
  normalizeHandsFrame,
  type NormalizedFramePayload,
  PACK_ID,
} from "./normalizeLandmarks";
import { HeuristicPredictor, type PredictionResult } from "./predictor";

export type ConnectionMode = "live" | "demo";
export type TransportStatus = "connected" | "connecting" | "demo" | "disconnected";

export interface InferencePacket {
  mode: ConnectionMode;
  status: TransportStatus;
  /** null when nothing is being tracked (camera off, model loading or failed) */
  source: FrameSource | null;
  top3: SignPredictionCandidate[];
  /** Predictor output for real frames; null for scripted demo frames */
  prediction: PredictionResult | null;
  detectedLetter: string;
  confidence: number;
  stabilityFrames: number;
  stabilityTarget: number;
  committedLetter: string | null;
  latencyMs: number;
  /** Real glove data, synthetic glove data in demo frames, or null when there is no glove */
  glove: GloveTelemetry | null;
  hands: LandmarkPoint[][];
  detections: HandObservation[];
  normalized: NormalizedFramePayload;
}

export const STABILITY_GATE_FRAMES = 10;

/**
 * 10-frame temporal stability gate: suppresses transient transition frames
 * until the same high-confidence sign holds steady across 10 consecutive frames.
 */
export class StabilityGate {
  private candidate = "";
  private streak = 0;
  private lastCommitted = "";
  private cooldownFrames = 0;
  public readonly targetFrames: number;
  private readonly minConfidence: number;

  constructor(targetFrames = STABILITY_GATE_FRAMES, minConfidence = 0.62) {
    this.targetFrames = targetFrames;
    this.minConfidence = minConfidence;
  }

  public reset(): void {
    this.candidate = "";
    this.streak = 0;
    this.lastCommitted = "";
    this.cooldownFrames = 0;
  }

  public update(label: string, confidence: number): {
    streak: number;
    committed: string | null;
  } {
    if (this.cooldownFrames > 0) {
      this.cooldownFrames -= 1;
    }

    if (!label || confidence < this.minConfidence) {
      this.streak = Math.max(0, this.streak - 1);
      return { streak: this.streak, committed: null };
    }

    if (label === this.candidate) {
      this.streak = Math.min(this.targetFrames, this.streak + 1);
    } else {
      this.candidate = label;
      this.streak = 1;
      this.lastCommitted = "";
    }

    if (
      this.streak >= this.targetFrames &&
      this.cooldownFrames === 0 &&
      !this.isSuppressedRepeat(label)
    ) {
      this.lastCommitted = label;
      this.cooldownFrames = 14;
      return { streak: this.streak, committed: label };
    }

    return { streak: this.streak, committed: null };
  }

  /**
   * Repeat policy, kept in one place so it can be replaced on its own.
   * Known limit: a held sign commits once, so double letters are lost ("HELLO"
   * becomes "HELO") until a different sign appears in between. Replace this with
   * release/cooldown-based repeats when the trained model is wired in.
   */
  private isSuppressedRepeat(label: string): boolean {
    return label === this.lastCommitted;
  }
}

export interface GesturelyClientOptions {
  initialMode?: ConnectionMode;
  wsUrl?: string;
  onStatusChange?: (status: TransportStatus, mode: ConnectionMode) => void;
  onInference?: (packet: InferencePacket) => void;
}

/**
 * WebSocket inference client reading NEXT_PUBLIC_WS_URL with seamless
 * fallback to deterministic local Demo/Simulation mode when no backend is available.
 */
export class GesturelyWsClient {
  private ws: WebSocket | null = null;
  private mode: ConnectionMode;
  private status: TransportStatus = "demo";
  private wsUrl: string;
  private gate = new StabilityGate();
  private predictor = new HeuristicPredictor();
  private onStatusChange?: (status: TransportStatus, mode: ConnectionMode) => void;
  private onInference?: (packet: InferencePacket) => void;
  private latestRemoteTop3: SignPredictionCandidate[] | null = null;
  private latestRemoteLatency = 22;
  private demoIndex = 0;
  private demoHoldTicks = 0;

  constructor(options: GesturelyClientOptions = {}) {
    this.wsUrl = options.wsUrl ?? process.env.NEXT_PUBLIC_WS_URL ?? "";
    this.mode = options.initialMode ?? (this.wsUrl ? "live" : "demo");
    this.onStatusChange = options.onStatusChange;
    this.onInference = options.onInference;
    this.setStatus(this.mode === "demo" || !this.wsUrl ? "demo" : "disconnected");
  }

  public getMode(): ConnectionMode {
    return this.mode;
  }

  public getStatus(): TransportStatus {
    return this.status;
  }

  public hasBackendUrl(): boolean {
    return Boolean(this.wsUrl && this.wsUrl.trim().length > 0);
  }

  public setMode(nextMode: ConnectionMode): void {
    this.mode = nextMode;
    this.gate.reset();
    if (nextMode === "demo") {
      this.disconnect();
      this.setStatus("demo");
    } else if (this.hasBackendUrl()) {
      this.connect();
    } else {
      // Live camera mode without remote WS uses local on-device fallback inference
      this.setStatus("demo");
    }
  }

  public connect(): void {
    if (typeof window === "undefined") return;
    if (!this.hasBackendUrl() || this.mode === "demo") {
      this.setStatus("demo");
      return;
    }

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      this.setStatus("connecting");
      const socket = new WebSocket(this.wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        this.setStatus("connected");
      };

      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data));
          if (Array.isArray(data?.top3)) {
            this.latestRemoteTop3 = data.top3;
          } else if (typeof data?.letter === "string") {
            this.latestRemoteTop3 = [
              { label: data.letter, confidence: Number(data.confidence ?? 0.9) },
            ];
          }
          if (typeof data?.latencyMs === "number") {
            this.latestRemoteLatency = data.latencyMs;
          }
        } catch {
          // Ignore malformed server packets
        }
      };

      socket.onerror = () => {
        this.setStatus("demo");
      };

      socket.onclose = () => {
        this.ws = null;
        this.setStatus(this.mode === "live" && this.hasBackendUrl() ? "demo" : "demo");
      };
    } catch {
      this.setStatus("demo");
    }
  }

  public disconnect(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
  }

  public resetGate(): void {
    this.gate.reset();
  }

  /** Scripted demo frame. Everything in it is synthetic and tagged source: "demo-synthetic". */
  public processDemoFrame(
    options: { forcedDemoLetter?: string; timeSec?: number } = {}
  ): InferencePacket {
    const timeSec = options.timeSec ?? performance.now() / 1000;
    if (!options.forcedDemoLetter) {
      this.demoHoldTicks += 1;
      if (this.demoHoldTicks >= 24) {
        this.demoHoldTicks = 0;
        this.demoIndex = (this.demoIndex + 1) % DEMO_SEQUENCE_LETTERS.length;
      }
    }
    const activeLetter = options.forcedDemoLetter ?? DEMO_SEQUENCE_LETTERS[this.demoIndex];
    const pose = getDemoPose(activeLetter);
    const secondLetter = DEMO_SEQUENCE_LETTERS[(this.demoIndex + 2) % DEMO_SEQUENCE_LETTERS.length];
    const thirdLetter = pose.letter === "H" ? "U" : "B";
    const jitter = Math.sin(timeSec * 3.7) * 0.025;

    return this.buildPacket({
      source: "demo-synthetic",
      detections: [
        {
          landmarks: generateSyntheticHandLandmarks(activeLetter, timeSec),
          handedness: "Right",
          score: 1,
        },
      ],
      frame: { width: 640, height: 480 },
      top3: [
        { label: activeLetter, confidence: Number((0.92 + jitter).toFixed(3)) },
        { label: secondLetter === activeLetter ? "V" : secondLetter, confidence: 0.05 },
        { label: thirdLetter === activeLetter ? "S" : thirdLetter, confidence: 0.03 },
      ],
      prediction: null,
      // Shown on screen only: never reaches normalized.glove12.
      displayGlove: generateSyntheticGlove(activeLetter, timeSec),
      latencyMs: Math.round(18 + (Math.sin(timeSec * 2) + 1) * 6),
    });
  }

  /** One real tracked camera frame. Never simulates, even when no hand is visible. */
  public processTrackedFrame(
    detections: HandObservation[],
    frame: { width: number; height: number; timestampMs?: number },
    options: { glove?: GloveTelemetry | null; detectMs?: number } = {}
  ): InferencePacket {
    const normalized = normalizeHandsFrame(detections, frame, { glove: options.glove });

    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: "landmarks",
          language: LANGUAGE,
          dialect: DIALECT,
          packId: PACK_ID,
          vector126: normalized.vector126,
          glove12: normalized.glove12,
          hasGlove: normalized.hasGlove,
          slotPresent: normalized.slotPresent,
          slotHandedness: normalized.slotHandedness,
          handCount: normalized.handCount,
          timestampMs: normalized.timestampMs,
        })
      );
    }

    const remote = this.status === "connected" ? this.latestRemoteTop3 : null;
    const prediction: PredictionResult =
      remote?.length && normalized.handCount > 0
        ? {
            candidates: remote.map(({ label, confidence }) => ({ gloss: label, confidence })),
            source: "api",
            modelId: "remote-ws",
            language: LANGUAGE,
            dialect: DIALECT,
            packId: PACK_ID,
          }
        : this.predictor.predictSync([normalized]);

    return this.buildPacket({
      source: "mediapipe-live",
      detections,
      frame,
      normalized,
      top3: prediction.candidates.map(({ gloss, confidence }) => ({ label: gloss, confidence })),
      prediction,
      displayGlove: options.glove?.connected ? options.glove : null,
      latencyMs:
        this.status === "connected"
          ? this.latestRemoteLatency
          : Math.round(options.detectMs ?? 0),
    });
  }

  /** Empty packet for when nothing is being tracked (camera off, model loading or failed). */
  public createIdlePacket(): InferencePacket {
    this.gate.reset();
    return this.buildPacket({
      source: null,
      detections: [],
      frame: { width: 0, height: 0 },
      top3: [],
      prediction: null,
      displayGlove: null,
      latencyMs: 0,
    });
  }

  private buildPacket(input: {
    source: FrameSource | null;
    detections: HandObservation[];
    frame: { width: number; height: number; timestampMs?: number };
    normalized?: NormalizedFramePayload;
    top3: SignPredictionCandidate[];
    prediction: PredictionResult | null;
    displayGlove: GloveTelemetry | null;
    latencyMs: number;
  }): InferencePacket {
    const top = input.top3[0];
    const gateResult = this.gate.update(top?.label ?? "", top?.confidence ?? 0);
    const packet: InferencePacket = {
      mode: this.mode,
      status: this.status,
      source: input.source,
      top3: input.top3,
      prediction: input.prediction,
      detectedLetter: top?.label ?? "—",
      confidence: top?.confidence ?? 0,
      stabilityFrames: gateResult.streak,
      stabilityTarget: this.gate.targetFrames,
      committedLetter: gateResult.committed,
      latencyMs: input.latencyMs,
      glove: input.displayGlove,
      hands: input.detections.map((hand) => hand.landmarks),
      detections: input.detections,
      normalized: input.normalized ?? normalizeHandsFrame(input.detections, input.frame),
    };
    this.onInference?.(packet);
    return packet;
  }

  private setStatus(next: TransportStatus): void {
    if (this.status !== next) {
      this.status = next;
      this.onStatusChange?.(next, this.mode);
    }
  }
}
