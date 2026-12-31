import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  normalizeFrame,
  normalizeSingleHand,
  resampleIndices,
  stageAVector,
} from "@/lib/normalizeLandmarks";
import { demoPacket } from "@/lib/demoSigns";
import { frame, hand } from "./helpers";

describe("normalizeFrame", () => {
  it("puts the left hand in slot 0 and the right hand in slot 1, whatever the order", () => {
    const [left, right] = [hand("Left", { x: 0.7 }), hand("Right", { x: 0.3, curl: 1 })];
    const a = normalizeFrame(frame([left, right]));
    const b = normalizeFrame(frame([right, left]));
    expect(a.vector126).toEqual(b.vector126);
    expect(a.slotHandedness).toEqual(["Left", "Right"]);
    expect(a.vector126.slice(0, 63)).toEqual(normalizeSingleHand(left.landmarks, 640, 480).vector63);
  });

  it("keeps slots stable when both hands get the same label", () => {
    const hands = (a: number, b: number) => [
      hand("Right", { x: 0.2, score: a }),
      hand("Right", { x: 0.8, curl: 1, score: b }),
    ];
    const first = normalizeFrame(frame(hands(0.9, 0.8)));
    const second = normalizeFrame(frame(hands(0.8, 0.9)));
    expect(first.slotConflict).toBe(true);
    expect(first.vector126).toEqual(second.vector126);
  });

  it("gives the same numbers in portrait and landscape", () => {
    const landscape = hand("Right");
    const portrait = landscape.landmarks.map((p) => ({ ...p, x: p.x * (640 / 480) ** 2 }));
    const a = normalizeSingleHand(landscape.landmarks, 640, 480).vector63;
    const b = normalizeSingleHand(portrait, 480, 640).vector63;
    a.forEach((value, i) => expect(b[i]).toBeCloseTo(value, 10));
  });

  it("only mirrors when asked, except for letter-model input", () => {
    const left = frame([hand("Left", { curl: 1 })]);
    const plain = normalizeFrame(left);
    const mirrored = normalizeFrame(left, { mirrorToRightHand: true });
    expect(plain.primaryMirrored).toBe(false);
    expect(mirrored.primaryMirrored).toBe(true);
    expect(mirrored.vector126).toEqual(plain.vector126);
    expect(mirrored.primary63[3]).toBe(-plain.primary63[3]);
    expect(stageAVector(plain)).toEqual(stageAVector(mirrored));
  });

  it("drops z unless useZ is on, and never reports a glove", () => {
    const observed = hand("Right");
    observed.landmarks[8].z = 0.3;
    const off = normalizeFrame(frame([observed]));
    expect(off.primary63[8 * 3 + 2]).toBe(0);
    expect(normalizeFrame(frame([observed]), { useZ: true }).primary63[8 * 3 + 2]).toBeGreaterThan(0);
    expect([off.hasGlove, off.glove]).toEqual([false, null]);
    expect(demoPacket(0).normalized.glove).toBeNull();
  });

  it("refuses frames without real dimensions", () => {
    expect(() => normalizeFrame(frame([hand("Right")], 0, 0, 0))).toThrow(/dimensions/);
  });
});

it("resamples to a fixed length, keeping both ends", () => {
  expect(resampleIndices(5, 5)).toEqual([0, 1, 2, 3, 4]);
  expect(resampleIndices(100, 3)).toEqual([0, 50, 99]);
  expect(resampleIndices(0, 3)).toEqual([]);
});

it("matches the Python normalizer", () => {
  expect(execFileSync("python3", ["ml/parity_test.py"], { encoding: "utf8" })).toContain("PASS");
}, 60_000);
