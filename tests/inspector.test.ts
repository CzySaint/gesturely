import { beforeEach, describe, expect, it } from "vitest";
import { cameraProblem, fromCameraError } from "@/lib/cameraProblem";
import { DEFAULT_COMMIT_TIMING } from "@/lib/commitStateMachine";
import { filterEvents, type LogEvent } from "@/lib/eventLog";
import { GEOMETRIC_DESCRIPTOR } from "@/lib/fewShot";
import { aspectLabel, formatBytes, formatFps, formatMs, NONE } from "@/lib/format";
import { commitPhase, filledPoints, handsSeen, landmarkSample, outboundPreview, takeSnapshot, type InspectorSource } from "@/lib/inspector";
import { blockOutbound, readOutbound, startOutbound } from "@/lib/outbound";
import { UNAVAILABLE } from "@/lib/predictor";
import { countSigns, countTakes, readyOffline } from "@/lib/storageReport";
import { EMPTY_TELEMETRY } from "@/lib/tracking";
import config from "@/config/landmark-config.json";
import { hand, packet } from "./helpers";

const source = (change: Partial<InspectorSource["tracker"]> = {}): InspectorSource => ({
  tracker: { phase: "off", stage: "letters", packet: null, telemetry: EMPTY_TELEMETRY, mode: "live", ...change },
  recognizer: {
    vote: null,
    model: { status: "missing" },
    result: UNAVAILABLE,
    commit: { state: "idle", committed: null, progress: 0 },
    segment: { recording: false, frames: 0 },
  },
  motion: { wrist: 1.5, energy: 2.5 },
  words: [],
  language: "asl",
});

describe("formatting", () => {
  it("shows a dash, never a number, when nothing was measured", () => {
    for (const value of [null, NaN, Infinity]) {
      expect(formatFps(value)).toBe(NONE);
      expect(formatMs(value)).toBe(NONE);
    }
    expect(formatMs(0)).toBe("0.0 ms");
    expect(formatMs(12.34)).toBe("12.3 ms");
    expect(formatMs(140.6)).toBe("141 ms");
  });

  it("names picture shapes and sizes", () => {
    expect([aspectLabel(1280, 720), aspectLabel(640, 480), aspectLabel(720, 1280)]).toEqual(["16:9", "4:3", "9:16"]);
    expect(aspectLabel(1366, 768)).toBe("1.78:1");
    expect(aspectLabel(0, 0)).toBe(NONE);
    expect([formatBytes(900), formatBytes(4500), formatBytes(7_819_105)]).toEqual(["900 bytes", "5 kB", "7.8 MB"]);
  });
});

describe("inspector snapshot", () => {
  it("has no readings before the camera starts", () => {
    const empty = takeSnapshot(source());
    expect(empty).toMatchObject({
      source: "none", aspect: null, hands: "None", handPoints: [], body: null, candidates: [],
      inferenceMs: null, embedding: null, threshold: null, commit: null, segment: null,
      signals: { wristHeight: null, palm: null, motion: null },
    });
    expect(empty.model).toEqual({ kind: "none", label: "No ONNX model loaded" });
  });

  it("reads a real frame", () => {
    const live = takeSnapshot(source({
      phase: "ready",
      packet: packet([hand("Right", { y: 0.7 })], 0),
      telemetry: { ...EMPTY_TELEMETRY, camera: { width: 1280, height: 720 } },
    }));
    expect(live).toMatchObject({ source: "camera", aspect: "16:9", hands: "Right", handPoints: [{ hand: "Right", found: 21, of: 21 }] });
    expect(live.signals.wristHeight).toBeCloseTo(0.3);
    expect(live.signals.palm).toBeGreaterThan(0);
    expect(live.signals.motion).toBe(1.5);
    expect(live.motionLimit.value).toBe(DEFAULT_COMMIT_TIMING.moveSpeed);
    // Without a trained model there is no letter state to show.
    expect(live.commit).toBeNull();
  });

  it("marks scripted frames and takes no signal from them", () => {
    const scripted = { ...packet([hand("Right")], 0), source: "demo-simulated" as const };
    const demo = takeSnapshot(source({ phase: "demo", packet: scripted as never }));
    expect(demo.source).toBe("simulated");
    expect(demo.signals).toEqual({ wristHeight: null, palm: null, motion: null });
  });

  it("says when a page does not recognize anything", () => {
    expect(takeSnapshot({ ...source(), recognizer: null }).model.kind).toBe("unused");
  });

  it("names hands and letter states", () => {
    expect([[true, true], [true, false], [false, true], [false, false]].map((slotPresent) => handsSeen({ slotPresent: slotPresent as [boolean, boolean] })))
      .toEqual(["Both", "Left", "Right", "None"]);
    expect([commitPhase("idle", false), commitPhase("idle", true), commitPhase("candidate", true), commitPhase("held", true), commitPhase("rearmed", true)])
      .toEqual(["Idle", "Tracking", "Holding", "Committed", "Re-arming"]);
  });

  it("counts a wrist at zero only for a visible hand", () => {
    const empty = new Array<number>(83 * 3).fill(0);
    expect(filledPoints(empty, [false, false])).toBe(0);
    expect(filledPoints(empty, [true, false])).toBe(1);
  });

  it("gives raw and normalized points of the same hand", () => {
    const sample = landmarkSample(packet([hand("Left")], 5));
    expect(sample.hand?.raw).toHaveLength(21);
    expect(sample.hand?.normalized).toHaveLength(21);
    expect(sample.hand?.normalized[0]).toEqual([0, 0, 0]);
    expect(landmarkSample(packet([], 5)).hand).toBeNull();
  });
});

