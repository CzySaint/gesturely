"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CommitStateMachine,
  DEFAULT_COMMIT_TIMING,
  type CommitUpdate,
} from "./commitStateMachine";
import type { Token } from "./composer";
import { listSigns } from "./db";
import { DEMO_WORD_LENGTH, demoLetterAt } from "./demoSigns";
import { matchToPrediction, type MatchSettings, type TaughtSign } from "./fewShot";
import { LetterVoter, type VoteConfig, type VoteUpdate } from "./letterVote";
import { MotionMeter, type Motion } from "./motion";
import { MotionLetterDetector, STARTS_AS, type MotionLetter } from "./motionLetters";
import { stageAVector, type Language, type StageBSubset } from "./normalizeLandmarks";
import { isExperimental, loadOnnxPredictor, type ModelCard, type OnnxPredictor } from "./onnxPredictor";
import { UNAVAILABLE, type PredictionResult } from "./predictor";
import { logEvent } from "./eventLog";
import { describeSign, matchDescriptions, NO_SIGN, normalizeFor, wordInput, type Features } from "./recognition";
import { SignSegmenter } from "./segmenter";
import type { StageName, TrackerPacket } from "./tracking";

export type ModelState =
  | { status: "loading"; loadedBytes: number; totalBytes: number }
  | { status: "missing" }
  /** Trained but not reliable enough to run without being switched on */
  | { status: "locked" }
  | { status: "error"; message: string }
  | { status: "ready"; card: ModelCard };

const featuresOf = ({ useZ, subset }: ModelCard): Features => ({ useZ, subset: subset as StageBSubset | null });
const LOADING: ModelState = { status: "loading", loadedBytes: 0, totalBytes: 0 };
const IDLE: CommitUpdate & { votes?: VoteUpdate["votes"] } = { state: "idle", committed: null, progress: 0 };
/** A still letter typed this long before a stroke began may have been the start of it. */
const START_MS = 1500;
const STILL: Motion = { wrist: 0, energy: 0 };

