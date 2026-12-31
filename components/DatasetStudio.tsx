"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, CameraOff, Check, Download, RotateCcw, SkipForward, Square, Trash2 } from "lucide-react";
import { CameraView } from "@/components/CameraView";
import { ErrorNote, StatusBadge } from "@/components/Status";
import { TakeReplay } from "@/components/TakeReplay";
import { CARD, DANGER, download, FIELD, PRIMARY, SECONDARY } from "@/components/ui";
import { clearTakes, listTakes, saveTake } from "@/lib/db";
import { BACKGROUNDS, buildTake, exportTakes, LIGHTING, type SignerMetadata, type Take } from "@/lib/take";
import type { TrackerPacket } from "@/lib/tracking";
import { useGestureTracker } from "@/lib/useGestureTracker";
import { useTakeRecorder } from "@/lib/useTakeRecorder";
import { PROMPTS } from "@/lib/vocabulary";

const INITIAL: SignerMetadata = {
  consentGiven: false,
  signerId: "",
  language: "asl",
  dialect: null,
  dominantHand: "right",
  lightingCondition: "normal",
  background: "plain",
  skinToneSelfReport: null,
};
const SIGNER_ID = /^[A-Za-z0-9_-]{2,24}$/;
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;

/** Tells the signer what to fix, from what the tracker can see right now. */
function framingHint(packet: TrackerPacket | null, words: boolean): string {
  if (!packet) return "Waiting for tracking";
  const { hands, pose } = packet.frame;
  if (words) {
    const visible = [LEFT_SHOULDER, RIGHT_SHOULDER].every((i) => {
      const point = pose?.[i];
      return point && point.x > 0.02 && point.x < 0.98 && point.y < 0.98;
    });
    if (!visible) return "Move back until both shoulders are in the box";
  }
  if (hands.length === 0) return "Show your hand";
  const cut = hands.some(({ landmarks }) => landmarks.some(({ x, y }) => x < 0 || x > 1 || y < 0 || y > 1));
  return cut ? "Keep your whole hand in the frame" : "Good framing";
}

function Choice<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (next: T) => void;
}) {
  return (
    <label className="block text-xs text-zinc-400">
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value as T)} className={`mt-1 ${FIELD}`}>
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
    </label>
  );
}

