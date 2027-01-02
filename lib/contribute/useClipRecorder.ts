"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MotionMeter } from "../motion";
import type { Language } from "../normalizeLandmarks";
import { DEFAULT_SEGMENTER, SignSegmenter } from "../segmenter";
import type { TrackerPacket } from "../tracking";
import { buildClip, qualityFlags } from "./clip";
import { MAX_CLIP_MS, MAX_VIDEO_BYTES, type Clip, type QualityFlag, type VideoType } from "./contract";
import type { ContributePrompt } from "./prompts";

export interface RecordedClip {
  prompt: ContributePrompt;
  language: Language;
  video: Blob;
  clip: Clip;
  durationMs: number;
  flags: QualityFlag[];
}
export type ClipState =
  | { phase: "idle" }
  | { phase: "countdown"; secondsLeft: number }
  | { phase: "recording"; startedAt: number; maxMs: number; untilPause: boolean }
  | { phase: "review"; recorded: RecordedClip };

const COUNTDOWN_S = 3;
/** Plenty for a 640 by 480 picture, and about 3 MB for the longest clip */
const BITS_PER_SECOND = 2_500_000;
const TYPES: [recorder: string, stored: VideoType][] = [
  ["video/webm;codecs=vp9", "video/webm"],
  ["video/webm", "video/webm"],
  ["video/mp4", "video/mp4"],
];

/** How long each kind of clip runs, and whether a pause of the hands ends it. */
export function clipPlan({ category, label }: Pick<ContributePrompt, "category" | "label">): { maxMs: number; untilPause: boolean } {
  if (category === "fingerspell_phrase") return { maxMs: MAX_CLIP_MS, untilPause: false };
  if (category === "not_a_sign") return { maxMs: 5000, untilPause: false };
  if (category === "letter" && label !== "J" && label !== "Z") return { maxMs: 2000, untilPause: false };
  return { maxMs: 7000, untilPause: true };
}

const hasHand = ({ normalized }: TrackerPacket) => normalized.handCount > 0;
/** Drops frames before the first hand and after the last one. */
const trim = (packets: TrackerPacket[]) => packets.slice(Math.max(0, packets.findIndex(hasHand)), packets.findLastIndex(hasHand) + 1);

interface Session {
  prompt: ContributePrompt;
  language: Language;
  recorder: MediaRecorder;
  type: VideoType;
  startedAt: number;
  packets: TrackerPacket[];
  meter: MotionMeter;
  segmenter: SignSegmenter<TrackerPacket> | null;
}

/**
 * 3-2-1, then video and tracked points of the same moment. Prompt and language are fixed when
 * the countdown starts, so a clip cannot get the wrong label. Call onPacket for every packet.
 */
