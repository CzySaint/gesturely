"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CommitStateMachine,
  DEFAULT_COMMIT_TIMING,
  type CommitState,
  type CommitUpdate,
} from "./commitStateMachine";
import type { Token } from "./composer";
import { listSigns } from "./db";
import { DEMO_WORD_LENGTH, demoLetterAt } from "./demoSigns";
import { matchToPrediction, type MatchSettings, type TaughtSign } from "./fewShot";
import { MotionMeter, type Motion } from "./motion";
import { stageAVector, type Language, type StageBSubset } from "./normalizeLandmarks";
import { loadOnnxPredictor, type ModelCard, type OnnxPredictor } from "./onnxPredictor";
import { UNAVAILABLE, type PredictionResult } from "./predictor";
import { logEvent } from "./eventLog";
import { describeSign, matchDescriptions, NO_SIGN, normalizeFor, wordInput, type Features } from "./recognition";
import { SignSegmenter } from "./segmenter";
import type { StageName, TrackerPacket } from "./tracking";

export type ModelState =
  | { status: "loading"; loadedBytes: number; totalBytes: number }
  | { status: "missing" }
  | { status: "error"; message: string }
  | { status: "ready"; card: ModelCard };

export interface CommitTransition {
  timestampMs: number;
  state: CommitState;
  label: string | null;
}

const featuresOf = ({ useZ, subset }: ModelCard): Features => ({ useZ, subset: subset as StageBSubset | null });
const LOADING: ModelState = { status: "loading", loadedBytes: 0, totalBytes: 0 };
const IDLE: CommitUpdate = { state: "idle", committed: null, progress: 0 };
const STILL: Motion = { wrist: 0, energy: 0 };
const MAX_TRANSITIONS = 12;

export interface UseRecognizerOptions {
  stage: StageName;
  language?: Language;
  webgpu?: boolean;
  matchSettings?: MatchSettings;
  /** Compare signs with the ones taught in this browser. On by default. */
  matchTaught?: boolean;
  /** A letter or sign was recognized. In demo mode, the next scripted letter. */
  onToken?: (token: Token) => void;
}

/**
 * Turns tracker packets into letters and signs: loads the trained model if there is one,
 * and matches signs taught in this browser. It never invents a result when there is none.
 */
