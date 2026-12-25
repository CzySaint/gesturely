# Assistant Log — Gesturely

## 2026-12-17 — Initial Website Scaffolding & Core Architecture
- **Project Setup**: Configured Next.js (App Router, React 19, TypeScript, Tailwind CSS v4) in `/Users/alexander/Desktop/Gesturly` with `name: "gesturely"` in `package.json`.
- **Core Dependencies**: Added `@mediapipe/tasks-vision`, `qrcode.react`, `lucide-react`, `@xyflow/react`, `three`, and `@types/three`.
- **Shared Tracking & Telemetry Modules**:
  - `lib/normalizeLandmarks.ts`: Wrist-origin translation (`landmark[0]`) divided by Euclidean palm length (`landmark[0] -> landmark[9]`) outputting 63 floats/hand (`126` for 2 hands + `12` reserved BLE motion-glove slots = `138` total).
  - `lib/handTracking.ts`: Lazy-loaded MediaPipe `HandLandmarker` (`float16`, `VIDEO` mode, up to 2 hands) with GPU→CPU fallback and high-contrast 21-point canvas skeleton renderer.
  - `lib/demoSigns.ts`: Synthetic 21-point landmark generator, BLE glove simulator, and local heuristic sign classifier for zero-backend interactivity.
  - `lib/wsClient.ts`: Graceful WebSocket client (`NEXT_PUBLIC_WS_URL`) with automatic local Demo/Simulation fallback and a 10-frame `StabilityGate`.
  - `lib/useGestureTracker.ts` & `lib/useSpeech.ts`: Shared camera/simulation loop hook, `speechSynthesis`, and Screen Wake Lock helper.
- **UI & Routes**:
  - Built shared dark sci-fi layout (`zinc-950`, `cyan-400`, `Space Grotesk` + `JetBrains Mono`), responsive `TopNav` (hidden on `/live` mobile), `ModeToggle`, and `SpeechToSignReply`.
  - Implemented all 7 routes: `/`, `/live`, `/demo-hub`, `/simulate-glasses`, `/system-flow`, `/record`, and `/workspace`.
- **Docs**: Added `.env.example` and `README.md`.
- **Verification**: Verified `npx tsc --noEmit`, `npm run lint`, and `npm run build` (Next.js 15.5.31, 10/10 static pages generated cleanly).