export function useClipRecorder({ tracking, stream, cameraFacing }: {
  tracking: boolean;
  stream: () => MediaStream | null;
  cameraFacing: "user" | "environment";
}) {
  const [state, setState] = useState<ClipState>({ phase: "idle" });
  const [error, setError] = useState<string | null>(null);
  const waiting = useRef<{ prompt: ContributePrompt; language: Language } | null>(null);
  const session = useRef<Session | null>(null);
  const latest = useRef({ stream, cameraFacing });
  latest.current = { stream, cameraFacing };

  const cancel = useCallback((reason: string | null = null) => {
    waiting.current = null;
    const running = session.current;
    session.current = null;
    if (running && running.recorder.state !== "inactive") running.recorder.stop();
    setState({ phase: "idle" });
    setError(reason);
  }, []);
  useEffect(() => () => cancel(), [cancel]);

  const finish = useCallback((found: TrackerPacket[] | null) => {
    const done = session.current;
    if (!done) return;
    session.current = null;
    const packets = trim(found ?? []);
    const durationMs = Math.max(1, Math.round(performance.now() - done.startedAt));
    const chunks: Blob[] = [];
    done.recorder.ondataavailable = ({ data }) => void chunks.push(data);
    done.recorder.onstop = () => {
      const video = new Blob(chunks, { type: done.type });
      if (!packets.length) return cancel("No sign was seen. Check that your hands are in the picture, then try again.");
      if (!video.size) return cancel("This browser did not record any video. Try again, or use another browser.");
      if (video.size > MAX_VIDEO_BYTES) return cancel("That video is too large to send. Try again with a shorter sign.");
      const clip = buildClip({ packets, prompt: done.prompt, language: done.language, cameraFacing: latest.current.cameraFacing, startedAtMs: done.startedAt });
      const flags = qualityFlags(clip, packets.some(({ normalized }) => normalized.slotConflict));
      setState({ phase: "review", recorded: { prompt: done.prompt, language: done.language, video, clip, durationMs: Math.min(durationMs, MAX_CLIP_MS + 500), flags } });
    };
    done.recorder.stop();
  }, [cancel]);

  const start = useCallback((prompt: ContributePrompt, language: Language) => {
    setError(null);
    waiting.current = { prompt, language };
    setState({ phase: "countdown", secondsLeft: COUNTDOWN_S });
  }, []);

  const begin = useCallback(() => {
    const next = waiting.current;
    const source = latest.current.stream();
    waiting.current = null;
    if (!next || !source) return cancel("The camera is not ready. Start it again.");
    const found = typeof MediaRecorder === "undefined" ? undefined : TYPES.find(([type]) => MediaRecorder.isTypeSupported(type));
    if (!found) return cancel("This browser cannot record video. Try a current Chrome, Safari, Edge or Firefox.");
    try {
      const recorder = new MediaRecorder(source, { mimeType: found[0], videoBitsPerSecond: BITS_PER_SECOND });
      const { maxMs, untilPause } = clipPlan(next.prompt);
      const startedAt = performance.now();
      session.current = {
        ...next, recorder, type: found[1], startedAt, packets: [], meter: new MotionMeter(),
        segmenter: untilPause ? new SignSegmenter({ ...DEFAULT_SEGMENTER, maxMs }) : null,
      };
      // The first video frame comes a little later, and the points must count from it.
      recorder.onstart = () => {
        if (session.current?.recorder === recorder) session.current.startedAt = performance.now();
      };
      recorder.onerror = () => cancel("The video recording stopped. Try again.");
      recorder.start();
      setState({ phase: "recording", startedAt, maxMs, untilPause });
    } catch {
      cancel("This browser could not start recording. Try again.");
    }
  }, [cancel]);

  const secondsLeft = state.phase === "countdown" ? state.secondsLeft : null;
  useEffect(() => {
    if (secondsLeft === null) return;
    const timer = window.setTimeout(() => (secondsLeft > 1 ? setState({ phase: "countdown", secondsLeft: secondsLeft - 1 }) : begin()), 1000);
    return () => window.clearTimeout(timer);
  }, [begin, secondsLeft]);

  /** Ends the recording now and keeps what was signed so far. */
  const stop = useCallback(() => {
    const running = session.current;
    if (!running) return;
    // If no clear start and pause were seen, everything between the first and last hand counts.
    finish(running.segmenter?.recording ? running.segmenter.stop() ?? running.packets : running.packets);
  }, [finish]);

  const maxMs = state.phase === "recording" ? state.maxMs : null;
  useEffect(() => {
    if (maxMs === null) return;
    const timer = window.setTimeout(stop, maxMs);
    return () => window.clearTimeout(timer);
  }, [maxMs, stop]);

  const busy = state.phase === "countdown" || state.phase === "recording";
  useEffect(() => {
    if (busy && !tracking) cancel("Recording stopped because camera tracking stopped.");
  }, [busy, cancel, tracking]);

  const onPacket = useCallback((packet: TrackerPacket) => {
    const running = session.current;
    if (!running || packet.frame.timestampMs < running.startedAt) return;
    if (packet.source !== "mediapipe-live") return cancel("Only the live camera can be recorded.");
    running.packets.push(packet);
    const sign = running.segmenter?.push(packet, hasHand(packet), running.meter.update(packet.frame));
    if (sign) finish(sign);
  }, [cancel, finish]);

  return { state, error, start, stop, cancel, onPacket };
}
