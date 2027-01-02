"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, Camera, Download, Square, Trash2, Upload } from "lucide-react";
import { DataDrawer, DRAWER_ID } from "@/components/inspector/DataDrawer";
import { Reading } from "@/components/Reading";
import { RECORD } from "@/components/record";
import { RecordOverlay } from "@/components/RecordOverlay";
import { Badge } from "@/components/ui/Badge";
import { Section } from "@/components/ui/Layout";
import { Notice } from "@/components/ui/Notice";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Viewfinder } from "@/components/Viewfinder";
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
import { download } from "@/lib/format";
import type { InspectorSource } from "@/lib/inspector";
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
  const slider = (key: keyof MatchSettings, label: string, help: string, min: number, max: number) => (
    <label className="block">
      <span className="flex justify-between gap-3 font-semibold">{label} <span className="font-mono text-sm">{settings[key].toFixed(2)}</span></span>
      <input type="range" min={min} max={max} step={0.01} value={settings[key]} onChange={(event) => change({ ...settings, [key]: Number(event.target.value) })} className="h-11 w-full accent-ink" />
      <span className="block text-sm text-soft">{help}</span>
    </label>
  );

  const [inspecting, setInspecting] = useState(false);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const inspectKey = useRef<HTMLButtonElement | null>(null);
  const inspected = useRef<InspectorSource>({ tracker, recognizer, motion: recognizer.motion, words: [], language });
  inspected.current = { tracker, recognizer, motion: recognizer.motion, words: [], language };
  const enough = examples.length >= MIN_EXAMPLES;

  return (
    <div className={RECORD.grid}>
      <section aria-label="Teaching booth" className={RECORD.booth}>
        <div className={RECORD.prompt}>
          <div className="min-w-0">
            <p className="text-sm text-soft">Your sign</p>
            {name ? (
              <h2 className="text-4xl [overflow-wrap:anywhere] sm:text-5xl">{name}</h2>
            ) : (
              <button type="button" className="link min-h-11 text-2xl" onClick={() => nameRef.current?.focus()}>Name it first</button>
            )}
          </div>
          <Badge tone="caution" icon="warning">Experimental Few-Shot</Badge>
        </div>
        <Viewfinder tracker={tracker} mirrored={cameraFacing === "user"} className={RECORD.picture} frame="inset-x-[14%] bottom-[5%] top-[3.25rem]" off="Press Start camera. Keep your head, shoulders and hands inside the frame lines.">
          <RecordOverlay state={state} motion />
        </Viewfinder>
        <div className={RECORD.keys}>
          {state.phase === "recording" ? (
            <button type="button" className="key" onClick={recorder.stop}><Square aria-hidden /> Stop now</button>
          ) : cameraActive ? (
            <button
              type="button"
              className={`key ${enough ? "" : "key-go"}`}
              disabled={!name || trackingState !== "tracking" || teaching || examples.length >= MAX_EXAMPLES}
              onClick={() => {
                setNote(null);
                recorder.start(name, true);
              }}
            >
              Record example {Math.min(examples.length + 1, MAX_EXAMPLES)}
            </button>
          ) : (
            <button type="button" className="key key-go" disabled={tracker.cameraStarting} onClick={() => void tracker.startCamera("user")}>
              <Camera aria-hidden /> {tracker.cameraStarting ? "Starting…" : "Start camera"}
            </button>
          )}
          <button ref={inspectKey} type="button" className="key" aria-expanded={inspecting} aria-controls={DRAWER_ID} onClick={() => setInspecting((shown) => !shown)}>
            <Activity aria-hidden /> Data
          </button>
        </div>
        {cameraActive && !name && <p className="text-sm text-caution">Name the sign to record it.</p>}
        {recorder.error && <Notice kind="error" title="Not recorded"><p>{recorder.error}</p></Notice>}
        <div className="flex flex-wrap items-start justify-between gap-6 pt-3">
          <div className="min-w-0 flex-1 basis-72"><Reading result={recognizer.result} model={recognizer.model} demoLetter={null} /></div>
          {cameraActive && <button type="button" className="key" onClick={tracker.stopCamera}><Square aria-hidden /> Stop camera</button>}
        </div>
      </section>

      <div className={RECORD.side}>
        <Section title="New sign">
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 block text-sm">
              Name of the sign
              <input ref={nameRef} value={gloss} onChange={(event) => setGloss(event.target.value)} name="sign" autoComplete="off" maxLength={30} placeholder="MOTHER…" className="field mt-1" />
            </label>
            <label className="block text-sm">
              Language
              <select
                value={language}
                className="field mt-1"
                disabled={teaching}
                onChange={(event) => {
                  setLanguage(event.target.value as Language);
                  setExamples([]);
                }}
              >
                <option value="asl">ASL</option>
                <option value="ksl">KSL</option>
              </select>
            </label>
            <label className="block text-sm">
              Region or dialect
              <input value={dialect} onChange={(event) => setDialect(event.target.value)} name="dialect" autoComplete="off" maxLength={60} placeholder="Optional" className="field mt-1" />
            </label>
          </div>
          <div className="mt-4 flex items-center gap-3">
            <ol aria-hidden className="flex gap-1.5">
              {Array.from({ length: MAX_EXAMPLES }, (_, i) => (
                <li key={i} className={`h-4 w-4 border-[1.5px] ${i < examples.length ? "border-ink bg-ink" : i < MIN_EXAMPLES ? "border-ink" : "border-dashed border-line"}`} />
              ))}
            </ol>
            <p role="status" className="text-sm">{examples.length} of {MIN_EXAMPLES} examples, up to {MAX_EXAMPLES}</p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" className={`key ${enough && name ? "key-go" : ""}`} disabled={!name || !enough || teaching} onClick={save}>Save sign</button>
            <button type="button" className="key" disabled={teaching || !examples.length} onClick={() => setExamples((previous) => previous.slice(0, -1))}>Undo last</button>
          </div>
          {note && <p role="status" className="mt-3 border-l-4 border-ink pl-3">{note}</p>}
          <p className="mt-3 text-sm text-soft">
            Start with your hands down, make the sign, then pause.
            {model.status === "ready"
              ? " Signs are compared using the trained model."
              : " With no trained model, signs are compared by hand shape and movement."}
          </p>
        </Section>

        <Section title="Your signs" aside={recognizer.signsRead && <span className="text-sm text-soft">{signs.length} in this browser</span>}>
          {!recognizer.signsRead ? (
            <SkeletonGroup label="your signs" className="space-y-3"><Skeleton className="h-9" /><Skeleton className="h-9" /></SkeletonGroup>
          ) : signs.length === 0 ? (
            <p className="text-soft">None yet. Name a sign, record it three times and save it, or import a pack.</p>
          ) : (
            <ul>
              {signs.map((sign) => (
                <li key={sign.id} className="flex items-center justify-between gap-3 border-t border-hair py-1.5">
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <strong>{sign.gloss}</strong>{" "}
                    <span className="text-sm text-soft">{sign.language.toUpperCase()}{sign.dialect ? `, ${sign.dialect}` : ""}, {sign.examples.length} examples</span>
                    {outdated(sign.descriptor) && <span className="block text-sm text-caution">Made with another version, so it is not recognized. Record it again.</span>}
                  </span>
                  <button type="button" aria-label={`Delete ${sign.gloss}`} className="key key-danger shrink-0 px-2.5" onClick={() => void deleteSign(sign.id).then(refreshSigns)}>
                    <Trash2 aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" className="key" disabled={!signs.length} onClick={() => download("gesturely-sign-pack.json", [exportPack(signs)])}><Download aria-hidden /> Export pack</button>
            <button type="button" className="key" onClick={() => fileRef.current?.click()}><Upload aria-hidden /> Import pack</button>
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
        </Section>

        <Section title="When to answer “Unknown”">
          <div className="space-y-4">
            {slider("minSimilarity", "Minimum similarity", "Higher means fewer wrong answers and more “Unknown”.", 0.5, 0.99)}
            {slider("minMargin", "Lead over the next sign", "Higher means look-alike signs are left unanswered.", 0, 0.2)}
          </div>
          <p className="mt-3 text-sm text-soft">Not calibrated. Also used on the Live page.</p>
        </Section>
      </div>

      {inspecting && (
        <DataDrawer
          source={inspected}
          onClose={() => {
            setInspecting(false);
            inspectKey.current?.focus();
          }}
        />
      )}
    </div>
  );
}
