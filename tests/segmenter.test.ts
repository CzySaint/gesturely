import { describe, expect, it } from "vitest";
import { MotionMeter } from "@/lib/motion";
import { SignSegmenter } from "@/lib/segmenter";
import { frame, hand } from "./helpers";

type Item = { frame: { timestampMs: number } };
type Step = [energy: number, ms: number, visible?: boolean];

function run(steps: Step[], prepare?: (s: SignSegmenter<Item>) => void) {
  const segmenter = new SignSegmenter<Item>();
  prepare?.(segmenter);
  const segments: Item[][] = [];
  let now = 0;
  for (const [energy, ms, visible = true] of steps) {
    for (const end = now + ms; now < end; now += 33) {
      const done = segmenter.push({ frame: { timestampMs: now } }, visible, { wrist: energy, energy });
      if (done) segments.push(done);
    }
  }
  return { segments, segmenter };
}

describe("SignSegmenter", () => {
  it("splits two signs at a pause and drops the idle tail", () => {
    const { segments } = run([[0.1, 500], [3, 700], [0.1, 600], [3, 900], [0, 600]]);
    expect(segments).toHaveLength(2);
    const last = segments[0].at(-1)!.frame.timestampMs;
    expect(last - segments[0][0].frame.timestampMs).toBeLessThan(900);
  });

  it("ends a sign when the hands leave", () => {
    expect(run([[3, 600], [0, 500, false]]).segments).toHaveLength(1);
  });

  it("ignores idle hands and short twitches", () => {
    expect(run([[0.2, 5000]]).segments).toHaveLength(0);
    expect(run([[3, 60], [0, 1000, false]]).segments).toHaveLength(0);
  });

  it("cuts signs that never pause", () => {
    const { segments } = run([[3, 9000]]);
    expect(segments.length).toBeGreaterThanOrEqual(2);
  });

  it("lets a manual segment run through pauses", () => {
    const { segments, segmenter } = run([[0, 1500]], (s) => s.start());
    expect(segments).toHaveLength(0);
    expect(segmenter.stop()!.length).toBeGreaterThan(40);
  });
});

it("measures motion in palm lengths, independent of hand size", () => {
  const meter = new MotionMeter();
  expect(meter.update(frame([hand("Right", { x: 0.5 })], 0)).wrist).toBe(0);
  const moved = meter.update(frame([hand("Right", { x: 0.6 })], 100));
  expect(moved.wrist).toBeCloseTo((0.1 * (640 / 480) * 10) / 0.12, 1);
  // A hand that just appeared has not moved.
  expect(meter.update(frame([hand("Left")], 200)).wrist).toBe(0);
});
