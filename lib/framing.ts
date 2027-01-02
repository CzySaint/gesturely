import type { TrackerPacket } from "./tracking";

const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;

/** Tells the signer what to fix, from what the tracker can see right now. */
export function framingHint(packet: TrackerPacket | null, words: boolean): string {
  if (!packet) return "Waiting for tracking";
  const { hands, pose } = packet.frame;
  if (words) {
    const visible = [LEFT_SHOULDER, RIGHT_SHOULDER].every((i) => {
      const point = pose?.[i];
      return point && point.x > 0.02 && point.x < 0.98 && point.y < 0.98;
    });
    if (!visible) return "Move back until both shoulders are in the box";
  }
  if (hands.length === 0) return "Show your hand";
  const cut = hands.some(({ landmarks }) => landmarks.some(({ x, y }) => x < 0 || x > 1 || y < 0 || y > 1));
  return cut ? "Keep your whole hand in the frame" : "Good framing";
}
