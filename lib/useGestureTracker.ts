"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { drawHandSkeleton, getHandLandmarker } from "./handTracking";
import type { GloveTelemetry, HandObservation } from "./normalizeLandmarks";
import {
  GesturelyWsClient,
  type ConnectionMode,
  type InferencePacket,
  type TransportStatus,
} from "./wsClient";

/**
 * demo: scripted frames. idle: live mode, camera off. loading: camera on, model not
 * ready. tracking: real MediaPipe frames. failed: model or detection broke.
 * Only "demo" and "tracking" produce frames.
 */
export type TrackingState = "demo" | "idle" | "loading" | "tracking" | "failed";

/** Consecutive detectForVideo errors before tracking is reported as failed */
const MAX_DETECT_ERRORS = 30;

export interface UseGestureTrackerOptions {
  facingMode?: "environment" | "user";
  mirrored?: boolean;
  initialMode?: ConnectionMode;
  autoDemoLoop?: boolean;
  forcedDemoLetter?: string;
  gloveOverride?: GloveTelemetry;
  onPacket?: (packet: InferencePacket) => void;
}

export function useGestureTracker(options: UseGestureTrackerOptions = {}) {
  const {
    facingMode = "user",
    mirrored = false,
    initialMode = "demo",
    autoDemoLoop = true,
    forcedDemoLetter,
    gloveOverride,
    onPacket,
  } = options;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const clientRef = useRef<GesturelyWsClient | null>(null);
  const onPacketRef = useRef(onPacket);
  onPacketRef.current = onPacket;

  const forcedLetterRef = useRef(forcedDemoLetter);
  forcedLetterRef.current = forcedDemoLetter;

  const gloveOverrideRef = useRef(gloveOverride);
  gloveOverrideRef.current = gloveOverride;

  const mirroredRef = useRef(mirrored);
  mirroredRef.current = mirrored;

  const [mode, setModeState] = useState<ConnectionMode>(initialMode);
  const [status, setStatus] = useState<TransportStatus>(initialMode === "demo" ? "demo" : "demo");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [modelFailed, setModelFailed] = useState(false);
  const [packet, setPacket] = useState<InferencePacket | null>(null);
  const [fps, setFps] = useState(0);

  const trackingState: TrackingState =
    mode === "demo"
      ? "demo"
      : !cameraActive
        ? "idle"
        : modelFailed
          ? "failed"
          : modelReady
            ? "tracking"
            : "loading";

  // Initialize WS / Simulation client once
  useEffect(() => {
    const client = new GesturelyWsClient({
      initialMode,
      onStatusChange: (nextStatus, nextMode) => {
        setStatus(nextStatus);
        setModeState(nextMode);
      },
    });
    clientRef.current = client;
    if (initialMode === "live" && client.hasBackendUrl()) {
      client.connect();
    }

    return () => {
      client.disconnect();
    };
  }, [initialMode]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  const setMode = useCallback(
    (nextMode: ConnectionMode) => {
      setModeState(nextMode);
      clientRef.current?.setMode(nextMode);
      if (nextMode === "demo") {
        setCameraError(null);
      }
    },
    []
  );

  const startCamera = useCallback(
    async (overrideFacing?: "environment" | "user") => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setCameraError("Camera API unavailable in this browser. Using Demo Mode.");
        setMode("demo");
        return false;
      }

      setCameraStarting(true);
      setCameraError(null);
      setModelFailed(false);
      stopCamera();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: overrideFacing ?? facingMode },
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        setCameraActive(true);
        setMode("live");

        // Preload MediaPipe HandLandmarker in background
        getHandLandmarker()
          .then(() => setModelReady(true))
          .catch(() => {
            setModelReady(false);
            setModelFailed(true);
            setCameraError(
              "Hand tracking model could not load. The camera is on, but no signs are being detected."
            );
          });

        setCameraStarting(false);
        return true;
      } catch {
        setCameraStarting(false);
        setCameraActive(false);
        setCameraError(
          "Camera permission denied or unavailable. Running in Demo Simulation Mode."
        );
        setMode("demo");
        return false;
      }
    },
    [facingMode, setMode, stopCamera]
  );

  // Clean up camera on unmount
  useEffect(() => stopCamera, [stopCamera]);

  // Detection / demo loop (~20-30 FPS throttled for smooth UI)
  useEffect(() => {
    const producesFrames = trackingState === "demo" || trackingState === "tracking";
    if (!producesFrames) {
      // Camera off, loading or failed: show nothing instead of simulating.
      const canvas = canvasRef.current;
      canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
      setFps(0);
      setPacket(clientRef.current?.createIdlePacket() ?? null);
      return;
    }

    let rafId = 0;
    let lastProcessMs = 0;
    let hasNewVideoFrame = false;
    let videoFrameCallbackId = 0;
    let detectErrors = 0;
    let frameCounter = 0;
    let fpsWindowStart = performance.now();
    let landmarkerInstance: Awaited<ReturnType<typeof getHandLandmarker>> | null = null;

    if (trackingState === "tracking") {
      getHandLandmarker()
        .then((inst) => {
          landmarkerInstance = inst;
        })
        .catch(() => setModelFailed(true));
    }

    // video.currentTime cannot detect repeats: on a camera stream it advances on every
    // read even when no new frame arrived. This callback fires once per real frame.
    const video = videoRef.current;
    const onVideoFrame = () => {
      hasNewVideoFrame = true;
      videoFrameCallbackId = video?.requestVideoFrameCallback(onVideoFrame) ?? 0;
    };
    if (trackingState === "tracking") {
      videoFrameCallbackId = video?.requestVideoFrameCallback(onVideoFrame) ?? 0;
    }

    /** Returns null when there is no new frame to report. */
    const trackVideoFrame = (client: GesturelyWsClient, nowMs: number): InferencePacket | null => {
      if (!landmarkerInstance || !video || video.readyState < 2 || !video.videoWidth) return null;

      // The camera is often slower than this loop. A repeated video frame is skipped,
      // not reported as "no hands", so it cannot write zeros or weaken the stability gate.
      if (!hasNewVideoFrame) return null;
      hasNewVideoFrame = false;

      const width = video.videoWidth;
      const height = video.videoHeight;
      const timestampMs = Date.now();
      const startedAt = performance.now();
      let detections: HandObservation[];
      try {
        const res = landmarkerInstance.detectForVideo(video, nowMs);
        detections = res.landmarks.map((hand, i) => ({
          landmarks: hand.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z })),
          handedness: res.handedness[i][0].categoryName === "Left" ? "Left" : "Right",
          score: res.handedness[i][0].score,
        }));
        detectErrors = 0;
      } catch {
        detectErrors += 1;
        if (detectErrors >= MAX_DETECT_ERRORS) {
          setModelFailed(true);
          setCameraError("Hand tracking stopped working. Restart the camera to try again.");
        }
        return null;
      }

      return client.processTrackedFrame(
        detections,
        { width, height, timestampMs },
        { glove: gloveOverrideRef.current, detectMs: performance.now() - startedAt }
      );
    };

    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);

      const minIntervalMs = trackingState === "demo" ? 50 : 33; // 20 FPS demo, up to 30 FPS live
      if (nowMs - lastProcessMs < minIntervalMs) return;
      lastProcessMs = nowMs;

      const client = clientRef.current;
      if (!client) return;

      let nextPacket: InferencePacket | null;
      if (trackingState === "tracking") {
        nextPacket = trackVideoFrame(client, nowMs);
      } else {
        nextPacket = autoDemoLoop
          ? client.processDemoFrame({
              forcedDemoLetter: forcedLetterRef.current,
              timeSec: nowMs / 1000,
            })
          : null;
      }
      if (!nextPacket) return;

      // Draw skeleton onto overlay canvas if mounted
      const canvas = canvasRef.current;
      if (canvas) {
        const { width, height } = nextPacket.normalized;
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          drawHandSkeleton(ctx, nextPacket.hands, canvas.width, canvas.height, {
            mirrored: mirroredRef.current && trackingState === "tracking",
          });
        }
      }

      frameCounter += 1;
      if (nowMs - fpsWindowStart >= 500) {
        const measuredFps = Math.round((frameCounter * 1000) / (nowMs - fpsWindowStart));
        setFps(measuredFps);
        frameCounter = 0;
        fpsWindowStart = nowMs;
      }

      setPacket(nextPacket);
      onPacketRef.current?.(nextPacket);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (videoFrameCallbackId) video?.cancelVideoFrameCallback(videoFrameCallbackId);
    };
  }, [autoDemoLoop, trackingState]);

  const resetGate = useCallback(() => {
    clientRef.current?.resetGate();
  }, []);

  return {
    videoRef,
    canvasRef,
    mode,
    status,
    cameraActive,
    cameraStarting,
    cameraError,
    modelReady,
    trackingState,
    packet,
    fps,
    setMode,
    startCamera,
    stopCamera,
    resetGate,
  };
}
