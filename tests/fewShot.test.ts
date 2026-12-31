import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { deleteSign, listSigns, saveSign } from "@/lib/db";
import {
  describeGeometry,
  exportPack,
  GEOMETRIC_DESCRIPTOR,
  importPack,
  matchSign,
  type TaughtSign,
} from "@/lib/fewShot";
import { describeSign, matchDescriptions } from "@/lib/recognition";
import { hand, packet } from "./helpers";

/** A recording with a handshape (curl), a sideways path, and small differences per take. */
const recording = (curl: number, travel: number, wobble = 0) =>
  Array.from({ length: 20 }, (_, i) =>
    packet([hand("Right", { x: 0.4 + (travel * i) / 20 + wobble, y: 0.7 + wobble, curl: curl + wobble })], i * 33)
  );

const taught = (gloss: string, curl: number, travel: number, count = 3): TaughtSign => ({
  id: gloss,
  gloss,
  language: "asl",
  dialect: null,
  descriptor: GEOMETRIC_DESCRIPTOR,
  examples: Array.from({ length: count }, (_, i) => describeGeometry(recording(curl, travel, i * 0.01))),
  createdAt: "2026-01-01T00:00:00Z",
});
const SIGNS = [taught("OPEN", 0, 0), taught("FIST", 3, 0), taught("SWIPE", 0, 0.3)];
const match = (signs: TaughtSign[], curl: number, travel: number, language: "asl" | "ksl" = "asl") =>
  matchSign(describeGeometry(recording(curl, travel, 0.015)), GEOMETRIC_DESCRIPTOR, signs, language);

describe("Teach a Sign", () => {
  it("tells apart signs by handshape and by movement", () => {
    expect(match(SIGNS, 0, 0).gloss).toBe("OPEN");
    expect(match(SIGNS, 3, 0).gloss).toBe("FIST");
    expect(match(SIGNS, 0, 0.3).gloss).toBe("SWIPE");
  });

  it("answers Unknown for something untaught or ambiguous", () => {
    expect(match([SIGNS[1]], 0, 0.3).gloss).toBeNull();
    expect(match([SIGNS[0], { ...SIGNS[0], id: "copy", gloss: "COPY" }], 0, 0).gloss).toBeNull();
  });

  it("ignores signs with too few examples, another language or another descriptor", () => {
    expect(match([taught("OPEN", 0, 0, 2)], 0, 0).scores).toEqual([]);
    expect(match(SIGNS, 0, 0, "ksl").scores).toEqual([]);
    expect(match([{ ...SIGNS[0], descriptor: "embedding/v1" }], 0, 0).scores).toEqual([]);
  });

  it("prefers a trained embedding but still finds signs taught without one", () => {
    const model = { candidates: [], embedding: [1, 0], source: "onnx-local" as const, latencyMs: 1, modelVersion: "v1" };
    const descriptions = describeSign(recording(3, 0, 0.015), model);
    expect(descriptions[0].descriptor).toBe("embedding/v1");
    expect(matchDescriptions(descriptions, SIGNS, "asl").match.gloss).toBe("FIST");
  });

  it("round-trips a pack and rejects bad files", () => {
    expect(importPack(exportPack(SIGNS))).toEqual(SIGNS);
    expect(() => importPack("nope")).toThrow(/JSON/);
    expect(() => importPack('{"format":"other","signs":[]}')).toThrow(/sign pack/);
    const uneven = { ...SIGNS[0], examples: [SIGNS[0].examples[0], new Array(9).fill(0)] };
    expect(() => importPack(exportPack([uneven]))).toThrow(/different sizes/);
  });

  it("stores signs in IndexedDB", async () => {
    await saveSign(SIGNS[0]);
    expect(await listSigns()).toEqual([SIGNS[0]]);
    await deleteSign("OPEN");
    expect(await listSigns()).toEqual([]);
  });
});
