import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ASSET_CACHE } from "@/lib/assets";
import { CommitStateMachine, DEFAULT_COMMIT_TIMING } from "@/lib/commitStateMachine";
import { deleteSign, listSigns, saveSigns } from "@/lib/db";
import { demoPacket } from "@/lib/demoSigns";
import { logEvent, readEvents } from "@/lib/eventLog";
import { parseExperiments } from "@/lib/experiments";
import { describeGeometry, exportPack, GEOMETRIC_DESCRIPTOR, importPack, matchSign, type TaughtSign } from "@/lib/fewShot";
import { LandmarkerClient } from "@/lib/landmarkerClient";
import { MotionMeter } from "@/lib/motion";
import { normalizeFrame, stageAVector, type LandmarkPoint } from "@/lib/normalizeLandmarks";
import { checkParity } from "@/lib/parityCheck";
import { normalizeFor, wordInput } from "@/lib/recognition";
import { SignSegmenter } from "@/lib/segmenter";
import { buildTake, exportTakes, type SignerMetadata } from "@/lib/take";
import type { WorkerResponse } from "@/lib/tracking";
import { onVideoFrames } from "@/lib/videoFrames";
import { benchmarkSchema, report } from "@/scripts/benchmark_report.mjs";
import { frame, hand, packet } from "./helpers";

afterEach(() => void vi.unstubAllGlobals());

describe("camera frames", () => {
  /** Plays `seconds` of a 60 Hz screen against a camera whose clock advances on every read. */
  function play(seconds: number, frozen = false) {
    let next: FrameRequestCallback | null = null;
    let cancelled = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => ((next = callback), 1));
    vi.stubGlobal("cancelAnimationFrame", () => (cancelled += 1));
    let clock = 0;
    const video = { readyState: 4, get currentTime() { return frozen ? 1 : (clock += 0.001); } };
    let frames = 0;
    const stop = onVideoFrames(video as HTMLVideoElement, () => (frames += 1));
    for (let i = 0; i < seconds * 60; i += 1) next!((i * 1000) / 60);
    stop();
    return { frames, cancelled };
  }

  it("falls back to screen refreshes at camera speed when the browser has no frame callback", () => {
    const { frames, cancelled } = play(2);
    expect(frames).toBeGreaterThan(55);
    expect(frames).toBeLessThanOrEqual(61);
    expect(cancelled).toBe(1);
  });

  it("does not repeat a frozen picture", () => expect(play(1, true).frames).toBe(1));

  it("uses the frame callback when there is one", () => {
    const callbacks: (() => void)[] = [];
    const cancel = vi.fn();
    const video = { requestVideoFrameCallback: (tick: () => void) => callbacks.push(tick), cancelVideoFrameCallback: cancel };
    let frames = 0;
    const stop = onVideoFrames(video as unknown as HTMLVideoElement, () => (frames += 1));
    callbacks[0]();
    callbacks[1]();
    stop();
    expect([frames, cancel.mock.calls]).toEqual([2, [[3]]]);
  });
});

describe("tracker client under load", () => {
  it("handles 500 frames, one at a time, without keeping anything", async () => {
    vi.stubGlobal("location", { origin: "http://localhost" });
    const closed = vi.fn();
    vi.stubGlobal("createImageBitmap", async () => ({ close: closed }));
    const workers: { sent: number; terminated: boolean; onmessage?: (event: { data: WorkerResponse }) => void }[] = [];
    let frames = 0;
    const create = () =>
      new LandmarkerClient(
        "letters",
        { onReady: () => {}, onFrame: () => (frames += 1), onProgress: () => {}, onRestart: () => {}, onFailed: () => {} },
        () => {
          const worker = { sent: 0, terminated: false, postMessage: () => (worker.sent += 1), terminate: () => (worker.terminated = true) };
          workers.push(worker);
          return worker as unknown as Worker;
        }
      );
    const client = create();
    workers[0].onmessage!({ data: { type: "ready" } });
    for (let i = 0; i < 500; i += 1) {
      await client.send({} as HTMLVideoElement);
      workers[0].onmessage!({ data: { type: "result", frame: frame([]), detectMs: 1 } });
    }
    expect([frames, workers.length, workers[0].sent]).toEqual([500, 1, 501]);

    // Fast switching between letters and signs: every old worker is stopped.
    client.dispose();
    for (let i = 0; i < 50; i += 1) create().dispose();
    expect(workers.every((worker) => worker.terminated)).toBe(true);
  });
});

