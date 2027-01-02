"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, RotateCcw, SkipForward, Square, SwitchCamera } from "lucide-react";
import { RECORD } from "@/components/record";
import { RecordOverlay } from "@/components/RecordOverlay";
import { Bar } from "@/components/ui/Bar";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Layout";
import { Viewfinder } from "@/components/Viewfinder";
import { FLAG_TEXT } from "@/lib/contribute/clip";
import type { Category, ContributeStatus } from "@/lib/contribute/contract";
import { contributePrompts } from "@/lib/contribute/prompts";
import { clearQueue } from "@/lib/contribute/queue";
import { useClipRecorder, type ClipState, type RecordedClip } from "@/lib/contribute/useClipRecorder";
import { useUploads } from "@/lib/contribute/useUploads";
import { formatBytes, percent } from "@/lib/format";
import { framingHint } from "@/lib/framing";
import type { TrackerPacket } from "@/lib/tracking";
import { useGestureTracker } from "@/lib/useGestureTracker";
import { ClipReplay } from "./ClipReplay";

const GROUPS: { category: Category; title: string }[] = [
  { category: "letter", title: "Letters" },
  { category: "word", title: "Words" },
  { category: "not_a_sign", title: "Not a sign" },
  { category: "fingerspell_phrase", title: "Spelled words" },
];
const ASK: Record<Category, string> = { letter: "Sign this letter", word: "Sign this word", not_a_sign: "Do this, without signing", fingerspell_phrase: "Spell this" };
const keyOf = ({ category, label }: { category: string; label: string }) => `${category}:${label}`;

