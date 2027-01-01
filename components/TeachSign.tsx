"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Download, Square, Trash2, Upload } from "lucide-react";
import { CameraView } from "@/components/CameraView";
import { ResultCard } from "@/components/ResultCard";
import { ErrorNote, StatusBadge } from "@/components/Status";
import { CARD, DANGER, download, FIELD, PRIMARY, SECONDARY } from "@/components/ui";
import { deleteSign, saveSign, saveSigns } from "@/lib/db";
import {
  comparable,
  DEFAULT_MATCH,
  exportPack,
  GEOMETRIC_DESCRIPTOR,
  importPack,
  loadMatchSettings,
  MIN_EXAMPLES,
  saveMatchSettings,
  type MatchSettings,
} from "@/lib/fewShot";
import type { Language } from "@/lib/normalizeLandmarks";
import type { SignDescription } from "@/lib/recognition";
import type { TrackerPacket } from "@/lib/tracking";
import { useGestureTracker } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";
import { useTakeRecorder } from "@/lib/useTakeRecorder";

const MAX_EXAMPLES = 5;
const MAX_PACK_BYTES = 20_000_000;

/** Teach a sign from a few recordings. Everything stays in this browser. */
export function TeachSign() {
  const [gloss, setGloss] = useState("");
  const [language, setLanguage] = useState<Language>("asl");
  const [dialect, setDialect] = useState("");
  const [examples, setExamples] = useState<SignDescription[]>([]);
  const [settings, setSettings] = useState<MatchSettings>(DEFAULT_MATCH);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => setSettings(loadMatchSettings()), []);

  const recognizer = useRecognizer({ stage: "words", language, matchSettings: settings });
  const handler = useRef<(packet: TrackerPacket) => void>(() => {});
  const tracker = useGestureTracker({ stage: "words", onPacket: (packet) => handler.current(packet) });
  const { trackingState, cameraActive, cameraFacing } = tracker;
  const recorder = useTakeRecorder({ canRecord: trackingState === "tracking" });
  const { state } = recorder;
  const teaching = state.phase === "countdown" || state.phase === "recording";
  // While teaching, frames go to the recorder; otherwise they are recognized.
  handler.current = teaching ? recorder.onPacket : recognizer.push;

  const { describe, model, refreshSigns, signs, reset } = recognizer;
  // Signs are compared with the trained model if there is one, and by geometry as well.
  const descriptors = [GEOMETRIC_DESCRIPTOR, ...(model.status === "ready" ? [`embedding/${model.card.modelVersion}`] : [])];
  const outdated = (descriptor: string) =>
    model.status !== "loading" && !descriptors.some((wanted) => comparable(descriptor, wanted));
  const recorded = useRef(examples);
  recorded.current = examples;
  const { cancel } = recorder;
  useEffect(() => {
    if (state.phase !== "review") return;
    const { packets } = state;
    cancel();
    reset();
    describe(packets)
      .then((example) => {
        // The model can finish loading between two recordings, and then the two cannot be compared.
        const same = recorded.current.filter(({ descriptor }) => descriptor === example.descriptor);
        if (same.length < recorded.current.length) {
          setNote("The trained model has just loaded, so earlier examples no longer fit. Please record them again.");
        }
        setExamples([...same, example].slice(0, MAX_EXAMPLES));
      })
      .catch((error) => setNote(error instanceof Error ? error.message : "That recording could not be used."));
  }, [cancel, describe, reset, state]);

  const name = gloss.trim().toUpperCase().replace(/\s+/g, "-");
  const save = async () => {
    try {
      await saveSign({
        id: crypto.randomUUID(),
        gloss: name,
        language,
        dialect: dialect.trim() || null,
        descriptor: examples[0].descriptor,
        examples: examples.map(({ vector }) => vector),
        createdAt: new Date().toISOString(),
      });
      setGloss("");
      setExamples([]);
      setNote(`Saved ${name}. Sign it now to test it.`);
      await refreshSigns();
    } catch {
      setNote("The sign could not be saved: this browser is blocking local storage or it is full.");
    }
  };

  const load = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > MAX_PACK_BYTES) throw new Error("This file is too large to be a sign pack.");
      const imported = importPack(await file.text());
      // New ids, so an import never overwrites signs already here.
      await saveSigns(imported.map((sign) => ({ ...sign, id: crypto.randomUUID() }))).catch(() => {
        throw new Error("Nothing was imported: this browser is blocking local storage or it is full.");
      });
      setNote(`Imported ${imported.length} signs.`);
      await refreshSigns();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Import failed.");
    }
  };

  const change = (next: MatchSettings) => {
    setSettings(next);
    saveMatchSettings(next);
  };
  const slider = (key: keyof MatchSettings, label: string, min: number, max: number) => (
    <label className="block text-xs text-zinc-400">
      {label}: <span className="font-mono text-zinc-200">{settings[key].toFixed(2)}</span>
      <input type="range" min={min} max={max} step={0.01} value={settings[key]} onChange={(event) => change({ ...settings, [key]: Number(event.target.value) })} className="mt-1 w-full accent-cyan-400" />
    </label>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
      <div className="space-y-3">
        <CameraView tracker={tracker} mirrored={cameraFacing === "user"} className="aspect-[4/3]">
          <div className="absolute left-3 top-3">
            <StatusBadge tracking={trackingState} model={null} telemetry={tracker.telemetry} />
          </div>
          {teaching && (
            <div role="status" className="absolute inset-0 flex items-center justify-center bg-zinc-950/30">
              <span className="rounded-2xl bg-zinc-950/85 px-6 py-4 text-center text-4xl font-bold text-zinc-50">
                {state.phase === "countdown" ? state.secondsLeft : "Sign now"}
                {state.phase === "recording" && <span className="mt-1 block text-xs text-rose-300">Pause to finish</span>}
              </span>
            </div>
          )}
        </CameraView>
        <div className="flex gap-2">
          <button type="button" className={SECONDARY} disabled={tracker.cameraStarting} onClick={() => (cameraActive ? tracker.stopCamera() : void tracker.startCamera("user"))}>
            {cameraActive ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
            {cameraActive ? "Stop camera" : "Start camera"}
          </button>
          {state.phase === "recording" && (
            <button type="button" className={PRIMARY} onClick={recorder.stop}><Square className="h-4 w-4" /> Stop now</button>
          )}
        </div>
        <ErrorNote message={tracker.cameraError ?? recorder.error} />
        <ResultCard result={recognizer.result} demoLetter={null} />
      </div>

      <div className="space-y-3">
        <section className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-100">Teach a sign</h2>
            <span className="rounded border border-amber-400/40 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
              Experimental: few-shot, not benchmarked
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
            Start with your hands down, make the sign, then pause. Record it at least {MIN_EXAMPLES} times.
            {recognizer.model.status === "ready"
              ? " Signs are compared using the trained model."
              : " No trained model is loaded, so signs are compared by hand shape and movement (experimental)."}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <select
              value={language}
              aria-label="Sign language"
              className={FIELD}
              disabled={teaching}
              onChange={(event) => {
                setLanguage(event.target.value as Language);
                setExamples([]);
              }}
            >
              <option value="asl">ASL</option>
              <option value="ksl">KSL</option>
            </select>
            <input value={dialect} onChange={(event) => setDialect(event.target.value)} maxLength={60} placeholder="Region or dialect" aria-label="Region or dialect" className={FIELD} />
          </div>
          <input value={gloss} onChange={(event) => setGloss(event.target.value)} maxLength={30} placeholder="Name of the sign" aria-label="Name of the sign" className={`mt-3 ${FIELD}`} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={examples.length < MIN_EXAMPLES ? PRIMARY : SECONDARY}
              disabled={!name || trackingState !== "tracking" || teaching || examples.length >= MAX_EXAMPLES}
              onClick={() => {
                setNote(null);
                recorder.start(name, true);
              }}
            >
              Record example {Math.min(examples.length + 1, MAX_EXAMPLES)}
            </button>
            <button type="button" className={PRIMARY} disabled={!name || examples.length < MIN_EXAMPLES || teaching} onClick={save}>
              Save sign
            </button>
            {examples.length > 0 && (
              <button type="button" className={DANGER} disabled={teaching} onClick={() => setExamples((previous) => previous.slice(0, -1))}>
                Undo last
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-zinc-300">{examples.length} of {MIN_EXAMPLES} needed (up to {MAX_EXAMPLES})</p>
          {note && <p role="status" className="mt-1 text-xs text-cyan-300">{note}</p>}
        </section>

        <section className={CARD}>
          <h2 className="text-sm font-semibold text-zinc-100">Your signs</h2>
          <ul className="mt-2 space-y-1.5 text-sm text-zinc-200">
            {signs.map((sign) => (
              <li key={sign.id} className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5">
                <span className="break-all">{sign.gloss} <span className="text-xs text-zinc-500">{sign.language.toUpperCase()}{sign.dialect ? ` · ${sign.dialect}` : ""} · {sign.examples.length} examples</span>
                  {outdated(sign.descriptor) && <span className="block text-xs text-amber-300">Made with another version, so it is not recognized. Record it again.</span>}
                </span>
                <button type="button" aria-label={`Delete ${sign.gloss}`} className="text-zinc-500 hover:text-rose-300" onClick={() => void deleteSign(sign.id).then(refreshSigns)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
            {signs.length === 0 && <li className="text-xs text-zinc-500">None yet</li>}
          </ul>
          <div className="mt-3 flex gap-2">
            <button type="button" className={SECONDARY} disabled={!signs.length} onClick={() => download("gesturely-sign-pack.json", exportPack(signs))}>
              <Download className="h-4 w-4" /> Export pack
            </button>
            <button type="button" className={SECONDARY} onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" /> Import pack
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              aria-label="Sign pack file"
              onChange={(event) => {
                void load(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </div>
        </section>

        <section className={`${CARD} space-y-3`}>
          <h2 className="text-sm font-semibold text-zinc-100">When to answer &quot;Unknown&quot;</h2>
          {slider("minSimilarity", "Minimum similarity", 0.5, 0.99)}
          {slider("minMargin", "Lead over the next sign", 0, 0.2)}
          <p className="text-[11px] text-zinc-500">Not calibrated. Raise both if it answers too easily. Also used on the Live page.</p>
        </section>
      </div>
    </div>
  );
}