export function useRecognizer({
  stage,
  language = "asl",
  webgpu = false,
  matchSettings,
  matchTaught = true,
  onToken,
}: UseRecognizerOptions) {
  const [model, setModel] = useState<ModelState>(LOADING);
  const [signs, setSigns] = useState<TaughtSign[]>([]);
  const [result, setResult] = useState<PredictionResult>(UNAVAILABLE);
  const [commit, setCommit] = useState<CommitUpdate>(IDLE);
  const [transitions, setTransitions] = useState<CommitTransition[]>([]);
  const [motion, setMotion] = useState<Motion>(STILL);
  const [segment, setSegment] = useState({ recording: false, frames: 0 });

  const latest = useRef({ language, matchSettings, matchTaught, onToken, signs, stage });
  latest.current = { language, matchSettings, matchTaught, onToken, signs, stage };

  const predictorRef = useRef<OnnxPredictor | null>(null);
  const machineRef = useRef<CommitStateMachine | null>(null);
  const cardRef = useRef<ModelCard | null>(null);
  const meterRef = useRef(new MotionMeter());
  const segmenterRef = useRef(new SignSegmenter<TrackerPacket>());
  const busyRef = useRef(false);
  const peakWristRef = useRef(0);
  const lastStateRef = useRef<CommitState>("idle");
  const demoIndexRef = useRef(-1);

  const refreshSigns = useCallback(async () => {
    setSigns(await listSigns().catch(() => []));
  }, []);
  useEffect(() => {
    void refreshSigns();
  }, [refreshSigns]);

  const reset = useCallback(() => {
    machineRef.current?.reset();
    meterRef.current.reset();
    segmenterRef.current.reset();
    peakWristRef.current = 0;
    lastStateRef.current = "idle";
    demoIndexRef.current = -1;
    setResult(UNAVAILABLE);
    setCommit(IDLE);
    setTransitions([]);
    setMotion(STILL);
    setSegment({ recording: false, frames: 0 });
  }, []);

  // Half-finished letters and signs must not carry over into another language.
  useEffect(reset, [language, reset]);

  useEffect(() => {
    let cancelled = false;
    let loaded: OnnxPredictor | null = null;
    reset();
    setModel(LOADING);
    void loadOnnxPredictor(stage, {
      webgpu,
      onProgress: (loadedBytes, totalBytes) => {
        if (!cancelled) setModel({ status: "loading", loadedBytes, totalBytes });
      },
    }).then((load) => {
      if (load.status !== "ready") {
        if (!cancelled) setModel(load);
        if (!cancelled && load.status === "error") logEvent("model", load.message);
        return;
      }
      if (cancelled) return void load.predictor.dispose();
      loaded = load.predictor;
      predictorRef.current = load.predictor;
      cardRef.current = load.card;
      machineRef.current = new CommitStateMachine({
        ...DEFAULT_COMMIT_TIMING,
        threshold: load.card.threshold,
      });
      setModel({ status: "ready", card: load.card });
    });
    return () => {
      cancelled = true;
      predictorRef.current = null;
      machineRef.current = null;
      cardRef.current = null;
      void loaded?.dispose().catch(() => {});
    };
  }, [reset, stage, webgpu]);

  const fail = useCallback((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    logEvent("model", message);
    setModel({ status: "error", message });
    setResult(UNAVAILABLE);
  }, []);

  const pushLetter = useCallback(
    async (packet: TrackerPacket, wristSpeed: number) => {
      const { normalized, frame } = packet;
      const { language } = latest.current;
      const [predictor, machine, card] = [predictorRef.current, machineRef.current, cardRef.current];
      // Keep the fastest movement of any skipped frame: it may be a double-letter bounce.
      peakWristRef.current = Math.max(peakWristRef.current, wristSpeed);
      if (!predictor || !machine || !card || busyRef.current) return;
      busyRef.current = true;
      const speed = peakWristRef.current;
      peakWristRef.current = 0;
      try {
        const next =
          normalized.handCount > 0
            ? await predictor.predict(
                { frames: [stageAVector(normalizeFor(packet, featuresOf(card)))], shape: [1, 21, 3], language },
                { withEmbedding: true }
              )
            : { ...UNAVAILABLE, source: "onnx-local" as const, modelVersion: predictor.modelVersion };
        // The model or language changed while this letter was being read.
        if (predictor !== predictorRef.current || language !== latest.current.language) return;
        const top = next.candidates[0];
        const label = top && top.gloss !== NO_SIGN ? top.gloss : null;
        const update = machine.update({
          label,
          confidence: top?.confidence ?? 0,
          wristSpeed: speed,
          timestampMs: frame.timestampMs,
        });
        setResult(next);
        setCommit(update);
        if (update.state !== lastStateRef.current) {
          lastStateRef.current = update.state;
          const transition = { timestampMs: frame.timestampMs, state: update.state, label };
          setTransitions((previous) => [transition, ...previous].slice(0, MAX_TRANSITIONS));
        }
        if (update.committed) {
          latest.current.onToken?.({ kind: "letter", text: update.committed, candidates: next.candidates });
        }
      } catch (error) {
        // An error from a model that was just switched off says nothing about the new one.
        if (predictor === predictorRef.current) fail(error);
      } finally {
        busyRef.current = false;
      }
    },
    [fail]
  );

  const recognizeSegment = useCallback(
    async (packets: TrackerPacket[]) => {
      const { language, matchSettings, matchTaught, signs } = latest.current;
      const startedAt = performance.now();
      const predictor = predictorRef.current;
      try {
        const card = cardRef.current;
        const predicted =
          predictor && card
            ? await predictor.predict(wordInput(packets, language, featuresOf(card)), { withEmbedding: true })
            : null;
        if (predictor !== predictorRef.current || language !== latest.current.language) return;
        const { match, vector } = matchDescriptions(
          describeSign(packets, predicted),
          matchTaught ? signs : [],
          language,
          matchSettings
        );
        const top = predicted?.candidates[0];
        const modelIsSure = top && top.gloss !== NO_SIGN && top.confidence >= (cardRef.current?.threshold ?? 1);
        // A sign the user taught on purpose wins over the general model.
        const next =
          match.gloss || !predicted?.candidates.length
            ? matchToPrediction(match, vector, performance.now() - startedAt)
            : predicted;
        setResult(next);
        const text = match.gloss ?? (modelIsSure ? top.gloss : null);
        if (text) latest.current.onToken?.({ kind: "word", text, candidates: next.candidates });
      } catch (error) {
        if (predictor === predictorRef.current) fail(error);
      }
    },
    [fail]
  );

  const push = useCallback(
    (packet: TrackerPacket) => {
      if (packet.source !== "mediapipe-live") {
        const { letter, index } = demoLetterAt(packet.frame.timestampMs);
        if (index !== demoIndexRef.current) {
          if (index > demoIndexRef.current && index % DEMO_WORD_LENGTH === 0) {
            latest.current.onToken?.({ kind: "space" });
          }
          demoIndexRef.current = index;
          latest.current.onToken?.({ kind: "letter", text: letter, candidates: [] });
        }
        return;
      }
      const moved = meterRef.current.update(packet.frame);
      setMotion(moved);
      if (latest.current.stage === "letters") return void pushLetter(packet, moved.wrist);

      const segmenter = segmenterRef.current;
      const finished = segmenter.push(packet, packet.normalized.handCount > 0, moved);
      setSegment({ recording: segmenter.recording, frames: segmenter.length });
      if (finished?.length) void recognizeSegment(finished);
    },
    [pushLetter, recognizeSegment]
  );

  /** Describes a recording for teaching, with the word model if there is one. */
  const describe = useCallback(async (packets: TrackerPacket[]) => {
    const predictor = latest.current.stage === "words" ? predictorRef.current : null;
    const card = cardRef.current;
    const predicted =
      predictor && card
        ? await predictor.predict(wordInput(packets, latest.current.language, featuresOf(card)), { withEmbedding: true })
        : null;
    return describeSign(packets, predicted)[0];
  }, []);

  /** Manual override for word segmentation. */
  const startSegment = useCallback(() => {
    segmenterRef.current.start();
    setSegment({ recording: true, frames: 0 });
  }, []);
  const stopSegment = useCallback(() => {
    const finished = segmenterRef.current.stop();
    setSegment({ recording: false, frames: 0 });
    if (finished?.length) void recognizeSegment(finished);
  }, [recognizeSegment]);

  return {
    model, signs, refreshSigns, result, commit, transitions, motion, segment,
    push, reset, describe, startSegment, stopSegment,
  };
}