export function Studio({ contributor, local, onLeave, onLocked }: {
  contributor: NonNullable<ContributeStatus["contributor"]>;
  local: boolean;
  onLeave: () => void;
  onLocked: () => void;
}) {
  const { language } = contributor;
  const prompts = useMemo(() => contributePrompts(language), [language]);
  const [counts, setCounts] = useState(contributor.counts);
  /** The list starts with what this person has not sent yet */
  const [index, setIndex] = useState(() => Math.max(0, prompts.findIndex((prompt) => !contributor.counts[keyOf(prompt)])));
  const [note, setNote] = useState<string | null>(null);
  const prompt = prompts[index];

  const onPacket = useRef<(packet: TrackerPacket) => void>(() => {});
  const tracker = useGestureTracker({ stage: "words", onPacket: (packet) => onPacket.current(packet) });
  const { cameraActive, cameraFacing, trackingState, videoRef } = tracker;
  const tracking = trackingState === "tracking";
  const stream = useCallback(() => (videoRef.current?.srcObject as MediaStream | null) ?? null, [videoRef]);
  const recorder = useClipRecorder({ tracking, stream, cameraFacing });
  onPacket.current = recorder.onPacket;
  const { state } = recorder;
  const busy = state.phase === "countdown" || state.phase === "recording";
  const mirrored = cameraFacing === "user";

  const uploads = useUploads({
    active: true,
    onLocked,
    onSent: (key) => setCounts((old) => ({ ...old, [key]: (old[key] ?? 0) + 1 })),
  });
  const sent = Object.values(counts).reduce((sum, count) => sum + count, 0);

  const go = (to: number) => {
    recorder.cancel();
    setIndex(to);
  };
  const next = () => go((index + 1) % prompts.length);
  const record = () => {
    if (tracking && !busy) recorder.start(prompt, language);
  };
  const keep = async (recorded: RecordedClip) => {
    try {
      await uploads.add(recorded);
      setNote(null);
      next();
    } catch {
      setNote("This browser could not keep the clip, perhaps because its storage is full. Free some space and try again.");
    }
  };
  const leave = async () => {
    tracker.stopCamera();
    await clearQueue().catch(() => {});
    onLeave();
  };
  const problem = recorder.error ?? note;

  return (
    <div className={RECORD.grid}>
      <section aria-label="Recording studio" className={RECORD.booth}>
        <div className={RECORD.prompt}>
          <div className="min-w-0">
            <p className="text-sm text-soft">{ASK[prompt.category]}</p>
            <h2 className={`[overflow-wrap:anywhere] ${prompt.category === "not_a_sign" ? "text-2xl sm:text-3xl" : "text-4xl sm:text-5xl"}`}>{prompt.title}</h2>
          </div>
          <p className="max-w-[18rem] text-sm text-soft sm:text-right">{prompt.hint}</p>
        </div>

        <Viewfinder
          tracker={tracker}
          mirrored={mirrored}
          className={RECORD.picture}
          frame="inset-x-[14%] bottom-[5%] top-[3.25rem]"
          off="Press Start camera. Nothing is recorded until you press Record, and nothing is sent until you press Keep and send."
        >
          {tracking && state.phase === "idle" && (
            <p role="status" className="absolute inset-x-0 bottom-0 bg-black px-4 py-2 text-lg font-bold">{framingHint(tracker.packet, true)}</p>
          )}
          {state.phase === "countdown" && <RecordOverlay state={{ phase: "countdown", label: prompt.title, secondsLeft: state.secondsLeft }} motion />}
          {state.phase === "recording" && <RecordingBand state={state} title={prompt.title} />}
          {state.phase === "review" && (
            <div className="absolute inset-0 flex flex-col bg-black">
              <p className="px-4 py-2">
                <strong className="text-lg">Replay of {state.recorded.prompt.title}</strong>{" "}
                <span className="text-sm text-soft">{(state.recorded.durationMs / 1000).toFixed(1)} s, {formatBytes(state.recorded.video.size)}. Send it only if the sign is right.</span>
                {state.recorded.flags.length > 0 && <span className="block text-sm text-caution">Worth re-recording: {state.recorded.flags.map((flag) => FLAG_TEXT[flag].toLowerCase()).join(", ")}</span>}
              </p>
              <LocalReplay recorded={state.recorded} mirrored={mirrored} />
            </div>
          )}
        </Viewfinder>

        {state.phase === "review" ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr]">
            <button type="button" onClick={() => void keep(state.recorded)} className="key key-go max-sm:col-span-2"><Check aria-hidden /> Keep and send</button>
            <button type="button" onClick={record} className="key" disabled={!tracking}><RotateCcw aria-hidden /> Re-record</button>
            <button type="button" onClick={next} className="key"><SkipForward aria-hidden /> Skip</button>
          </div>
        ) : (
          <div className={RECORD.keys}>
            {state.phase === "recording" ? (
              <button type="button" onClick={recorder.stop} className="key key-go"><Square aria-hidden /> Done</button>
            ) : cameraActive ? (
              <button type="button" onClick={record} disabled={!tracking || busy} className="key key-go">Record</button>
            ) : (
              <button type="button" onClick={() => void tracker.startCamera("user")} disabled={tracker.cameraStarting} className="key key-go"><Camera aria-hidden /> {tracker.cameraStarting ? "Starting…" : "Start camera"}</button>
            )}
            <button type="button" onClick={next} disabled={busy} className="key"><SkipForward aria-hidden /> Skip</button>
          </div>
        )}
        {cameraActive && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="key" disabled={busy} onClick={tracker.stopCamera}><Square aria-hidden /> Stop camera</button>
            <button type="button" className="key" disabled={busy} onClick={() => void tracker.startCamera(mirrored ? "environment" : "user")}><SwitchCamera aria-hidden /> Switch camera</button>
          </div>
        )}
        {problem && <Notice kind="error" title="Not recorded"><p>{problem}</p></Notice>}
      </section>

      <div className={RECORD.side}>
        <Section title="Sent" aside={<span className="text-sm text-soft">{sent === 1 ? "1 clip" : `${sent} clips`}</span>}>
          {uploads.progress !== null ? (
            <div>
              <p className="text-sm">Sending, {percent(uploads.progress)}{uploads.waiting > 1 && `, ${uploads.waiting - 1} more waiting`}</p>
              <div className="mt-1.5"><Bar label="Sending the clip" share={uploads.progress} /></div>
            </div>
          ) : uploads.waiting > 0 ? (
            <Notice kind="caution" title={uploads.waiting === 1 ? "1 clip not sent yet" : `${uploads.waiting} clips not sent yet`} action={<button type="button" className="key" onClick={() => void uploads.retry()}><RotateCcw aria-hidden /> Try now</button>}>
              <p>{uploads.problem ?? "Waiting to be sent."} Keep this page open.</p>
            </Notice>
          ) : (
            <p className="text-sm text-soft">{uploads.problem ?? (sent ? "Everything you kept has been sent. A reviewer checks each clip before it is used." : "Clips you keep are sent right away, video and points.")}</p>
          )}
          {local && <p className="mt-2 text-sm text-caution">Test copy: clips stay in a folder on the computer that runs this page. Nothing goes to Cloudflare or Neon.</p>}
        </Section>

        <Section title="Prompts" aside={<span className="text-sm text-soft">{language.toUpperCase()}, most needed first</span>}>
          <div className="max-h-[26rem] space-y-4 overflow-y-auto p-1">
            {GROUPS.map(({ category, title }) => (
              <div key={category}>
                {prompts.some((entry) => entry.category === category) && <h3 className="mb-1.5 text-sm text-soft">{title}</h3>}
                <div className="flex flex-wrap gap-1.5">
                  {prompts.map((entry, i) => entry.category === category && (
                    <button
                      key={`${entry.label}${entry.title}`}
                      type="button"
                      disabled={busy}
                      aria-current={i === index ? "true" : undefined}
                      onClick={() => go(i)}
                      className={`inline-flex min-h-9 min-w-9 items-center justify-center gap-1 rounded-[4px] border-[1.5px] px-2 text-sm font-semibold pointer-coarse:min-h-11 ${
                        i === index ? "border-ink bg-ink text-canvas" : category !== "not_a_sign" && counts[keyOf(entry)] ? "border-ready bg-field text-ready" : "border-line bg-field"
                      }`}
                    >
                      {category !== "not_a_sign" && counts[keyOf(entry)] ? <><Check aria-hidden className="h-3.5 w-3.5" /><span className="sr-only">Sent: </span></> : null}{entry.title}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Your choice stays open">
          <p className="text-sm text-soft">You can stop now and come back in this browser. You can also delete everything you sent.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/contribute/withdraw" className="key">Withdraw</Link>
            <button type="button" className="key" disabled={busy} onClick={() => void leave()}>Someone else will record</button>
          </div>
          {uploads.waiting > 0 && <p className="mt-2 text-sm text-caution">If someone else records, clips that were not sent yet are deleted.</p>}
        </Section>
      </div>
    </div>
  );
}

function RecordingBand({ state, title }: { state: Extract<ClipState, { phase: "recording" }>; title: string }) {
  return (
    <div className="absolute inset-0 border-[6px] border-error">
      <p role="status" className="absolute inset-x-0 bottom-0 flex flex-wrap items-baseline justify-between gap-x-4 bg-black px-4 py-2">
        <strong className="text-2xl">Recording {title}</strong>
        <span className="text-sm text-soft">{state.untilPause ? "Pause to finish" : `Stops after ${state.maxMs / 1000} s`}</span>
      </p>
    </div>
  );
}

function LocalReplay({ recorded, mirrored }: { recorded: RecordedClip; mirrored: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const made = URL.createObjectURL(recorded.video);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [recorded]);
  return url ? <ClipReplay videoUrl={url} clip={recorded.clip} mirrored={mirrored} /> : null;
}