export interface UseRecognizerOptions {
  stage: StageName;
  language?: Language;
  webgpu?: boolean;
  matchSettings?: MatchSettings;
  /** Compare signs with the ones taught in this browser. On by default. */
  matchTaught?: boolean;
  /** Switches on a letter model that missed its precision target, with these settings. Off by default. */
  letterVote?: VoteConfig | null;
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
  letterVote = null,
  onToken,
}: UseRecognizerOptions) {
  const [model, setModel] = useState<ModelState>(LOADING);
  const [signs, setSigns] = useState<TaughtSign[]>([]);
  const [signsRead, setSignsRead] = useState(false);
  const [result, setResult] = useState<PredictionResult>(UNAVAILABLE);
  const [commit, setCommit] = useState(IDLE);
  /** The last J or Z found by the path rules, until something else is read */
  const [drawn, setDrawn] = useState<MotionLetter | null>(null);
  const [motion, setMotion] = useState<Motion>(STILL);
  const [segment, setSegment] = useState({ recording: false, frames: 0 });

  const latest = useRef({ language, letterVote, matchSettings, matchTaught, onToken, signs, stage });
  latest.current = { language, letterVote, matchSettings, matchTaught, onToken, signs, stage };

  const predictorRef = useRef<OnnxPredictor | null>(null);
  const machineRef = useRef<CommitStateMachine | LetterVoter | null>(null);
  const strokesRef = useRef(new MotionLetterDetector());
  const typedRef = useRef({ text: "", atMs: -Infinity });
  const cardRef = useRef<ModelCard | null>(null);
  const meterRef = useRef(new MotionMeter());
  const segmenterRef = useRef(new SignSegmenter<TrackerPacket>());
  const busyRef = useRef(false);
  const peakWristRef = useRef(0);
  const demoIndexRef = useRef(-1);

  const refreshSigns = useCallback(async () => {
    setSigns(await listSigns().catch(() => []));
    setSignsRead(true);
  }, []);
  useEffect(() => {
    void refreshSigns();
  }, [refreshSigns]);

  const reset = useCallback(() => {
    machineRef.current?.reset();
    meterRef.current.reset();
    strokesRef.current.reset();
    typedRef.current = { text: "", atMs: -Infinity };
    setDrawn(null);
    segmenterRef.current.reset();
    peakWristRef.current = 0;
    demoIndexRef.current = -1;
    setResult(UNAVAILABLE);
    setCommit(IDLE);
    setMotion(STILL);
    setSegment({ recording: false, frames: 0 });
  }, []);

  // Half-finished letters and signs must not carry over into another language.
  useEffect(reset, [language, reset]);

  const experimental = letterVote !== null && stage === "letters";
  useEffect(() => {
    if (letterVote && machineRef.current instanceof LetterVoter) machineRef.current.configure(letterVote);
  }, [letterVote]);

  useEffect(() => {
    let cancelled = false;
    let loaded: OnnxPredictor | null = null;
    reset();
    setModel(LOADING);
    void loadOnnxPredictor(stage, {
      webgpu,
      experimental,
      onProgress: (loadedBytes, totalBytes) => {
        if (!cancelled) setModel({ status: "loading", loadedBytes, totalBytes });
      },
    }).then((load) => {
      if (load.status !== "ready") {
        if (!cancelled) setModel(load);
        if (!cancelled && load.status === "error") logEvent("model", load.message, "error");
        if (!cancelled && load.status === "missing") logEvent("model", `No trained model for ${stage === "letters" ? "letters" : "signs"}`);
        if (!cancelled && load.status === "locked") logEvent("model", "The letter model is experimental and switched off");
        return;
      }
      if (cancelled) return void load.predictor.dispose();
      loaded = load.predictor;
      predictorRef.current = load.predictor;
      cardRef.current = load.card;
      const { letterVote } = latest.current;
      machineRef.current =
        letterVote && stage === "letters" && isExperimental(stage)
          ? new LetterVoter(letterVote)
          : new CommitStateMachine({ ...DEFAULT_COMMIT_TIMING, threshold: load.card.threshold });
      setModel({ status: "ready", card: load.card });
      logEvent("model", `Model ${load.card.modelVersion} loaded`);
    });
    return () => {
      cancelled = true;
      predictorRef.current = null;
      machineRef.current = null;
      cardRef.current = null;
      void loaded?.dispose().catch(() => {});
    };
  }, [reset, stage, webgpu, experimental]);

  const fail = useCallback((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    logEvent("model", message, "error");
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
        if (update.committed) {
          typedRef.current = { text: update.committed, atMs: frame.timestampMs };
          setDrawn(null);
          logEvent("model", "A letter was added");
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

  /** J and Z, by rule. Only next to the experimental letters, which cannot read them. */
  const pushStroke = useCallback(({ frame, normalized }: TrackerPacket) => {
    const voter = machineRef.current;
    if (!(voter instanceof LetterVoter)) return;
    const found = strokesRef.current.push(frame, normalized.primaryHandedness);
    if (!found) return;
    const start = STARTS_AS[found.letter];
    const typed = typedRef.current;
    const early = typed.text === start && typed.atMs > found.startedMs - START_MS;
    typedRef.current = { text: found.letter, atMs: frame.timestampMs };
    voter.hold(start, frame.timestampMs);
    setDrawn(found.letter);
    logEvent("model", "A J or Z was added by the path rules, not by the model");
    latest.current.onToken?.({ kind: "letter", text: found.letter, candidates: [], ...(early && { replaces: start }) });
  }, []);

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
        logEvent("model", text ? `A sign was added, from ${match.gloss ? "your taught signs" : "the trained model"}` : "A movement ended, and no sign was recognized");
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
      if (latest.current.stage === "letters") {
        if (latest.current.language === "asl") pushStroke(packet);
        return void pushLetter(packet, moved.wrist);
      }

      const segmenter = segmenterRef.current;
      const finished = segmenter.push(packet, packet.normalized.handCount > 0, moved);
      setSegment({ recording: segmenter.recording, frames: segmenter.length });
      if (finished?.length) void recognizeSegment(finished);
    },
    [pushLetter, pushStroke, recognizeSegment]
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
    model, signs, signsRead, refreshSigns, result, commit, drawn, motion, segment,
    /** Settings of the experimental letters while they are running */
    vote: model.status === "ready" && experimental && isExperimental(stage) ? letterVote : null,
    push, reset, describe, startSegment, stopSegment,
  };
}

export type Recognizer = ReturnType<typeof useRecognizer>;
