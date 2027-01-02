"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Camera, FlipHorizontal2, Square, SwitchCamera } from "lucide-react";
import { CaptionBand, CaptionExtras, CaptionKeys, SpeakKey, useCaption } from "@/components/Caption";
import { DataDrawer } from "@/components/inspector/DataDrawer";
import { ExperimentalLetters } from "@/components/ExperimentalLetters";
import { LIVE } from "@/components/live";
import { Reading } from "@/components/Reading";
import { SignReply } from "@/components/SignReply";
import { ModelNotice } from "@/components/Status";
import { Notice } from "@/components/ui/Notice";
import { Segmented } from "@/components/ui/Segmented";
import { Viewfinder } from "@/components/Viewfinder";
import { publishCaption } from "@/lib/captionChannel";
import { addToken, toText, type Token } from "@/lib/composer";
import { DEFAULT_MATCH, loadMatchSettings } from "@/lib/fewShot";
import type { InspectorSource } from "@/lib/inspector";
import { DEFAULT_VOTE, loadVote, saveVote, type VoteConfig } from "@/lib/letterVote";
import type { Language } from "@/lib/normalizeLandmarks";
import { isExperimental } from "@/lib/onnxPredictor";
import type { StageName } from "@/lib/tracking";
import { useGestureTracker, type TrackerMode } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";
import { useWakeLock } from "@/lib/useWakeLock";

const MAX_TOKENS = 60;

