"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { drawHandSkeleton, getHandLandmarker } from "./handTracking";
import type { GloveTelemetry, LandmarkPoint } from "./normalizeLandmarks";
import {
  GesturelyWsClient,
  type ConnectionMode,
  type InferencePacket,
  type TransportStatus,
} from "./wsClient";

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
  const [packet, setPacket] = useState<InferencePacket | null>(null);
  const [fps, setFps] = useState(0);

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
            setCameraError(
              "MediaPipe model offline/unavailable — camera running with Demo overlay fallback."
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

  // Real-time detection & simulation loop (~20-30 FPS throttled for smooth UI)
  useEffect(() => {
    let rafId = 0;
    let lastProcessMs = 0;
    let lastVideoTime = -1;
    let frameCounter = 0;
    let fpsWindowStart = performance.now();
    let landmarkerInstance: Awaited<ReturnType<typeof getHandLandmarker>> | null = null;

    if (cameraActive && modelReady) {
      getHandLandmarker()
        .then((inst) => {
          landmarkerInstance = inst;
        })
        .catch(() => {
          landmarkerInstance = null;
        });
    }

    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);

      const minIntervalMs = mode === "demo" ? 50 : 33; // 20 FPS demo, up to 30 FPS live
      if (nowMs - lastProcessMs < minIntervalMs) return;
      lastProcessMs = nowMs;

      const client = clientRef.current;
      if (!client) return;

      let detectedHands: LandmarkPoint[][] = [];
      const video = videoRef.current;

      if (
        mode === "live" &&
        cameraActive &&
        video &&
        video.readyState >= 2 &&
        landmarkerInstance
      ) {
        if (video.currentTime !== lastVideoTime) {
          lastVideoTime = video.currentTime;
          try {
            const res = landmarkerInstance.detectForVideo(video, nowMs);
            if (res.landmarks?.length) {
              detectedHands = res.landmarks.map((hand) =>
                hand.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z }))
              );
            }
          } catch {
            // Skip transient frame error
          }
        }
      } else if (!autoDemoLoop && mode === "demo") {
        return;
      }

      const nextPacket = client.processFrame(detectedHands, {
        useSimulationIfEmpty: mode === "demo" || !cameraActive || !modelReady,
        forcedDemoLetter: forcedLetterRef.current,
        gloveOverride: gloveOverrideRef.current,
        timeSec: nowMs / 1000,
      });

      // Draw skeleton onto overlay canvas if mounted
      const canvas = canvasRef.current;
      if (canvas) {
        const targetW = video && video.videoWidth > 0 ? video.videoWidth : 640;
        const targetH = video && video.videoHeight > 0 ? video.videoHeight : 480;
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          drawHandSkeleton(ctx, nextPacket.hands, canvas.width, canvas.height, {
            mirrored: mirroredRef.current && mode === "live" && cameraActive,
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
    return () => window.cancelAnimationFrame(rafId);
  }, [autoDemoLoop, cameraActive, mode, modelReady]);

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
    packet,
    fps,
    setMode,
    startCamera,
    stopCamera,
    resetGate,
  };
}
