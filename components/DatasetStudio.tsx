"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Camera, Check, Download, RotateCcw, SkipForward, Square, Trash2 } from "lucide-react";
import { DataDrawer, DRAWER_ID } from "@/components/inspector/DataDrawer";
import { RECORD } from "@/components/record";
import { RecordOverlay } from "@/components/RecordOverlay";
import { TakeReplay } from "@/components/TakeReplay";
import { Badge } from "@/components/ui/Badge";
import { Section } from "@/components/ui/Layout";
import { Notice } from "@/components/ui/Notice";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Viewfinder } from "@/components/Viewfinder";
import { clearTakes, listTakes, saveTake } from "@/lib/db";
import { download } from "@/lib/format";
import type { InspectorSource } from "@/lib/inspector";
import { MotionMeter } from "@/lib/motion";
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
  options: readonly { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <label className="block text-sm">
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value as T)} className="field mt-1">
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}
const options = <T extends string>(values: readonly T[]) =>
  values.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));

export function DatasetStudio() {
  const [metadata, setMetadata] = useState(INITIAL);
  const [promptIndex, setPromptIndex] = useState(0);
  /** null while the saved recordings are being read */
  const [takes, setTakes] = useState<Take[] | null>(null);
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
  const meter = useRef(new MotionMeter());
  const motion = useRef({ wrist: 0, energy: 0 });
  onPacketRef.current = (packet) => {
    motion.current = meter.current.update(packet.frame);
    recorder.onPacket(packet);
  };
  const { state } = recorder;
  const mirrored = cameraFacing === "user";

  const refresh = useCallback(async () => {
    try {
      setTakes(await listTakes());
    } catch {
      setTakes([]);
      setNote("This browser is blocking local storage, so recordings cannot be kept. Leave private browsing or allow site data.");
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const counts = useMemo(() => {
    const byLabel = new Map<string, number>();
    for (const take of takes ?? []) {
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
    if (!takes) return;
    try {
      download(`gesturely-${takes.length}-recordings.json`, exportTakes(takes));
      setNote(null);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Export failed.");
    }
  };

  const [inspecting, setInspecting] = useState(false);
  const inspectKey = useRef<HTMLButtonElement | null>(null);
  const inspected = useRef<InspectorSource>({ tracker, recognizer: null, motion: motion.current, words: [], language: metadata.language });
  inspected.current = { tracker, recognizer: null, motion: motion.current, words: [], language: metadata.language };

  const checks = [
    { name: "Consent given", done: metadata.consentGiven },
    { name: "Signer ID entered", done: SIGNER_ID.test(metadata.signerId) },
    { name: "Camera tracking", done: trackingState === "tracking" },
  ];
  const problem = recorder.error ?? note;

  return (
    <div className={RECORD.grid}>
      <section aria-label="Recording booth" className={RECORD.booth}>
        <div className={RECORD.prompt}>
          <div className="min-w-0">
            <p className="text-sm text-soft">Sign this {words ? "word" : "letter"}</p>
            <h2 className="text-4xl [overflow-wrap:anywhere] sm:text-5xl">{prompt.gloss}</h2>
          </div>
          <p className="text-right text-sm text-soft">
            {prompt.motion ? "Moving sign: pause to finish" : "Hold the shape still"}
            <span className="block">{promptIndex + 1} of {prompts.length}</span>
          </p>
        </div>

        <Viewfinder
          tracker={tracker}
          mirrored={mirrored}
          className={RECORD.picture}
          frame={words ? "inset-x-[14%] bottom-[5%] top-[3.25rem]" : "inset-x-[27%] bottom-[14%] top-[max(14%,3.25rem)]"}
          off="Press Start camera, then keep the hand inside the frame lines."
        >
          {trackingState === "tracking" && state.phase === "idle" && (
            <p role="status" className="absolute inset-x-0 bottom-0 bg-black px-4 py-2 text-lg font-bold">{framingHint(tracker.packet, words)}</p>
          )}
          <RecordOverlay state={state} motion={prompt.motion} />
          {state.phase === "review" && (
            <div className="absolute inset-0 flex flex-col bg-black">
              <p className="px-4 py-2"><strong className="text-lg">Replay of {state.label}</strong> <span className="text-sm text-soft">{state.packets.length} frames. Keep it only if it is right.</span></p>
              <TakeReplay packets={state.packets} mirrored={mirrored} className="min-h-0 w-full flex-1" />
            </div>
          )}
        </Viewfinder>

        {state.phase === "review" ? (
          <div className="grid grid-cols-3 gap-2">
            <button type="button" onClick={keep} className="key key-go" disabled={!metadata.consentGiven}><Check aria-hidden /> Keep</button>
            <button type="button" onClick={record} className="key" disabled={!ready}><RotateCcw aria-hidden /> Re-record</button>
            <button type="button" onClick={next} className="key"><SkipForward aria-hidden /> Skip</button>
          </div>
        ) : (
          <div className={RECORD.keys}>
            {state.phase === "recording" ? (
              <button type="button" onClick={recorder.stop} className="key"><Square aria-hidden /> Stop now</button>
            ) : cameraActive ? (
              <button type="button" onClick={record} disabled={!ready || busy} className="key key-go">Record<span className="hidden lg:inline"> (space bar)</span></button>
            ) : (
              <button type="button" onClick={() => void tracker.startCamera("user")} disabled={tracker.cameraStarting} className="key key-go">
                <Camera aria-hidden /> {tracker.cameraStarting ? "Starting…" : "Start camera"}
              </button>
            )}
            <button type="button" onClick={next} disabled={busy} className="key"><SkipForward aria-hidden /> Skip</button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <ul aria-label="Needed before recording" className="flex flex-wrap gap-x-5 gap-y-1">
            {checks.map(({ name, done }) => (
              <li key={name}>
                <Badge tone={done ? "ready" : "off"} icon={done ? "ok" : "untrained"}>{name}<span className="sr-only">{done ? ": done" : ": not yet"}</span></Badge>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            {cameraActive && <button type="button" className="key" onClick={tracker.stopCamera}><Square aria-hidden /> Stop camera</button>}
            <button ref={inspectKey} type="button" className="key" aria-expanded={inspecting} aria-controls={DRAWER_ID} onClick={() => setInspecting((shown) => !shown)}>
              <Activity aria-hidden /> Data
            </button>
          </div>
        </div>
        {problem && <Notice kind="error" title="Not recorded"><p>{problem}</p></Notice>}
      </section>

      <div className={RECORD.side}>
        <Section title="Consent and signer">
          <label className="flex gap-3 border-y border-hair bg-panel px-3 py-3 leading-snug">
            <input type="checkbox" name="consent" checked={metadata.consentGiven} onChange={(event) => set({ consentGiven: event.target.checked })} className="mt-0.5 h-6 w-6 shrink-0 accent-ink" />
            <span>
              The signer (and a parent or guardian, if under 18) agrees to these hand, body and face points being
              saved and used to train Gesturely. No video is saved.
            </span>
          </label>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <label className="block text-sm">
              Signer ID
              <input
                value={metadata.signerId}
                onChange={(event) => set({ signerId: event.target.value.trim() })}
                name="signer"
                autoComplete="off"
                spellCheck={false}
                placeholder="signer-01…"
                maxLength={24}
                aria-describedby="signer-help"
                className="field mt-1"
              />
            </label>
            <Choice
              label="Language"
              value={metadata.language}
              options={[{ value: "asl", label: "ASL" }, { value: "ksl", label: "KSL" }]}
              onChange={(language) => {
                recorder.cancel();
                setPromptIndex(0);
                set({ language });
              }}
            />
          </div>
          <p id="signer-help" className="mt-1.5 text-sm text-soft">Use a code of 2 to 24 letters, digits, - or _, never a name.</p>
          {metadata.language === "ksl" && (
            <p className="mt-2 text-sm text-caution">
              For collecting data only. Gesturely cannot recognize KSL, and a fluent KSL signer still has to review these prompts.
            </p>
          )}
          <details className="mt-4 border-t border-hair pt-3">
            <summary className="min-h-8 font-semibold">Recording conditions</summary>
            <div className="mt-2 grid grid-cols-2 gap-3">
              <Choice label="Dominant hand" value={metadata.dominantHand} options={options(["right", "left", "ambidextrous"] as const)} onChange={(dominantHand) => set({ dominantHand })} />
              <Choice label="Lighting" value={metadata.lightingCondition} options={options(LIGHTING)} onChange={(lightingCondition) => set({ lightingCondition })} />
              <Choice label="Background" value={metadata.background} options={options(BACKGROUNDS)} onChange={(background) => set({ background })} />
              <label className="block text-sm">
                Dialect or region
                <input value={metadata.dialect ?? ""} name="dialect" autoComplete="off" placeholder="Optional" onChange={(event) => set({ dialect: event.target.value || null })} maxLength={60} className="field mt-1" />
              </label>
              <label className="col-span-2 block text-sm">
                Skin tone, as the signer describes it (optional, Monk scale 1–10)
                <select value={metadata.skinToneSelfReport ?? ""} onChange={(event) => set({ skinToneSelfReport: event.target.value || null })} className="field mt-1">
                  <option value="">Prefer not to say</option>
                  {Array.from({ length: 10 }, (_, i) => <option key={i}>{i + 1}</option>)}
                </select>
              </label>
            </div>
          </details>
          <details className="mt-3 border-t border-hair pt-3">
            <summary className="min-h-8 font-semibold">Fair testing checklist</summary>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
              <li>Several signers, with at least one never used in training</li>
              <li>A range of skin tones, as reported by the signers</li>
              <li>Left- and right-handed signers</li>
              <li>Bright, dim and backlit rooms; plain and busy backgrounds</li>
              <li>Children and adults, only with consent</li>
            </ul>
          </details>
        </Section>

        <Section title="Prompts" aside={takes && <span className="text-sm text-soft">{counts.size} of {prompts.length} recorded</span>}>
          {!takes ? (
            <SkeletonGroup label="your recordings" className="flex flex-wrap gap-1.5">
              {Array.from({ length: 30 }, (_, i) => <Skeleton key={i} className="h-9 w-10" />)}
            </SkeletonGroup>
          ) : (
            <div className="flex max-h-72 flex-wrap gap-1.5 overflow-y-auto p-1">
              {prompts.map(({ gloss }, i) => {
                const count = counts.get(gloss);
                return (
                  <button
                    key={gloss}
                    type="button"
                    disabled={busy}
                    aria-current={i === promptIndex ? "true" : undefined}
                    aria-label={`${gloss}, ${count ? `${count} recorded` : "not recorded"}`}
                    onClick={() => {
                      recorder.cancel();
                      setPromptIndex(i);
                    }}
                    className={`inline-flex min-h-9 min-w-9 items-center justify-center gap-1 rounded-[4px] border-[1.5px] px-2 text-sm font-semibold pointer-coarse:min-h-11 ${
                      i === promptIndex ? "border-ink bg-ink text-canvas" : count ? "border-ready bg-field text-ready" : "border-line bg-field"
                    }`}
                  >
                    {count ? <Check aria-hidden className="h-3.5 w-3.5" /> : null}{gloss}{count ? <span className="font-mono text-xs">{count}</span> : null}
                  </button>
                );
              })}
            </div>
          )}
        </Section>

        <Section title="Saved recordings" aside={takes && <span className="text-sm text-soft">{takes.length} in this browser</span>}>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={save} disabled={!takes?.length || !metadata.consentGiven} className="key"><Download aria-hidden /> Export all</button>
            <button
              type="button"
              disabled={!takes?.length}
              className="key key-danger"
              onBlur={() => setConfirmDelete(false)}
              onClick={async () => {
                if (!confirmDelete) return setConfirmDelete(true);
                await clearTakes();
                setConfirmDelete(false);
                await refresh();
              }}
            >
              <Trash2 aria-hidden /> {confirmDelete ? "Really delete all?" : "Delete all"}
            </button>
          </div>
          <p className="mt-2 text-sm text-soft">Nothing is uploaded. To train, export the file and give it to ml/data_prep.py.</p>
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