export function DatasetStudio() {
  const [metadata, setMetadata] = useState(INITIAL);
  const [promptIndex, setPromptIndex] = useState(0);
  const [takes, setTakes] = useState<Take[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const prompts = PROMPTS[metadata.language];
  const prompt = prompts[promptIndex];
  const words = prompt.category !== "alphabet";

  const onPacketRef = useRef<(packet: TrackerPacket) => void>(() => {});
  const tracker = useGestureTracker({
    stage: words ? "words" : "letters",
    onPacket: (packet) => onPacketRef.current(packet),
  });
  const { cameraActive, trackingState, cameraFacing } = tracker;
  const recorder = useTakeRecorder({ canRecord: trackingState === "tracking" });
  onPacketRef.current = recorder.onPacket;
  const { state } = recorder;
  const mirrored = cameraFacing === "user";

  const refresh = useCallback(async () => {
    try {
      setTakes(await listTakes());
    } catch {
      setNote("This browser is blocking local storage, so recordings cannot be kept.");
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const counts = useMemo(() => {
    const byLabel = new Map<string, number>();
    for (const take of takes) {
      if (take.language !== metadata.language) continue;
      byLabel.set(take.label, (byLabel.get(take.label) ?? 0) + 1);
    }
    return byLabel;
  }, [metadata.language, takes]);

  const set = (change: Partial<SignerMetadata>) => setMetadata((previous) => ({ ...previous, ...change }));
  const ready = metadata.consentGiven && SIGNER_ID.test(metadata.signerId) && trackingState === "tracking";
  const busy = state.phase === "countdown" || state.phase === "recording";
  const next = () => {
    recorder.cancel();
    setPromptIndex((i) => (i + 1) % prompts.length);
  };
  const record = useCallback(() => {
    if (ready && !busy) recorder.start(prompt.gloss, prompt.motion);
  }, [busy, prompt, ready, recorder]);

  const keep = async () => {
    if (state.phase !== "review") return;
    try {
      await saveTake(
        buildTake({
          packets: state.packets,
          label: state.label,
          tracker: words ? "words" : "letters",
          metadata,
          cameraFacing,
          skippedNoHandFrames: state.skippedNoHandFrames,
        })
      );
      await refresh();
      next();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The recording could not be saved.");
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.code !== "Space" || target.closest("input, select, textarea, button, summary")) return;
      event.preventDefault();
      record();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [record]);

  const save = () => {
    try {
      download(`gesturely-${takes.length}-recordings.json`, exportTakes(takes));
      setNote(null);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Export failed.");
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[300px_1fr_260px]">
      <section className={`${CARD} space-y-3 self-start`}>
        <h2 className="text-sm font-semibold text-zinc-100">Signer</h2>
        <label className="flex gap-2 rounded-lg border border-cyan-400/30 bg-cyan-400/5 p-2.5 text-xs leading-relaxed text-zinc-200">
          <input type="checkbox" checked={metadata.consentGiven} onChange={(event) => set({ consentGiven: event.target.checked })} className="mt-0.5" />
          <span>
            The signer (and a parent or guardian, if under 18) agrees to these hand, body and face
            points being saved and used to train Gesturely. No video is saved.
          </span>
        </label>
        <label className="block text-xs text-zinc-400">
          Signer ID (a code, not a name)
          <input value={metadata.signerId} onChange={(event) => set({ signerId: event.target.value.trim() })} placeholder="signer-01" maxLength={24} className={`mt-1 ${FIELD}`} />
        </label>
        <Choice
          label="Language"
          value={metadata.language}
          options={["asl", "ksl"] as const}
          onChange={(language) => {
            recorder.cancel();
            setPromptIndex(0);
            set({ language });
          }}
        />
        {metadata.language === "ksl" && (
          <p className="text-[11px] text-amber-200">
            For collecting data only. Gesturely cannot recognize KSL, and these prompts still need a fluent KSL signer&apos;s review.
          </p>
        )}
        <label className="block text-xs text-zinc-400">
          Dialect or region (optional)
          <input value={metadata.dialect ?? ""} onChange={(event) => set({ dialect: event.target.value || null })} maxLength={60} className={`mt-1 ${FIELD}`} />
        </label>
        <Choice label="Dominant hand" value={metadata.dominantHand} options={["right", "left", "ambidextrous"] as const} onChange={(dominantHand) => set({ dominantHand })} />
        <Choice label="Lighting" value={metadata.lightingCondition} options={LIGHTING} onChange={(lightingCondition) => set({ lightingCondition })} />
        <Choice label="Background" value={metadata.background} options={BACKGROUNDS} onChange={(background) => set({ background })} />
        <label className="block text-xs text-zinc-400">
          Skin tone, self-reported (optional, Monk scale 1–10)
          <select value={metadata.skinToneSelfReport ?? ""} onChange={(event) => set({ skinToneSelfReport: event.target.value || null })} className={`mt-1 ${FIELD}`}>
            <option value="">Prefer not to say</option>
            {Array.from({ length: 10 }, (_, i) => <option key={i}>{i + 1}</option>)}
          </select>
        </label>
        <details className="text-xs text-zinc-400">
          <summary className="cursor-pointer text-zinc-300">Fair testing checklist</summary>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>Several signers, with at least one never used in training</li>
            <li>A range of skin tones, as reported by the signers</li>
            <li>Left- and right-handed signers</li>
            <li>Bright, dim and backlit rooms; plain and busy backgrounds</li>
            <li>Children and adults, only with consent</li>
          </ul>
        </details>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[11px] uppercase text-zinc-500">{prompt.category}</p>
            <h2 className="text-2xl font-bold text-cyan-300">{prompt.gloss}</h2>
          </div>
          <button
            type="button"
            className={SECONDARY}
            disabled={tracker.cameraStarting}
            onClick={() => (cameraActive ? tracker.stopCamera() : void tracker.startCamera("user"))}
          >
            {cameraActive ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
            {cameraActive ? "Stop camera" : "Start camera"}
          </button>
        </div>

        <CameraView tracker={tracker} mirrored={mirrored} className="aspect-[4/3]">
          <div aria-hidden className={`pointer-events-none absolute rounded-3xl border-2 border-dashed border-cyan-400/30 ${words ? "inset-x-[14%] inset-y-[5%]" : "inset-x-[27%] inset-y-[14%]"}`} />
          <div className="absolute inset-x-3 top-3 flex justify-between gap-2">
            <StatusBadge tracking={trackingState} model={null} telemetry={tracker.telemetry} />
            {trackingState === "tracking" && (
              <span className="rounded-lg bg-zinc-950/85 px-2.5 py-1 text-[11px] text-zinc-200">{framingHint(tracker.packet, words)}</span>
            )}
          </div>
          {busy && (
            <div role="status" className="absolute inset-0 flex items-center justify-center bg-zinc-950/30">
              <span className="rounded-2xl bg-zinc-950/85 px-6 py-4 text-center text-4xl font-bold text-zinc-50">
                {state.phase === "countdown" ? state.secondsLeft : "Sign now"}
                {state.phase === "recording" && (
                  <span className="mt-1 block font-mono text-xs text-rose-300">
                    {state.frames} frames · {prompt.motion ? "pause to finish" : "hold still"}
                  </span>
                )}
              </span>
            </div>
          )}
        </CameraView>

        <ErrorNote message={tracker.cameraError ?? recorder.error ?? note} />

        {state.phase === "review" ? (
          <div className={CARD}>
            <p className="mb-2 text-sm text-zinc-200">
              Review <strong>{state.label}</strong> · {state.packets.length} frames
            </p>
            <TakeReplay packets={state.packets} mirrored={mirrored} />
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button type="button" onClick={keep} className={PRIMARY} disabled={!metadata.consentGiven}><Check className="h-4 w-4" /> Keep</button>
              <button type="button" onClick={record} className={SECONDARY} disabled={!ready}><RotateCcw className="h-4 w-4" /> Re-record</button>
              <button type="button" onClick={next} className={SECONDARY}><SkipForward className="h-4 w-4" /> Skip</button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {state.phase === "recording" ? (
              <button type="button" onClick={recorder.stop} className={PRIMARY}><Square className="h-4 w-4" /> Stop now</button>
            ) : (
              <button type="button" onClick={record} disabled={!ready || busy} className={PRIMARY}>Record (Space)</button>
            )}
            <button type="button" onClick={next} disabled={busy} className={SECONDARY}><SkipForward className="h-4 w-4" /> Skip</button>
          </div>
        )}
        {!ready && !busy && state.phase !== "review" && (
          <p className="text-xs text-zinc-400">To record: get consent, enter a signer ID and start the camera.</p>
        )}
      </section>

      <section className={`${CARD} self-start`}>
        <h2 className="text-sm font-semibold text-zinc-100">Prompts</h2>
        <div className="mt-2 flex max-h-80 flex-wrap gap-1 overflow-y-auto">
          {prompts.map(({ gloss }, i) => (
            <button
              key={gloss}
              type="button"
              disabled={busy}
              onClick={() => {
                recorder.cancel();
                setPromptIndex(i);
              }}
              className={`rounded-md border px-1.5 py-1 font-mono text-[11px] ${
                i === promptIndex ? "border-cyan-400 text-cyan-300" : counts.has(gloss) ? "border-emerald-400/40 text-emerald-300" : "border-zinc-800 text-zinc-400"
              }`}
            >
              {gloss}{counts.has(gloss) ? ` ${counts.get(gloss)}` : ""}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-zinc-300">{takes.length} recordings saved in this browser</p>
        <div className="mt-2 grid gap-2">
          <button type="button" onClick={save} disabled={!takes.length || !metadata.consentGiven} className={PRIMARY}>
            <Download className="h-4 w-4" /> Export all
          </button>
          <button
            type="button"
            disabled={!takes.length}
            className={DANGER}
            onClick={async () => {
              if (!confirmDelete) return setConfirmDelete(true);
              await clearTakes();
              setConfirmDelete(false);
              await refresh();
            }}
          >
            <Trash2 className="h-4 w-4" /> {confirmDelete ? "Tap again to delete all" : "Delete all"}
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
          Nothing is uploaded. To train, export and pass the file to ml/data_prep.py.
        </p>
      </section>
    </div>
  );
}