describe("broken landmarks", () => {
  const breakPoint = (change: Partial<LandmarkPoint> | undefined) => {
    const broken = hand("Right");
    broken.landmarks[5] = (change && { ...broken.landmarks[5], ...change }) as LandmarkPoint;
    return broken;
  };

  it("treats a hand with NaN, infinite or missing points as not seen", () => {
    for (const change of [{ x: NaN }, { y: Infinity }, { x: undefined }, undefined]) {
      const result = normalizeFrame(frame([breakPoint(change), hand("Left")]));
      expect(result.slotPresent).toEqual([true, false]);
      expect([...result.vector126, ...stageAVector(result)].every(Number.isFinite)).toBe(true);
    }
    expect(normalizeFrame(frame([breakPoint({ z: NaN })])).handCount).toBe(1);
  });

  it("never returns NaN for a collapsed hand, a lost body or a broken face", () => {
    const flat = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    const collapsed = { ...hand("Right"), landmarks: flat.slice(0, 21) };
    for (const pose of [flat.slice(0, 33), flat.slice(0, 5), flat.slice(0, 33).map((p, i) => (i === 11 ? { ...p, x: NaN } : p))]) {
      const { holistic, vector126 } = normalizeFrame({ ...frame([collapsed]), pose, face: flat });
      expect([...holistic!, ...vector126].every(Number.isFinite)).toBe(true);
    }
  });

  it("measures no movement from a broken or repeated frame", () => {
    const meter = new MotionMeter();
    meter.update(frame([hand("Right")], 0));
    expect(meter.update(frame([breakPoint({ x: NaN })], 33))).toEqual({ wrist: 0, energy: 0 });
    expect(meter.update(frame([hand("Right")], 33))).toEqual({ wrist: 0, energy: 0 });
  });

  it("passes the parity check shown on the workspace page", async () => {
    const { frames, maxDiff, passed } = await checkParity();
    expect([frames, passed]).toEqual([10, true]);
    expect(maxDiff).toBeLessThan(1e-5);
  });
});

describe("typing", () => {
  const machine = () => new CommitStateMachine({ ...DEFAULT_COMMIT_TIMING, threshold: 0.7 });
  function run(frames: { label: string | null; confidence?: number; wristSpeed?: number }[], target = machine()) {
    return frames
      .map(({ label, confidence = 0.95, wristSpeed = 0.1 }, i) => target.update({ label, confidence, wristSpeed, timestampMs: i * 33 }).committed ?? "")
      .join("");
  }
  const hold = (label: string | null, frames: number, wristSpeed = 0.1) => Array.from({ length: frames }, () => ({ label, wristSpeed }));

  it("types AAA when released or bounced, and A when held", () => {
    expect(run([...hold("A", 15), ...hold(null, 8), ...hold("A", 15), ...hold(null, 8), ...hold("A", 15)])).toBe("AAA");
    expect(run([...hold("A", 15), ...hold("A", 4, 3), ...hold("A", 15), ...hold("A", 4, 3), ...hold("A", 15)])).toBe("AAA");
    expect(run(hold("A", 300))).toBe("A");
  });

  it("types nothing when confidence flickers around the threshold", () => {
    expect(run(Array.from({ length: 300 }, (_, i) => ({ label: "S", confidence: i % 2 ? 0.71 : 0.69 })))).toBe("");
  });

  it("types nothing in ten idle seconds, then still works", () => {
    expect(run([...hold(null, 303), ...hold("B", 15)])).toBe("B");
  });
});

describe("splitting signs", () => {
  const MOVING = { wrist: 3, energy: 3 };
  const QUIET = { wrist: 0, energy: 0 };
  const at = (timestampMs: number) => ({ frame: { timestampMs } });

  it("does not join two sides of a hidden tab into one sign", () => {
    const segmenter = new SignSegmenter();
    for (let t = 0; t < 600; t += 33) expect(segmenter.push(at(t), true, MOVING)).toBeNull();
    expect(segmenter.push(at(20_000), true, QUIET)).toBeNull();
    expect(segmenter.recording).toBe(false);
  });

  it("finishes a sign when the hands leave at once, and ignores idle time", () => {
    const segmenter = new SignSegmenter();
    let finished: unknown[] | null = null;
    for (let t = 0; t < 10_000; t += 33) expect(segmenter.push(at(t), false, QUIET)).toBeNull();
    for (let t = 10_000; t < 10_700; t += 33) segmenter.push(at(t), true, MOVING);
    for (let t = 10_700; t < 11_500 && !finished; t += 33) finished = segmenter.push(at(t), false, QUIET);
    expect(finished!.length).toBeGreaterThan(15);
  });
});

