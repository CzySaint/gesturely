"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { demoPacket } from "./demoSigns";
import { clearCanvas, drawFrame } from "./drawing";
import { logEvent } from "./eventLog";
import { LandmarkerClient } from "./landmarkerClient";
import { normalizeFrame } from "./normalizeLandmarks";
import { EMPTY_TELEMETRY, type StageName, type TrackerPacket, type TrackerTelemetry } from "./tracking";
import { onVideoFrames } from "./videoFrames";

export type TrackerMode = "live" | "demo";

/**
 * demo: scripted frames. idle: live mode, camera off. loading: camera on, tracker not
 * ready. tracking: real MediaPipe frames. failed: tracking broke for good.
 * Only "demo" and "tracking" produce packets.
 */
export type TrackingState = "demo" | "idle" | "loading" | "tracking" | "failed";

const DEMO_FRAME_MS = 50;
const TELEMETRY_MS = 500;

export interface UseGestureTrackerOptions {
  facingMode?: "environment" | "user";
  /** Draw the skeleton flipped, to match a mirrored selfie view */
  mirrored?: boolean;
  initialMode?: TrackerMode;
  stage?: StageName;
  /** Shrink camera frames to this width before tracking. Leave out for full size. */
  maxWidth?: number;
  onPacket?: (packet: TrackerPacket) => void;
}

