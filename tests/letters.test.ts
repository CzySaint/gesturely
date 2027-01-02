import { afterEach, describe, expect, it, vi } from "vitest";
import { addToken, toText, type Token } from "@/lib/composer";
import { checkVote, DEFAULT_VOTE, LetterVoter } from "@/lib/letterVote";
import { MotionLetterDetector, pointingShape } from "@/lib/motionLetters";
import type { LandmarkPoint, TrackedFrame } from "@/lib/normalizeLandmarks";

const FRAME_MS = 33;
type Step = [label: string | null, frames: number, wristSpeed?: number, confidence?: number];

function type(steps: Step[], config = DEFAULT_VOTE): string {
  const voter = new LetterVoter(config);
  let now = 0;
  let text = "";
  for (const [label, frames, wristSpeed = 0.1, confidence = 0.9] of steps) {
    for (let i = 0; i < frames; i += 1, now += FRAME_MS) {
      text += voter.update({ label, confidence, wristSpeed, timestampMs: now }).committed ?? "";
    }
  }
  return text;
}

describe("letter voting", () => {
  it("types a letter only once enough recent frames agree", () => {
    expect(type([["A", 4]])).toBe("");
    expect(type([["A", 5]])).toBe("A");
    expect(type([["A", 3], ["S", 2], ["A", 2]])).toBe("A");
    expect(type(Array.from({ length: 20 }, (_, i): Step => [i % 2 ? "M" : "N", 1]))).toBe("");
  });

  it("follows its settings", () => {
    const strict = { threshold: 0.95, window: 9, needed: 9 };
    expect(type([["A", 30]], strict)).toBe("");
    expect(type([["A", 8, 0.1, 0.99]], strict)).toBe("");
    expect(type([["A", 9, 0.1, 0.99]], strict)).toBe("A");
  });

  it("types a held letter once, through a few wrong frames", () => {
    expect(type([["L", 200]])).toBe("L");
    expect(type([["L", 20], ["I", 3], ["L", 20], [null, 2], ["L", 20]])).toBe("L");
  });

  it("repeats a letter after the hand shifts and settles, or lets go", () => {
    expect(type([["L", 20], ["L", 4, 3], ["L", 20]])).toBe("LL");
    expect(type([["L", 20], [null, 8], ["L", 20]])).toBe("LL");
    expect(type([["B", 10], ["O", 10], ["O", 4, 3], ["O", 10], ["K", 10]])).toBe("BOOK");
  });

  it("does not read a hand that is still moving", () => {
    expect(type([["A", 40, 4]])).toBe("");
    expect(type([["A", 3, 4], ["A", 40, 1]])).toBe("");
  });

  it("keeps saved settings in range", () => {
    expect(checkVote(null)).toEqual(DEFAULT_VOTE);
    expect(DEFAULT_VOTE.threshold).toBe(0.82);
    expect(checkVote({ threshold: 0, needed: 9, window: 5 })).toEqual({ threshold: 0.5, needed: 9, window: 9 });
    expect(checkVote({ threshold: "x" as never, needed: NaN, window: 99 })).toEqual({ threshold: 0.82, needed: 5, window: 15 });
  });
});

/** A hand with the chosen fingers straight and the rest curled, at a tip position given in palm lengths. */
function pose(up: string[], tip: number, [dx, dy]: [number, number]): LandmarkPoint[] {
  const palm = 0.15;
  const points: LandmarkPoint[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.7, z: 0 }));
  ["index", "middle", "ring", "pinky"].forEach((finger, f) => {
    const base = 5 + f * 4;
    const x = 0.5 + (f - 1) * 0.03;
    const reach = up.includes(finger) ? [1, 1.4, 1.7, 1.9] : [1, 1.3, 1.1, 0.9];
    reach.forEach((length, j) => (points[base + j] = { x, y: 0.7 - length * palm, z: 0 }));
  });
  points[9] = { x: 0.5, y: 0.7 - palm, z: 0 };
  // The whole hand moves, as it does when someone draws in the air.
  return points.map(({ x, y, z }) => ({ x: x + dx * palm, y: y + dy * palm, z })).map((point, i) => (i === tip ? { ...point } : point));
}