describe("models trained with other settings", () => {
  it("prepares the features the model asks for", () => {
    const pose = Array.from({ length: 33 }, (_, i) => ({ x: 0.3 + i / 100, y: 0.5, z: i / 50 }));
    const base = packet([hand("Right")], 0);
    const live = { ...base, frame: { ...base.frame, pose } };
    live.normalized = normalizeFrame(live.frame);
    expect(normalizeFor(live)).toBe(live.normalized);
    for (const [subset, keypoints] of [["holistic83", 83], ["holistic130", 130]] as const) {
      const input = wordInput([live, live], "asl", { useZ: true, subset });
      expect(input.shape[1]).toBe(keypoints);
      expect(input.frames[0]).toHaveLength(keypoints * 3);
    }
  });
});

describe("taught signs under attack", () => {
  const recording = (curl: number, travel: number, rise = 0, wobble = 0) =>
    Array.from({ length: 20 }, (_, i) =>
      packet([hand("Right", { x: 0.35 + (travel * i) / 20 + wobble, y: 0.75 - (rise * i) / 20, curl: curl + wobble })], i * 33)
    );
  const sign = (gloss: string, ...shape: [number, number, number]): TaughtSign => ({
    id: gloss, gloss, language: "asl", dialect: null, descriptor: GEOMETRIC_DESCRIPTOR,
    examples: [0, 0.01, 0.02].map((wobble) => describeGeometry(recording(...shape, wobble))),
    createdAt: "2026-01-01T00:00:00Z",
  });
  const SHAPES: Record<string, [number, number, number]> = {
    OPEN: [0, 0, 0], FIST: [3, 0, 0], ACROSS: [0, 0.4, 0], BACK: [0, -0.3, 0], UP: [0, 0, 0.4], FIST_UP: [3, 0, 0.4],
  };
  const signs = Object.entries(SHAPES).map(([gloss, shape]) => sign(gloss, ...shape));
  const ask = (shape: [number, number, number], from = signs) =>
    matchSign(describeGeometry(recording(...shape, 0.015)), GEOMETRIC_DESCRIPTOR, from, "asl").gloss;

  it("keeps six signs apart and rejects one it was not taught", () => {
    for (const [gloss, shape] of Object.entries(SHAPES)) expect(ask(shape)).toBe(gloss);
    expect(ask([3, 0, 0], signs.filter(({ gloss }) => !gloss.startsWith("FIST")))).toBeNull();
  });

  it("answers Unknown when two signs are nearly the same", () => {
    expect(ask([0, 0, 0], [sign("ONE", 0, 0, 0), sign("TWO", 0.02, 0, 0)])).toBeNull();
  });

  it("refuses corrupt, oversized and hostile packs", () => {
    const pack = (change: object) => JSON.stringify({ format: "gesturely-sign-pack-1", signs: [{ ...signs[0], ...change }] });
    const bad = [
      "", "{", "null", "[]", "42", '{"format":"gesturely-sign-pack-1"}',
      pack({ examples: [[1e308, ...new Array(20).fill(0)]] }),
      pack({ examples: [new Array(5000).fill(0)] }),
      pack({ examples: new Array(51).fill(new Array(8).fill(0)) }),
      pack({ examples: [["1", "2", "3", "4", "5", "6", "7", "8"]] }),
      pack({ gloss: "x".repeat(41) }), pack({ gloss: "   " }), pack({ language: "bsl" }),
      JSON.stringify({ format: "gesturely-sign-pack-1", signs: new Array(501).fill(signs[0]) }),
    ];
    for (const text of bad) expect(() => importPack(text), text.slice(0, 60)).toThrow(/not valid JSON|not a Gesturely|different sizes/);
  });

  it("drops __proto__ keys instead of applying them", () => {
    const text = exportPack([signs[0]]).replace('"signs":[{', '"__proto__":{"evil":1},"signs":[{"__proto__":{"evil":1},"constructor":{"evil":1},');
    const [loaded] = importPack(text);
    expect(loaded).toEqual(signs[0]);
    expect(Object.keys(loaded)).not.toContain("constructor");
    expect(({} as Record<string, unknown>).evil).toBeUndefined();
  });

  it("imports all signs or none", async () => {
    const unsaveable = { ...signs[1], id: undefined } as unknown as TaughtSign;
    await expect(saveSigns([signs[0], unsaveable])).rejects.toThrow();
    expect(await listSigns()).toEqual([]);
    await saveSigns(signs);
    expect(await listSigns()).toHaveLength(6);
    for (const { id } of signs) await deleteSign(id);
  });
});

it("reports blocked storage instead of hiding it, and recovers later", async () => {
  vi.resetModules();
  const open = vi.spyOn(indexedDB, "open").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  const fresh = await import("@/lib/db");
  await expect(fresh.listSigns()).rejects.toThrow(/blocked/);
  open.mockRestore();
  expect(await fresh.listSigns()).toEqual([]);
});