describe("what leaves the device", () => {
  beforeEach(() => blockOutbound("/api/tts", "reset"));

  it("previews the real request with private words hidden", () => {
    expect(outboundPreview([], "asl")).toBeNull();
    const preview = outboundPreview(
      [
        { text: "ZAWADI", spelled: true, candidates: [] },
        { text: "THANK-YOU", spelled: false, candidates: [{ gloss: "THANK-YOU", confidence: 0.9 }] },
      ],
      "asl"
    )!;
    expect(JSON.stringify(preview.request)).not.toContain("ZAWADI");
    expect(preview.hidden).toBe(1);
  });

  it("records the outcome once it is known", () => {
    const finish = startOutbound("/api/translate", { test: true });
    expect(readOutbound()[0]).toMatchObject({ status: "waiting", latencyMs: null });
    finish("fallback", "Too many requests, wait a minute");
    expect(readOutbound()[0]).toMatchObject({ status: "fallback", note: "Too many requests, wait a minute" });
    expect(readOutbound()[0].latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("keeps ten entries, and a blocked one holds no text", () => {
    for (let i = 0; i < 15; i += 1) blockOutbound("/api/tts", "private");
    expect(readOutbound()).toHaveLength(10);
    expect(readOutbound()[0]).toMatchObject({ status: "blocked", payload: null, latencyMs: null });
  });
});

describe("event filters", () => {
  const event = (area: LogEvent["area"], level: LogEvent["level"]): LogEvent => ({ id: 1, at: "", time: "", area, level, message: "" });
  it("filters by area, and errors across all areas", () => {
    const all = [event("api", "error"), event("api", "info"), event("cache", "error")];
    expect(filterEvents(all, "all")).toHaveLength(3);
    expect(filterEvents(all, "api")).toHaveLength(2);
    expect(filterEvents(all, "error")).toHaveLength(2);
    expect(filterEvents(all, "privacy")).toHaveLength(0);
  });
});

describe("camera problems", () => {
  it("names the cause and says what to do", () => {
    const kind = (name: string) => fromCameraError(Object.assign(new Error(), { name })).kind;
    expect(["NotAllowedError", "NotFoundError", "NotReadableError", "AbortError"].map(kind)).toEqual(["blocked", "missing", "busy", "busy"]);
    for (const problem of ["insecure", "unsupported", "blocked", "missing", "busy", "disconnected", "tracker"] as const) {
      expect(cameraProblem(problem).steps.length).toBeGreaterThan(0);
    }
  });
});

describe("storage counts", () => {
  it("separates current, older and unusable signs", () => {
    const signs = [GEOMETRIC_DESCRIPTOR, "geometric-1/wrist-palm-aspect-v3", "geometric-0/1", "embedding/words-1"].map((descriptor) => ({ descriptor }));
    expect(countSigns(signs)).toEqual({ total: 4, older: 1, unusable: 1 });
  });

  it("marks recordings from another normalizer", () => {
    expect(countTakes([{ normalizerVersion: config.normalizerVersion }, { normalizerVersion: "1" }] as never)).toEqual({ total: 2, older: 1 });
  });

  it("is ready offline only with the worker and the files reading letters needs", () => {
    const offline = ["page", "engine", "hand", "body"].map((name, i) => ({ name, saved: i < 3 }));
    const report = { worker: "active" as const, files: null, offline, signs: null, takes: null };
    expect(readyOffline(report)).toBe(true);
    expect(readyOffline({ ...report, worker: "not installed" })).toBe(false);
    expect(readyOffline({ ...report, offline: offline.map((file) => ({ ...file, saved: false })) })).toBe(false);
  });
});
