import {
  classifyNormalizedVectorLocally,
  DEMO_SEQUENCE_LETTERS,
  generateSyntheticGlove,
  generateSyntheticHandLandmarks,
  getDemoPose,
  type SignPredictionCandidate,
} from "./demoSigns";
import {
  type GloveTelemetry,
  type LandmarkPoint,
  normalizeHandsFrame,
  type NormalizedFramePayload,
} from "./normalizeLandmarks";

export type ConnectionMode = "live" | "demo";
export type TransportStatus = "connected" | "connecting" | "demo" | "disconnected";

export interface InferencePacket {
  mode: ConnectionMode;
  status: TransportStatus;
  top3: SignPredictionCandidate[];
  detectedLetter: string;
  confidence: number;
  stabilityFrames: number;
  stabilityTarget: number;
  committedLetter: string | null;
  latencyMs: number;
  glove: GloveTelemetry;
  hands: LandmarkPoint[][];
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
      label !== this.lastCommitted
    ) {
      this.lastCommitted = label;
      this.cooldownFrames = 14;
      return { streak: this.streak, committed: label };
    }

    return { streak: this.streak, committed: null };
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

  /**
   * Processes either real MediaPipe hand landmarks or generates realistic
   * simulated landmarks + BLE glove packets when in Demo mode or without hands.
   */
  public processFrame(
    handsInput: LandmarkPoint[][],
    options: {
      gloveOverride?: GloveTelemetry;
      useSimulationIfEmpty?: boolean;
      forcedDemoLetter?: string;
      timeSec?: number;
    } = {}
  ): InferencePacket {
    const timeSec = options.timeSec ?? performance.now() / 1000;
    const isSimulated =
      this.mode === "demo" || (Boolean(options.useSimulationIfEmpty) && handsInput.length === 0);

    let hands = handsInput;
    let glove = options.gloveOverride;
    let top3: SignPredictionCandidate[];

    if (isSimulated) {
      if (!options.forcedDemoLetter) {
        this.demoHoldTicks += 1;
        if (this.demoHoldTicks >= 24) {
          this.demoHoldTicks = 0;
          this.demoIndex = (this.demoIndex + 1) % DEMO_SEQUENCE_LETTERS.length;
        }
      }
      const activeLetter = options.forcedDemoLetter ?? DEMO_SEQUENCE_LETTERS[this.demoIndex];
      const pose = getDemoPose(activeLetter);
      hands = [generateSyntheticHandLandmarks(activeLetter, timeSec)];
      glove = glove ?? generateSyntheticGlove(activeLetter, timeSec);

      const secondLetter = DEMO_SEQUENCE_LETTERS[(this.demoIndex + 2) % DEMO_SEQUENCE_LETTERS.length];
      const thirdLetter = pose.letter === "H" ? "U" : "B";
      const jitter = Math.sin(timeSec * 3.7) * 0.025;
      top3 = [
        { label: activeLetter, confidence: Number((0.92 + jitter).toFixed(3)) },
        { label: secondLetter === activeLetter ? "V" : secondLetter, confidence: 0.05 },
        { label: thirdLetter === activeLetter ? "S" : thirdLetter, confidence: 0.03 },
      ];
    } else {
      const normalizedTemp = normalizeHandsFrame(hands, glove);
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            type: "landmarks",
            vector138: normalizedTemp.vector138,
            handCount: normalizedTemp.handCount,
            timestampMs: normalizedTemp.timestampMs,
          })
        );
      }

      if (this.status === "connected" && this.latestRemoteTop3?.length) {
        top3 = this.latestRemoteTop3;
      } else if (hands.length > 0) {
        top3 = classifyNormalizedVectorLocally(normalizedTemp.primary63);
        if (!glove) {
          glove = generateSyntheticGlove(top3[0]?.label ?? "B", timeSec);
        }
      } else {
        top3 = [];
      }
    }

    const normalized = normalizeHandsFrame(hands, glove);
    const topCandidate = top3[0];
    const detectedLetter = topCandidate?.label ?? "—";
    const confidence = topCandidate?.confidence ?? 0;

    const gateResult = this.gate.update(
      topCandidate ? topCandidate.label : "",
      confidence
    );

    const packet: InferencePacket = {
      mode: this.mode,
      status: this.status,
      top3,
      detectedLetter,
      confidence,
      stabilityFrames: gateResult.streak,
      stabilityTarget: this.gate.targetFrames,
      committedLetter: gateResult.committed,
      latencyMs: this.status === "connected" ? this.latestRemoteLatency : Math.round(18 + (Math.sin(timeSec * 2) + 1) * 6),
      glove: glove ?? generateSyntheticGlove(detectedLetter === "—" ? "B" : detectedLetter, timeSec),
      hands,
      normalized,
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
