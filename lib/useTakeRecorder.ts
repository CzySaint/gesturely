"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MotionMeter } from "./motion";
import { SignSegmenter } from "./segmenter";
import type { TrackerPacket } from "./tracking";

export type RecorderState =
  | { phase: "idle" }
  | { phase: "countdown"; label: string; secondsLeft: number }
  | { phase: "recording"; label: string; frames: number }
  | { phase: "review"; label: string; packets: TrackerPacket[]; skippedNoHandFrames: number };

const COUNTDOWN_S = 3;
/** How long a still handshape is recorded */
const HOLD_MS = 1500;
/** Give up if no hand is seen for this long */
const NO_HAND_MS = 10_000;

const IDLE: RecorderState = { phase: "idle" };

/**
 * Records one sign at a time: 3-2-1, then until the hands pause (moving signs) or for a
 * fixed hold (still letters). The label is fixed when the countdown starts, so changing the
 * prompt cannot mislabel a take. Call onPacket for every tracker packet.
 */
export function useTakeRecorder({ canRecord, onReview }: {
  /** False whenever real tracking is not running. Recording then stops. */
  canRecord: boolean;
  onReview?: () => void;
}) {
  const [state, setState] = useState<RecorderState>(IDLE);
  const [error, setError] = useState<string | null>(null);
  const session = useRef<{
    label: string;
    motion: boolean;
    held: TrackerPacket[];
    segmenter: SignSegmenter<TrackerPacket>;
    meter: MotionMeter;
    skipped: number;
    lastHandMs: number;
  } | null>(null);
  const pending = useRef<{ label: string; motion: boolean } | null>(null);
  const review = useRef(onReview);
  review.current = onReview;

  const cancel = useCallback((reason: string | null = null) => {
    session.current = null;
    setState(IDLE);
    setError(reason);
  }, []);

  const start = useCallback((label: string, motion: boolean) => {
    session.current = null;
    setError(null);
    setState({ phase: "countdown", label, secondsLeft: COUNTDOWN_S });
    pending.current = { label, motion };
  }, []);

  const countdown = state.phase === "countdown" ? state.secondsLeft : null;
  useEffect(() => {
    if (countdown === null || !pending.current) return;
    const timer = window.setTimeout(() => {
      const { label, motion } = pending.current!;
      if (countdown > 1) return setState({ phase: "countdown", label, secondsLeft: countdown - 1 });
      session.current = {
        label,
        motion,
        held: [],
        segmenter: new SignSegmenter(),
        meter: new MotionMeter(),
        skipped: 0,
        lastHandMs: performance.now(),
      };
      setState({ phase: "recording", label, frames: 0 });
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const busy = state.phase === "countdown" || state.phase === "recording";
  useEffect(() => {
    if (busy && !canRecord) cancel("Recording stopped because camera tracking stopped.");
  }, [busy, canRecord, cancel]);

  const finish = useCallback((packets: TrackerPacket[] | null) => {
    const current = session.current;
    if (!current) return;
    session.current = null;
    if (!packets?.length) return cancel("That was too short. Try again.");
    setState({ phase: "review", label: current.label, packets, skippedNoHandFrames: current.skipped });
    review.current?.();
  }, [cancel]);

  const onPacket = useCallback(
    (packet: TrackerPacket) => {
      const current = session.current;
      if (!current) return;
      // Scripted frames must never end up in a recording.
      if (packet.source !== "mediapipe-live") return cancel("Only the live camera can be recorded.");
      const now = packet.frame.timestampMs;
      const visible = packet.normalized.handCount > 0;
      if (visible) current.lastHandMs = now;
      else current.skipped += 1;
      if (now - current.lastHandMs > NO_HAND_MS) return cancel("No hand was seen. Check the framing and lighting.");

      const motion = current.meter.update(packet.frame);
      if (current.motion) {
        const finished = current.segmenter.push(packet, visible, motion);
        if (finished) return finish(finished);
        setState({ phase: "recording", label: current.label, frames: current.segmenter.length });
        return;
      }
      if (visible) current.held.push(packet);
      if (current.held.length && now - current.held[0].frame.timestampMs >= HOLD_MS) return finish(current.held);
      setState({ phase: "recording", label: current.label, frames: current.held.length });
    },
    [cancel, finish]
  );

  const stop = useCallback(() => {
    const current = session.current;
    if (current) finish(current.motion ? current.segmenter.stop() : current.held);
  }, [finish]);

  return { state, error, start, stop, cancel, onPacket };
}