describe("recordings", () => {
  const metadata: SignerMetadata = {
    consentGiven: true, signerId: "s1", language: "asl", dialect: null, dominantHand: "right",
    lightingCondition: "normal", background: "plain", skinToneSelfReport: null,
  };
  const input = { label: "A", tracker: "letters" as const, metadata, cameraFacing: "user" as const, skippedNoHandFrames: 0 };

  it("cannot contain scripted frames, not even one", () => {
    const real = packet([hand("Right")], 0);
    expect(() => buildTake({ ...input, packets: [real, demoPacket(0)] })).toThrow(/real camera/);
    expect(() => buildTake({ ...input, packets: [] })).toThrow();
    expect(buildTake({ ...input, packets: [real] }).metadata.deviceOrientation).toBe("landscape");
  });

  it("cannot be exported without consent", () => {
    const take = buildTake({ ...input, packets: [packet([hand("Right")], 0)], metadata: { ...metadata, consentGiven: false } });
    expect(() => exportTakes([take])).toThrow(/consent/);
  });
});

describe("logs and reports", () => {
  it("keeps only the latest 200 events", () => {
    for (let i = 0; i < 250; i += 1) logEvent("tracking", `event ${i}`);
    expect(readEvents()).toHaveLength(200);
    expect(readEvents()[0].message).toBe("event 249");
  });

  it("lists real training runs only", () => {
    const run = { kind: "search", stage: "letters", model: "mlp", features: "xy", trainingData: "real", top1: 0.5, top3: 0.6, macroF1: 0.4 };
    const lines = [run, { ...run, macroF1: 0.7 }, { ...run, trainingData: "synthetic-smoke-test" }].map((line) => JSON.stringify(line));
    expect(parseExperiments([...lines, "{broken", ""].join("\n")).map(({ macroF1 }) => macroF1)).toEqual([0.7, 0.4]);
  });

  it("accepts a real benchmark and refuses an edited one", () => {
    const result = {
      format: "gesturely-benchmark-1", measuredAt: "2026-01-01T00:00:00.000Z",
      device: { browser: "Chrome 140", platform: "Mac OS X", mobile: false, cores: 8 },
      stage: "letters", input: "blank frames",
      starts: [{ from: "download", ms: 900 }, { from: "browser cache", ms: 300 }],
      tracker: { delegate: "GPU", frames: 50, medianMs: 9, p95Ms: 14, maxFps: 70 },
      recognizer: null,
    };
    expect(benchmarkSchema.safeParse(result).success).toBe(true);
    expect(benchmarkSchema.safeParse({ ...result, accuracy: 0.98 }).success).toBe(false);
    expect(report({ letters: null, words: null, deviceBenchmarks: [result] })).toContain("| Chrome 140, Mac OS X | letters | blank frames |");
    expect(report(JSON.parse(readFileSync("config/metrics.json", "utf8")))).toContain("Not trained yet");
  });
});

describe("saved files and signs from older versions", () => {
  it("names the offline cache after the installed runtimes, in the app and the service worker", () => {
    const version = (name: string) => JSON.parse(readFileSync(`node_modules/${name}/package.json`, "utf8")).version;
    expect(ASSET_CACHE).toBe(`gesturely-assets-mediapipe-${version("@mediapipe/tasks-vision")}-onnx-${version("onnxruntime-web")}`);
    expect(readFileSync("public/sw.js", "utf8")).toContain(`const ASSETS = "${ASSET_CACHE}";`);
  });

  it("still matches signs taught before normalizer v4, and skips damaged ones", () => {
    const vector = [1, 0, 0, 0, 0, 0, 0, 0];
    const sign = (gloss: string, descriptor: string, examples: number[][]): TaughtSign => ({
      id: gloss, gloss, language: "asl", dialect: null, descriptor, examples, createdAt: "",
    });
    const old = sign("OLD", "geometric-1/wrist-palm-aspect-v3", [vector, vector, vector]);
    const older = sign("OLDER", "geometric-1/wrist-palm-aspect-v2", [vector, vector, vector]);
    const uneven = sign("UNEVEN", GEOMETRIC_DESCRIPTOR, [vector, [...vector, 1], [...vector, 1]]);
    const match = matchSign(vector, GEOMETRIC_DESCRIPTOR, [uneven, older, old], "asl");
    expect(match.scores.map(({ gloss }) => gloss)).toEqual(["OLD"]);
    expect(match.gloss).toBe("OLD");
  });
});