function draw(up: string[], corners: [number, number][], hand: "Left" | "Right" = "Right") {
  const detector = new MotionLetterDetector();
  const path: [number, number][] = Array.from({ length: 6 }, () => corners[0]);
  corners.slice(1).forEach(([x, y], i) => {
    const [fromX, fromY] = corners[i];
    for (let step = 1; step <= 7; step += 1) path.push([fromX + ((x - fromX) * step) / 7, fromY + ((y - fromY) * step) / 7]);
  });
  path.push(...Array.from({ length: 8 }, () => corners.at(-1)!));
  return path.flatMap((offset, i) => {
    const frame: TrackedFrame = { width: 480, height: 480, timestampMs: i * FRAME_MS, hands: [{ handedness: hand, score: 1, landmarks: pose(up, 8, offset) }] };
    const found = detector.push(frame, hand);
    return found ? [found.letter] : [];
  });
}
const J: [number, number][] = [[0, 0], [0, 1], [0.3, 1.2], [0.6, 0.9]];
const Z: [number, number][] = [[0, 0], [-0.8, 0], [0, 0.9], [-0.8, 0.9]];
const flip = (path: [number, number][]) => path.map(([x, y]): [number, number] => [-x, y]);

describe("J and Z by rule", () => {
  it("finds a J from the little finger and a Z from the index finger, with either hand", () => {
    expect(draw(["pinky"], J)).toEqual(["J"]);
    expect(draw(["pinky"], flip(J), "Left")).toEqual(["J"]);
    expect(draw(["index"], Z)).toEqual(["Z"]);
    expect(draw(["index"], flip(Z), "Left")).toEqual(["Z"]);
  });

  it("ignores the same paths with other handshapes, and other movements", () => {
    expect(draw(["index"], J)).toEqual([]);
    expect(draw(["pinky"], Z)).toEqual([]);
    expect(draw(["index", "middle"], Z)).toEqual([]);
    expect(draw(["pinky"], [[0, 0], [0, 1.5]])).toEqual([]);
    expect(draw(["pinky"], [[0, 0], [1.5, 0]])).toEqual([]);
    expect(draw(["index"], [[0, 0], [1, 0], [0, 0], [1, 0], [0, 0], [1, 0]])).toEqual([]);
    expect(draw(["pinky"], [[0, 0], [0, 0]])).toEqual([]);
  });

  it("needs exactly one finger up", () => {
    const shape = (up: string[]) => pointingShape(pose(up, 8, [0, 0]).map(({ x, y }) => [x, y]));
    expect([shape(["pinky"]), shape(["index"]), shape([]), shape(["index", "pinky"])]).toEqual(["J", "Z", null, null]);
  });
});

describe("a stroke that began as a still letter", () => {
  const letter = (text: string, replaces?: string): Token => ({ kind: "letter", text, candidates: [], ...(replaces && { replaces }) });
  it("takes back only the letter it started as", () => {
    const typed = (tokens: Token[]) => toText(tokens.reduce((all: Token[], token) => addToken(all, token, 60), []));
    expect(typed([letter("A"), letter("I"), letter("J", "I")])).toBe("AJ");
    expect(typed([letter("A"), letter("J", "I")])).toBe("AJ");
    expect(addToken([letter("A"), letter("B")], letter("C"), 2)).toHaveLength(2);
  });
});

describe("the lock on a model that missed its target", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock("@/config/metrics.json");
    vi.resetModules();
  });
  const load = async (letters: object | null) => {
    vi.resetModules();
    vi.doMock("@/config/metrics.json", () => ({ default: { letters, words: null } }));
    const asked = vi.fn(async () => new Response("", { status: 404 }));
    vi.stubGlobal("fetch", asked);
    const { loadOnnxPredictor } = await import("@/lib/onnxPredictor");
    return { asked, loadOnnxPredictor };
  };

  it("downloads nothing until it is switched on", async () => {
    const { asked, loadOnnxPredictor } = await load({ thresholdReachedTarget: false });
    expect(await loadOnnxPredictor("letters")).toEqual({ status: "locked" });
    expect(asked).not.toHaveBeenCalled();
    expect((await loadOnnxPredictor("letters", { experimental: true })).status).toBe("error");
    expect(asked).toHaveBeenCalled();
  });

  it("does not lock a model that reached it, and the switch cannot make up a missing one", async () => {
    const ready = await load({ thresholdReachedTarget: true });
    expect((await ready.loadOnnxPredictor("letters")).status).toBe("error");
    const none = await load(null);
    expect(await none.loadOnnxPredictor("letters", { experimental: true })).toEqual({ status: "missing" });
  });
});
