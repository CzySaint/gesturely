import { describe, expect, it } from "vitest";
import { CommitStateMachine, DEFAULT_COMMIT_TIMING } from "@/lib/commitStateMachine";

const FRAME_MS = 33;
type Step = [label: string | null, ms: number, wristSpeed?: number, confidence?: number];

/** Plays steps at ~30 FPS and returns the typed text. */
function type(steps: Step[], frameMs = FRAME_MS): string {
  const machine = new CommitStateMachine({ ...DEFAULT_COMMIT_TIMING, threshold: 0.7 });
  let now = 0;
  let text = "";
  for (const [label, ms, wristSpeed = 0.1, confidence = 0.95] of steps) {
    for (const end = now + ms; now < end; now += frameMs) {
      text += machine.update({ label, confidence, wristSpeed, timestampMs: now }).committed ?? "";
    }
  }
  return text;
}

/** Spells a word, signing double letters by releasing or by bouncing the hand. */
function spell(word: string, double: "release" | "bounce"): Step[] {
  return [...word].flatMap((letter, i): Step[] => {
    const repeated = letter === word[i - 1];
    const gap: Step = !repeated
      ? [null, 100, 2]
      : double === "release"
        ? [null, 250]
        : [letter, 130, 3];
    return i === 0 ? [[letter, 500]] : [gap, [letter, 500]];
  });
}

describe("CommitStateMachine", () => {
  for (const word of ["HELLO", "BOOK", "BALLOON"]) {
    it(`spells ${word} with released and bounced double letters`, () => {
      expect(type(spell(word, "release"))).toBe(word);
      expect(type(spell(word, "bounce"))).toBe(word);
    });
  }

  it("spells double letters at a slow frame rate too", () => {
    expect(type(spell("BALLOON", "bounce"), 80)).toBe("BALLOON");
  });

  it("types a held letter once", () => {
    expect(type([["L", 5000]])).toBe("L");
  });

  it("does not repeat a letter after a short dropout or a flicker", () => {
    expect(type([["L", 600], [null, 60], ["L", 600]])).toBe("L");
    expect(type([["L", 600], ["I", 60], ["L", 600]])).toBe("L");
  });

  it("ignores jitter, low confidence, moving hands and idle hands", () => {
    const jitter: Step[] = Array.from({ length: 30 }, (_, i) => [i % 2 ? "M" : "N", 66]);
    expect(type(jitter)).toBe("");
    expect(type([["A", 2000, 0.1, 0.5]])).toBe("");
    expect(type([["A", 2000, 4]])).toBe("");
    expect(type([[null, 5000]])).toBe("");
  });

  it("starts over after a long gap in frames", () => {
    const machine = new CommitStateMachine({ ...DEFAULT_COMMIT_TIMING, threshold: 0.7 });
    const at = (timestampMs: number) =>
      machine.update({ label: "A", confidence: 1, wristSpeed: 0, timestampMs }).committed;
    expect(at(0)).toBeNull();
    expect(at(5000)).toBeNull();
    expect(at(5300)).toBe("A");
  });
});
