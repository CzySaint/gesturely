# Gesturely

**Gesturely** is a software-first American Sign Language (ASL) translation prototype, with a Kenyan Sign Language (KSL) pack and custom-sign mode planned, designed for eye-level communication between Deaf children, parents, and friends.

## Features

- **21-Point Hand Tracking (`lib/handTracking.ts`)**: Browser-based MediaPipe `HandLandmarker` (`float16`, `VIDEO` mode, up to 2 hands) with real-time skeleton rendering.
- **Scale & Position Normalization (`lib/normalizeLandmarks.ts`)**: Translates landmarks to wrist origin (`landmark[0]`) and divides by Euclidean palm length (`landmark[0] -> landmark[9]`), after correcting x and z for the frame's aspect ratio, producing **63 floats per hand** in fixed `[Right, Left]` slots (`126` total). `glove12` is `null` unless real glove hardware is connected. The settings live in `config/landmark-config.json` and are shared with `ml/normalize.py`; run `python3 ml/parity_test.py` after changing either normalizer.
- **Graceful WebSocket & Demo Simulation (`lib/wsClient.ts`)**: Connects to `NEXT_PUBLIC_WS_URL` when available and otherwise predicts locally (with a 10-frame stability gate). Simulated frames appear only in Demo mode and are tagged `source: "demo-synthetic"`.
- **Bidirectional Communication**: Includes Sign-to-Speech (`speechSynthesis`) and a Speech-to-Sign reply demo (`SpeechRecognition` + text fallback).

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Landing & 3-layer architecture overview (Software Core, Parent AR Glasses, Child Motion Glove + Fashion Wristband) and route directory. |
| `/live` | Mobile rear-camera translator (`640×480 @ 30 FPS`, Wake Lock API, skeleton canvas, word buffer, `Space` / `Clear` / `Speak`, Live/Demo toggle, Speech-to-Sign reply). |
| `/demo-hub` | Judge QR station generating a scannable `QRCodeSVG` to `/live?session=judge-demo`, copyable URL, mode status, and 3-step guide. |
| `/simulate-glasses` | Glasses POV simulator with eyewear vignette, `translate3d` hand-anchored `/hud` pill, Camera vs Motion Glove Fusion panel (5 flex bars + Three.js 3D wrist orientation), and 45° Optical Combiner Mode (`#000000` + `scaleX(-1)`). |
| `/system-flow` | Interactive 5-node pipeline X-ray (`@xyflow/react`) tracing Capture → Normalization → Cloud ML & PostgreSQL → 10-Frame Stability Gate → Dual Output. |
| `/record` | Alphabet Dataset Studio (`A–Z`), Spacebar 3-second countdown, 50-frame normalized burst capture, skeleton animation replay, and JSON export with raw landmarks, frame size, handedness, `source` (`mediapipe-live` or `demo-synthetic`), `hasGlove`, `language` and `dialect`. Demo captures are labeled and named `DEMO`. |
| `/workspace` | Split-screen telemetry workbench with live webcam/FPS on the left and 63-float vector readout, Top-3 probability bars, word builder, and Speech-to-Sign reply on the right. |

## Running Locally

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables** (optional—leave blank for Demo/Simulation mode):
   ```bash
   cp .env.example .env.local
   ```
   Edit `.env.local`:
   - `NEXT_PUBLIC_WS_URL`: WebSocket inference endpoint (e.g., `wss://api.example.com/ws/infer`)
   - `NEXT_PUBLIC_API_URL`: REST API base URL for dataset uploads (e.g., `https://api.example.com`)

3. **Start the development server**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

4. **Production build check**:
   ```bash
   npm run build
   npm run lint
   ```

## Deploying to Vercel (HTTPS for Mobile QR Testing)

Mobile browsers require **HTTPS** to access the rear camera (`navigator.mediaDevices.getUserMedia`). Deploying to Vercel provides automatic HTTPS so `/demo-hub` QR scans open `/live?session=judge-demo` directly on phones:

1. Push this repository to GitHub/GitLab/Bitbucket, or install the Vercel CLI (`npm i -g vercel`).
2. Run `vercel` in the project root (or import the repository in the Vercel dashboard).
3. Optionally set `NEXT_PUBLIC_WS_URL` and `NEXT_PUBLIC_API_URL` in **Project Settings → Environment Variables**.
4. Open `/demo-hub` on your laptop using the deployed `https://...vercel.app` URL and scan the QR code with a phone.