export function useGestureTracker({
  facingMode = "user",
  mirrored = false,
  initialMode = "live",
  stage = "letters",
  maxWidth,
  onPacket,
}: UseGestureTrackerOptions = {}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  /** Increases on every start or stop, so a slow permission prompt cannot revive a stopped camera */
  const cameraRequestRef = useRef(0);
  const latest = useRef({ onPacket, mirrored, maxWidth });
  latest.current = { onPacket, mirrored, maxWidth };

  const [mode, setMode] = useState<TrackerMode>(initialMode);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraFacing, setCameraFacing] = useState(facingMode);
  const [trackerStatus, setTrackerStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [packet, setPacket] = useState<TrackerPacket | null>(null);
  const [telemetry, setTelemetry] = useState<TrackerTelemetry>(EMPTY_TELEMETRY);

  const trackingState: TrackingState =
    mode === "demo"
      ? "demo"
      : !cameraActive
        ? "idle"
        : trackerStatus === "ready"
          ? "tracking"
          : trackerStatus;

  const stopCamera = useCallback(() => {
    cameraRequestRef.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  const startCamera = useCallback(
    async (facing: "environment" | "user" = facingMode): Promise<boolean> => {
      stopCamera();
      const request = cameraRequestRef.current;
      const video = videoRef.current;
      setMode("live");
      setCameraError(null);
      if (!navigator.mediaDevices?.getUserMedia || !video) {
        setCameraError("This browser cannot open the camera. Cameras need HTTPS or localhost.");
        return false;
      }
      setCameraStarting(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });
        if (request !== cameraRequestRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return false;
        }
        streamRef.current = stream;
        video.srcObject = stream;
        await video.play();
        // The camera can disappear later: unplugged, or taken by another app.
        stream.getVideoTracks()[0]?.addEventListener("ended", () => {
          if (streamRef.current !== stream) return;
          stopCamera();
          setCameraError("The camera was disconnected.");
        });
        setCameraFacing(facing);
        setCameraStarting(false);
        setCameraActive(true);
        return true;
      } catch {
        if (request !== cameraRequestRef.current) return false;
        stopCamera();
        setCameraError("The camera is blocked or unavailable. Allow camera access and try again.");
        return false;
      }
    },
    [facingMode, stopCamera]
  );

  useEffect(() => stopCamera, [stopCamera]);

  const switchMode = useCallback(
    (next: TrackerMode) => {
      if (next === "demo") stopCamera();
      setCameraError(null);
      setMode(next);
    },
    [stopCamera]
  );

  // Real tracking: one worker per camera session and stage.
  useEffect(() => {
    if (mode !== "live" || !cameraActive) return;
    const video = videoRef.current;
    if (!video) return;

    let stats: TrackerTelemetry = { ...EMPTY_TELEMETRY };
    let cameraFrames = 0;
    let processedInWindow = 0;
    let windowStart = performance.now();
    /** A camera frame arrived while the tracker was busy */
    let waiting = false;
    setTrackerStatus("loading");
    setTelemetry(stats);

    const client = new LandmarkerClient(stage, {
      onReady: (delegate) => {
        stats = { ...stats, delegate };
        setTrackerStatus("ready");
      },
      onProgress: (loadedBytes, totalBytes) => {
        stats = { ...stats, loadedBytes, totalBytes };
      },
      onRestart: (reason) => {
        stats = { ...stats, delegate: null, restarts: stats.restarts + 1, lastRestartReason: reason };
        logEvent("tracking", `Tracker restarted: ${reason}`);
        setTrackerStatus("loading");
      },
      onFailed: (reason) => {
        stats = { ...stats, delegate: null, lastRestartReason: reason };
        logEvent("tracking", `Tracker stopped: ${reason}`);
        setTrackerStatus("failed");
        setCameraError("Hand tracking could not run. No signs are being detected.");
      },
      onFrame: (tracked, detectMs) => {
        stats = { ...stats, detectMs, inputSize: `${tracked.width}x${tracked.height}`, processedFrames: stats.processedFrames + 1 };
        processedInWindow += 1;
        const frame = { ...tracked, timestampMs: performance.now() };
        const next: TrackerPacket = {
          source: "mediapipe-live",
          frame,
          normalized: normalizeFrame(frame),
          demoLetter: null,
        };
        if (canvasRef.current) {
          drawFrame(canvasRef.current, frame, { mirrored: latest.current.mirrored });
        }
        setPacket(next);
        latest.current.onPacket?.(next);
        // Start on the frame that is already here instead of waiting for the next one.
        if (waiting) {
          waiting = false;
          stats = { ...stats, droppedFrames: stats.droppedFrames - 1 };
          void client.send(video, latest.current.maxWidth);
        }
      },
    });

    const stopFrames = onVideoFrames(video, () => {
      cameraFrames += 1;
      if (client.idle) {
        waiting = false;
        void client.send(video, latest.current.maxWidth);
      } else if (stats.delegate) {
        waiting = true;
        stats = { ...stats, droppedFrames: stats.droppedFrames + 1 };
      }
    });

    // Phones pause the video when the app goes to the background.
    const resume = () => {
      if (!document.hidden && video.paused) void video.play().catch(() => {});
    };
    document.addEventListener("visibilitychange", resume);
    // Some browsers also pause it while the page is visible, such as during a phone call.
    video.addEventListener("pause", resume);

    const timer = window.setInterval(() => {
      const now = performance.now();
      const perSecond = 1000 / (now - windowStart);
      stats = {
        ...stats,
        fps: stats.delegate ? processedInWindow * perSecond : null,
        cameraFps: cameraFrames * perSecond,
      };
      cameraFrames = 0;
      processedInWindow = 0;
      windowStart = now;
      setTelemetry(stats);
    }, TELEMETRY_MS);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      video.removeEventListener("pause", resume);
      stopFrames();
      client.dispose();
    };
  }, [cameraActive, mode, stage]);

  // Demo mode: scripted, clearly tagged frames.
  useEffect(() => {
    if (mode !== "demo") return;
    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      const next = demoPacket(performance.now() - startedAt);
      if (canvasRef.current) drawFrame(canvasRef.current, next.frame);
      setPacket(next);
      latest.current.onPacket?.(next);
    }, DEMO_FRAME_MS);
    return () => window.clearInterval(timer);
  }, [mode]);

  // Never leave an old skeleton or reading on screen when nothing is being tracked.
  const producing = trackingState === "demo" || trackingState === "tracking";
  useEffect(() => {
    if (producing) return;
    clearCanvas(canvasRef.current);
    setPacket(null);
  }, [producing]);
  useEffect(() => {
    if (!cameraActive) setTelemetry(EMPTY_TELEMETRY);
  }, [cameraActive]);

  return {
    videoRef,
    canvasRef,
    mode,
    setMode: switchMode,
    trackingState,
    cameraActive,
    cameraStarting,
    cameraError,
    cameraFacing,
    packet,
    telemetry,
    startCamera,
    stopCamera,
  };
}
