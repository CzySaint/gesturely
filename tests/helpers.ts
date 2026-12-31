import { normalizeFrame, type HandObservation, type TrackedFrame } from "@/lib/normalizeLandmarks";
import type { TrackerPacket } from "@/lib/tracking";

/** A made-up hand: `curl` bends the fingers, `x`/`y` place the wrist. */
export function hand(handedness: "Left" | "Right", { x = 0.5, y = 0.7, curl = 0, score = 0.9 } = {}): HandObservation {
  const landmarks = [{ x, y, z: 0 }];
  for (let finger = 0; finger < 5; finger += 1) {
    let angle = -Math.PI / 2 + (finger - 2) * 0.25;
    let [px, py] = [x, y];
    for (let joint = 0; joint < 4; joint += 1) {
      const length = joint === 0 ? 0.12 : 0.04;
      px += Math.cos(angle) * length;
      py += Math.sin(angle) * length;
      landmarks.push({ x: px, y: py, z: 0 });
      angle += curl * (finger + 1) * 0.3;
    }
  }
  return { landmarks, handedness, score };
}

export function frame(hands: HandObservation[], timestampMs = 0, width = 640, height = 480): TrackedFrame {
  return { width, height, timestampMs, hands };
}

export function packet(hands: HandObservation[], timestampMs: number): TrackerPacket {
  const tracked = frame(hands, timestampMs);
  return { source: "mediapipe-live", frame: tracked, normalized: normalizeFrame(tracked), demoLetter: null };
}