export default function LivePage() {
  const [stage, setStage] = useState<StageName>("letters");
  const [tokens, setTokens] = useState<Token[]>([]);
  const [language, setLanguage] = useState<Language>("asl");
  const [mirror, setMirror] = useState<boolean | null>(null);
  const [matchTaught, setMatchTaught] = useState(true);
  const [inspecting, setInspecting] = useState(false);
  const [matchSettings, setMatchSettings] = useState(DEFAULT_MATCH);
  // The switch is never remembered: a model that missed its target starts switched off on every visit.
  const [tryLetters, setTryLetters] = useState(false);
  const [vote, setVote] = useState(DEFAULT_VOTE);
  useEffect(() => {
    setMatchSettings(loadMatchSettings());
    setVote(loadVote());
  }, []);
  const changeVote = (next: VoteConfig) => {
    setVote(next);
    saveVote(next);
  };

  const onToken = useCallback(
    (token: Token) => setTokens((previous) => addToken(previous, token, MAX_TOKENS)),
    []
  );
  const recognizer = useRecognizer({ stage, language, matchSettings, matchTaught, letterVote: tryLetters ? vote : null, onToken });
  const tracker = useGestureTracker({ facingMode: "environment", stage, onPacket: recognizer.push });
  const { trackingState, cameraActive, cameraFacing, packet } = tracker;
  useWakeLock(cameraActive);
  const demo = trackingState === "demo";
  // A front camera is mirrored like a mirror unless someone chooses otherwise.
  const mirrored = cameraActive && (mirror ?? cameraFacing === "user");
  const taught = recognizer.signs.filter((sign) => sign.language === language).length;
  const caption = useCaption({ tokens, setTokens, language, demo, onClear: recognizer.reset });

  const inspected = useRef<InspectorSource>({ tracker, recognizer, motion: recognizer.motion, words: [], language });
  inspected.current = { tracker, recognizer, motion: recognizer.motion, words: caption.words, language };
  const inspectKey = useRef<HTMLButtonElement | null>(null);

  // The glasses concept page can show this text. The scripted demo is not a translation.
  useEffect(() => {
    if (!demo) publishCaption(toText(tokens));
  }, [demo, tokens]);

  /** Signs from one language must never mix with another. KSL has no letter model. */
  const changeLanguage = (next: Language) => {
    setTokens([]);
    setLanguage(next);
    if (next === "ksl") setStage("words");
    if (demo) tracker.setMode("live");
  };

  /** Demo text must never stay on screen next to live results. */
  const changeMode = (next: TrackerMode) => {
    setTokens([]);
    recognizer.reset();
    tracker.setMode(next);
  };
  const startCamera = (facing: "environment" | "user") => {
    if (demo) changeMode("live");
    void tracker.startCamera(facing);
  };
  const closeInspector = () => {
    setInspecting(false);
    inspectKey.current?.focus();
  };

  return (
    <main className={LIVE.page}>
      <h1 className="sr-only">Live translator</h1>
      <div className={LIVE.settings}>
        <Segmented
          label="Sign language"
          hideLabel
          value={language}
          onChange={changeLanguage}
          options={[
            { value: "asl", label: "ASL" },
            { value: "ksl", label: "KSL (taught)" },
          ]}
        />
        <Segmented
          label="What to read"
          hideLabel
          value={stage}
          onChange={setStage}
          options={[
            ...(language === "asl" ? [{ value: "letters" as const, label: "Letters" }] : []),
            { value: "words", label: "Signs" },
          ]}
        />
      </div>

      <div className={LIVE.body}>
        <div className={LIVE.stage}>
          <Viewfinder
            tracker={tracker}
            model={recognizer.model}
            mirrored={mirrored}
            className={LIVE.picture}
            off={
              <>
                <p>Press Start camera and sign inside the frame lines. The video stays on this device.</p>
                {language === "asl" && (
                  <button type="button" className="link mt-4 min-h-11 text-base" onClick={() => changeMode("demo")}>
                    Play a scripted demo
                  </button>
                )}
              </>
            }
          >
            {cameraActive && (
              <div className="absolute bottom-3 right-3 flex gap-2">
                <button type="button" className="key" aria-label="Mirror the picture" aria-pressed={mirrored} onClick={() => setMirror(!mirrored)}>
                  <FlipHorizontal2 aria-hidden />
                </button>
                <button
                  type="button"
                  className="key"
                  aria-label="Switch between front and rear camera"
                  onClick={() => startCamera(cameraFacing === "user" ? "environment" : "user")}
                >
                  <SwitchCamera aria-hidden />
                </button>
              </div>
            )}
          </Viewfinder>
          <CaptionBand caption={caption} hold={recognizer.commit.progress} />
        </div>

        <div className={LIVE.side}>
          <div className={LIVE.dock}>
            {cameraActive || tracker.cameraStarting ? (
              <button type="button" onClick={tracker.stopCamera} className="key flex-1"><Square aria-hidden /> Stop</button>
            ) : demo ? (
              <button type="button" onClick={() => changeMode("live")} className="key flex-1"><Square aria-hidden /> Stop demo</button>
            ) : (
              <button type="button" onClick={() => startCamera("environment")} className="key key-go flex-1"><Camera aria-hidden /> Start camera</button>
            )}
            <SpeakKey caption={caption} className={cameraActive ? "key-go flex-1" : ""} />
            <button
              ref={inspectKey}
              type="button"
              className="key"
              aria-expanded={inspecting}
              aria-controls="live-data"
              onClick={() => setInspecting((shown) => !shown)}
            >
              <Activity aria-hidden /> Data
            </button>
          </div>

          <CaptionKeys caption={caption} />
          <Reading result={recognizer.result} model={recognizer.model} demoLetter={packet?.demoLetter ?? null} threshold={recognizer.vote?.threshold} drawn={recognizer.drawn} />
          {stage === "letters" && !demo && isExperimental("letters") && (
            <ExperimentalLetters on={tryLetters} settings={vote} onToggle={setTryLetters} onChange={changeVote} />
          )}

          {!demo && (
            <div className="space-y-2 text-sm text-soft">
              <p>
                {stage === "letters"
                  ? "Hold each letter still. For a double letter, bounce or slide your hand."
                  : "Make one sign, then pause. Keep your head, shoulders and hands in view."}
              </p>
              {stage === "words" && (
                <label className="flex min-h-11 items-center gap-3 text-ink">
                  <input type="checkbox" name="taught" checked={matchTaught} onChange={(event) => setMatchTaught(event.target.checked)} className="h-5 w-5 accent-ink" />
                  Use signs I taught ({taught})
                </label>
              )}
              {cameraActive && stage === "words" && (
                <button type="button" aria-pressed={recognizer.segment.recording} onClick={recognizer.segment.recording ? recognizer.stopSegment : recognizer.startSegment} className="key">
                  {recognizer.segment.recording ? "End this sign" : "Mark the start of a sign"}
                </button>
              )}
            </div>
          )}

          {language === "ksl" ? (
            <Notice kind="caution" title="No Kenyan Sign Language model yet" action={<Link href="/record?tab=teach" className="key">Teach it a KSL sign</Link>}>
              <p>Only KSL signs you taught in this browser are recognized. A pack made with fluent KSL signers is planned.</p>
            </Notice>
          ) : (
            !demo && recognizer.model.status !== "locked" && <ModelNotice model={recognizer.model} />
          )}

          <CaptionExtras caption={caption} />
          <details className="border-t border-hair pt-3">
            <summary className="min-h-8 font-semibold">Reply in sign</summary>
            <div className="mt-3"><SignReply key={language} language={language} /></div>
          </details>
        </div>
      </div>

      {inspecting && (
        <DataDrawer
          source={inspected}
          onClose={closeInspector}
          className="bottom-[calc(4.5rem+max(0px,env(safe-area-inset-bottom)))] z-20 lg:static lg:-mx-5 lg:-mb-4 lg:mt-4 lg:h-[42%] lg:shrink-0"
        />
      )}
    </main>
  );
}
