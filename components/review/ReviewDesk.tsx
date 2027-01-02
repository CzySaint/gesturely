"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Download, LogOut, Pencil, RotateCcw, Trash2, Type } from "lucide-react";
import { ClipReplay, type ReplayHandle } from "@/components/contribute/ClipReplay";
import { REVIEW } from "@/components/contribute/layout";
import { ReviewBody } from "@/components/skeletons";
import { Badge } from "@/components/ui/Badge";
import { Bar } from "@/components/ui/Bar";
import { DataRows, Section } from "@/components/ui/Layout";
import { Notice } from "@/components/ui/Notice";
import { Segmented } from "@/components/ui/Segmented";
import { FLAG_TEXT } from "@/lib/contribute/clip";
import { STATUSES, type Category, type Clip, type ReviewAction, type ReviewItem, type Status } from "@/lib/contribute/contract";
import { exportDataset } from "@/lib/contribute/exportDataset";
import { contributePrompts } from "@/lib/contribute/prompts";
import { download, formatBytes } from "@/lib/format";

interface Overview {
  counts: Partial<Record<Status, number>>;
  storage: { bytes: number; level: "ok" | "low" | "full"; warn: number; block: number };
  deletionsWaiting: number;
  exports: { id: string; createdAt: string; clips: number; withdrawn: number }[];
}
interface Opened {
  id: string;
  videoUrl: string | null;
  clip: Clip | null;
  problem: string | null;
}

const STATUS_TEXT: Record<Status, string> = { pending: "Waiting", approved: "Approved", relabelled: "Corrected", rejected: "Rejected", withdrawn: "Withdrawn" };
const STATUS_LOOK = {
  pending: { tone: "caution", icon: "busy" }, approved: { tone: "ready", icon: "ok" }, relabelled: { tone: "ready", icon: "ok" },
  rejected: { tone: "error", icon: "blocked" }, withdrawn: { tone: "off", icon: "off" },
} as const;
const CATEGORY_TEXT: Record<Category, string> = { letter: "Letter", word: "Word", not_a_sign: "Not a sign", fingerspell_phrase: "Spelled word" };
const nameOf = (category: Category, label: string) => (category === "not_a_sign" ? "Not a sign" : label);

async function ask<T>(url: string, data?: unknown): Promise<T> {
  const response = await fetch(url, data === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(answer.error ?? "The server did not answer properly."), { status: response.status });
  return answer as T;
}

export function ReviewDesk() {
  const router = useRouter();
  const [filter, setFilter] = useState({ status: "pending" as Status | "all", language: "" as "" | "asl" | "ksl", label: "", warnings: false });
  const [overview, setOverview] = useState<Overview | null>(null);
  const [list, setList] = useState<{ items: ReviewItem[]; total: number } | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [relabelling, setRelabelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const replay = useRef<ReplayHandle | null>(null);

  const item = list?.items.find(({ id }) => id === chosen) ?? null;

  const fail = useCallback((error: unknown) => {
    if ((error as { status?: number }).status === 401) return router.refresh();
    setProblem(error instanceof Error ? error.message : "Something went wrong.");
  }, [router]);

  const loadOverview = useCallback(() => ask<Overview>("/api/review/overview").then(setOverview, fail), [fail]);
  useEffect(() => void loadOverview(), [loadOverview]);

  const query = useMemo(() => {
    const search = new URLSearchParams({ status: filter.status, warnings: String(filter.warnings) });
    if (filter.language) search.set("language", filter.language);
    if (filter.label) search.set("label", filter.label);
    return search.toString();
  }, [filter]);
  const newest = useRef("");
  const loadList = useCallback(async (offset = 0) => {
    newest.current = query;
    try {
      const found = await ask<{ items: ReviewItem[]; total: number }>(`/api/review/clips?${query}&offset=${offset}`);
      // A slow answer for an older filter must not replace the current list.
      if (newest.current !== query) return;
      setList((old) => (offset && old ? { total: found.total, items: [...old.items, ...found.items.filter(({ id }) => !old.items.some((known) => known.id === id))] } : found));
      if (!offset) setChosen(found.items[0]?.id ?? null);
    } catch (error) {
      fail(error);
    }
  }, [fail, query]);
  useEffect(() => void loadList(), [loadList]);

  const wanted = useRef<string | null>(null);
  const open = useCallback(async (id: string) => {
    try {
      const { videoUrl, landmarksUrl } = await ask<{ videoUrl: string | null; landmarksUrl: string | null }>(`/api/review/clips/${id}`);
      let clip: Clip | null = null;
      let trouble = landmarksUrl ? null : "The files of this clip are deleted.";
      if (landmarksUrl) {
        try {
          const response = await fetch(landmarksUrl, { cache: "no-store" });
          if (!response.ok) throw new Error();
          clip = await response.json();
        } catch {
          trouble = "The points could not be loaded. Check the CORS rules of the bucket in docs/STORAGE_SETUP.md.";
        }
      }
      // The reviewer may already be at another clip.
      if (wanted.current === id) setOpened({ id, videoUrl, clip, problem: trouble });
    } catch (error) {
      fail(error);
    }
  }, [fail]);
  useEffect(() => {
    setRelabelling(false);
    setOpened(null);
    wanted.current = chosen;
    if (chosen) void open(chosen);
  }, [chosen, open]);
  const shown = opened && opened.id === chosen ? opened : null;

  const decide = useCallback(async (action: ReviewAction) => {
    if (!item || busy || item.status === "withdrawn") return;
    setBusy(true);
    setProblem(null);
    try {
      const { item: changed } = await ask<{ item: ReviewItem }>(`/api/review/clips/${item.id}`, action);
      setRelabelling(false);
      const items = list!.items.map((entry) => (entry.id === changed.id ? changed : entry));
      if (action.action === "fingerspelling") return setList({ ...list!, items });
      // Go on with the next clip. In the waiting list, the decided one leaves.
      const at = items.findIndex(({ id }) => id === changed.id);
      const stays = filter.status === "all" || filter.status === changed.status;
      const left = stays ? items : items.filter(({ id }) => id !== changed.id);
      setList({ items: left, total: list!.total - (stays ? 0 : 1) });
      setChosen((stays ? left[at + 1] : left[at])?.id ?? left[left.length - 1]?.id ?? null);
      if (stays && at === left.length - 1) void open(changed.id);
      if (!left.length && list!.total > 1) void loadList();
      void loadOverview();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }, [busy, fail, filter.status, item, list, loadList, loadOverview, open]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || target.closest("input, select, textarea")) return;
      if (event.code === "Space") {
        if (target.closest("button, a, summary")) return;
        event.preventDefault();
        return replay.current?.restart();
      }
      if (!item || !shown) return;
      const key = event.key.toLowerCase();
      if (key === "a") void decide({ action: "approve" });
      else if (key === "r") void decide({ action: "reject" });
      else if (key === "f") void decide({ action: "fingerspelling", value: !item.isFingerspelling });
      else if (key === "e") {
        event.preventDefault();
        setRelabelling(true);
      } else if (key === "escape") setRelabelling(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [decide, item, shown]);

  const runExport = async () => {
    setProblem(null);
    setExporting("Starting");
    try {
      await exportDataset(filter.language || null, ask, (done, total) => setExporting(`${done} of ${total}`));
      void loadOverview();
    } catch (error) {
      fail(error);
    } finally {
      setExporting(null);
    }
  };
  const removalList = async (id: string) => {
    try {
      const { removed } = await ask<{ removed: string[] }>(`/api/review/exports/${id}?withdrawn=1`);
      download(`gesturely-remove-from-${id.slice(0, 8)}.json`, [JSON.stringify({ export: id, removeClips: removed }, null, 2)]);
    } catch (error) {
      fail(error);
    }
  };
  const signOut = async () => {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
    router.refresh();
  };

  if (!overview || !list) {
    return problem ? <div className="max-w-2xl pb-16"><Notice kind="error" title="Not loaded"><p>{problem}</p></Notice></div> : <ReviewBody />;
  }
  const { storage } = overview;
  const gone = item?.status === "withdrawn";

  return (
    <div className={REVIEW.grid}>
      <div className={`${REVIEW.list} space-y-7`}>
        <Section title="Clips" aside={<span className="text-sm text-soft">{list.total} found</span>}>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-sm">Status
                <select value={filter.status} onChange={(event) => setFilter({ ...filter, status: event.target.value as Status | "all" })} className="field mt-1">
                  {STATUSES.map((status) => <option key={status} value={status}>{STATUS_TEXT[status]} ({overview.counts[status] ?? 0})</option>)}
                  <option value="all">All</option>
                </select>
              </label>
              <LabelPick language={filter.language} value={filter.label} onChange={(label) => setFilter({ ...filter, label })} />
            </div>
            <Segmented label="Language" hideLabel value={filter.language} onChange={(language) => setFilter({ ...filter, language, label: "" })} options={[{ value: "", label: "Both" }, { value: "asl", label: "ASL" }, { value: "ksl", label: "KSL" }]} />
            <label className="flex min-h-9 items-center gap-2.5 text-sm">
              <input type="checkbox" checked={filter.warnings} onChange={(event) => setFilter({ ...filter, warnings: event.target.checked })} className="h-5 w-5 accent-ink" /> Only with quality warnings
            </label>
          </div>
          <ul className="mt-3 max-h-[24rem] overflow-y-auto border-y border-hair">
            {list.items.map((entry) => (
              <li key={entry.id} className="border-b border-hair last:border-0">
                <button type="button" aria-current={entry.id === chosen ? "true" : undefined} onClick={() => setChosen(entry.id)} className={`flex min-h-12 w-full items-center justify-between gap-3 px-2.5 py-1.5 text-left ${entry.id === chosen ? "bg-ink text-canvas" : "hover:bg-panel"}`}>
                  <span className="min-w-0"><strong className="block truncate">{nameOf(entry.category, entry.label)}</strong><span className={`text-xs ${entry.id === chosen ? "" : "text-soft"}`}>{entry.language.toUpperCase()}, {new Date(entry.createdAt).toLocaleDateString()}</span></span>
                  <span className={`shrink-0 text-right text-xs ${entry.id === chosen ? "" : "text-soft"}`}>{STATUS_TEXT[entry.status]}{entry.qualityFlags.length > 0 && <span className="block">{entry.qualityFlags.length === 1 ? "1 warning" : `${entry.qualityFlags.length} warnings`}</span>}</span>
                </button>
              </li>
            ))}
          </ul>
          {!list.items.length && <p className="mt-3 text-sm text-soft">{filter.status === "pending" ? "Nothing is waiting for review." : "No clip matches these filters."}</p>}
          {list.items.length < list.total && list.items.length > 0 && <button type="button" className="key mt-2 w-full" onClick={() => void loadList(list.items.length)}>Show more</button>}
        </Section>

        <Section title="Training export">
          <p className="text-sm text-soft">Approved and corrected clips as points, with a random signer number and nothing else about the person. {filter.language ? `${filter.language.toUpperCase()} only.` : "Both languages."}</p>
          <button type="button" className="key mt-3 w-full" disabled={exporting !== null || !((overview.counts.approved ?? 0) + (overview.counts.relabelled ?? 0))} onClick={() => void runExport()}>
            <Download aria-hidden /> {exporting ? `Exporting, ${exporting}` : "Export dataset"}
          </button>
          {overview.exports.length > 0 && (
            <ul className="mt-3 text-sm">
              {overview.exports.map(({ id, createdAt, clips, withdrawn }) => (
                <li key={id} className="border-t border-hair py-2">
                  {new Date(createdAt).toLocaleString()}, {clips === 1 ? "1 clip" : `${clips} clips`}
                  {withdrawn > 0 && <span className="mt-1 block text-error">{withdrawn} withdrawn since. Remove from every copy. <button type="button" className="link" onClick={() => void removalList(id)}>Save the list</button></span>}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Storage">
          <DataRows rows={[["Used", `${formatBytes(storage.bytes)} of ${formatBytes(storage.block)}`], ["Files still to delete", overview.deletionsWaiting]]} />
          <div className="mt-2"><Bar label="Storage used" share={Math.min(1, storage.bytes / storage.block)} /></div>
          {storage.level !== "ok" && <p className="mt-2 text-sm text-error">{storage.level === "full" ? "Full: new uploads are refused." : "Almost full: review and export soon."}</p>}
          <button type="button" className="key mt-4" onClick={() => void signOut()}><LogOut aria-hidden /> Sign out</button>
        </Section>
      </div>

      <section aria-label="Clip" className={REVIEW.desk}>
        {problem && <Notice kind="error" title="That did not work"><p>{problem}</p></Notice>}
        {!item ? (
          <p className="border-t-[1.5px] border-ink pt-4 text-lg">{list.total ? "Choose a clip." : "No clips to show here."}</p>
        ) : (
          <>
            <div className="optic flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-[6px] px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm text-soft">{CATEGORY_TEXT[item.category]} in {item.language.toUpperCase()}{item.label !== item.promptedLabel && `, asked for ${item.promptedLabel === "_" ? "no sign" : item.promptedLabel}`}</p>
                <h2 className="text-3xl [overflow-wrap:anywhere] sm:text-4xl">{nameOf(item.category, item.label)}</h2>
              </div>
              <div className="flex flex-wrap gap-2"><Badge {...STATUS_LOOK[item.status]}>{STATUS_TEXT[item.status]}</Badge></div>
            </div>

            <div className={shown ? "" : "opacity-60"} aria-busy={!shown}>
              <ClipReplay
                handle={replay}
                videoUrl={shown?.videoUrl ?? null}
                clip={shown?.clip ?? null}
                mirrored={shown?.clip?.cameraFacing === "user"}
                split={REVIEW}
                // Addresses expire after five minutes, so a failed video gets a fresh one.
                onVideoError={() => setProblem("The video did not load. Its address lasts five minutes, or this browser cannot play the format. Press Open again.")}
              />
            </div>
            {shown?.problem && <Notice kind="caution" title="Nothing to play"><p>{shown.problem}</p></Notice>}

            {relabelling ? (
              <Relabel item={item} busy={busy} onCancel={() => setRelabelling(false)} onSave={(category, label) => void decide({ action: "relabel", category, label })} />
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <button type="button" className="key key-go" disabled={busy || gone || !shown?.clip} onClick={() => void decide({ action: "approve" })}><Check aria-hidden /> Approve (A)</button>
                <button type="button" className="key key-danger" disabled={busy || gone} onClick={() => void decide({ action: "reject" })}><Trash2 aria-hidden /> Reject (R)</button>
                <button type="button" className="key" disabled={busy || gone || !shown?.clip} onClick={() => setRelabelling(true)}><Pencil aria-hidden /> Correct (E)</button>
                <button type="button" className="key" disabled={busy || gone} aria-pressed={item.isFingerspelling} onClick={() => void decide({ action: "fingerspelling", value: !item.isFingerspelling })}><Type aria-hidden /> {item.isFingerspelling ? "Spelling" : "Not spelling"} (F)</button>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <button type="button" className="key" onClick={() => replay.current?.restart()}><RotateCcw aria-hidden /> Replay (space bar)</button>
              <button type="button" className="key" onClick={() => { setProblem(null); void open(item.id); }}>Open again</button>
              <p className="text-sm text-soft">{item.keepVideo ? "The signer allows keeping the video. Rejecting still deletes it." : "Any decision deletes the video."}</p>
            </div>
            <div className="grid gap-x-8 sm:grid-cols-2">
              <DataRows rows={[["Length", `${(item.durationMs / 1000).toFixed(1)} s`], ["Frames with points", item.frameCount], ["Received", new Date(item.createdAt).toLocaleString()]]} />
              <DataRows rows={[["Warnings", item.qualityFlags.map((flag) => FLAG_TEXT[flag]).join(", ") || "None"], ["Signer", item.signerHash.slice(0, 8)], ["Note", item.reviewNote ?? "None"]]} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}

const choices = (language: "asl" | "ksl") => contributePrompts(language).filter((prompt, i, all) => all.findIndex((other) => other.category === prompt.category && other.label === prompt.label) === i);

function LabelPick({ language, value, onChange }: { language: "" | "asl" | "ksl"; value: string; onChange: (next: string) => void }) {
  const labels = useMemo(() => [...new Set((language ? [language] : (["asl", "ksl"] as const)).flatMap((name) => choices(name).map(({ label }) => label)))].sort(), [language]);
  return (
    <label className="block text-sm">Sign
      <select value={value} onChange={(event) => onChange(event.target.value)} className="field mt-1">
        <option value="">All</option>
        {labels.map((label) => <option key={label} value={label}>{label === "_" ? "Not a sign" : label}</option>)}
      </select>
    </label>
  );
}

function Relabel({ item, busy, onSave, onCancel }: { item: ReviewItem; busy: boolean; onSave: (category: Category, label: string) => void; onCancel: () => void }) {
  const list = useMemo(() => choices(item.language), [item.language]);
  const [value, setValue] = useState(`${item.category}:${item.label}`);
  const field = useRef<HTMLSelectElement | null>(null);
  useEffect(() => field.current?.focus(), []);
  const [category, label] = [value.slice(0, value.indexOf(":")) as Category, value.slice(value.indexOf(":") + 1)];
  return (
    <form
      onSubmit={(event) => { event.preventDefault(); onSave(category, label); }}
      onKeyDown={(event) => event.key === "Escape" && onCancel()}
      className="flex flex-wrap items-end gap-2"
    >
      <label className="min-w-0 flex-1 text-sm">What the clip really shows
        <select ref={field} value={value} onChange={(event) => setValue(event.target.value)} className="field mt-1">
          {(Object.keys(CATEGORY_TEXT) as Category[]).map((name) => (
            <optgroup key={name} label={CATEGORY_TEXT[name]}>
              {list.filter((prompt) => prompt.category === name).map((prompt) => <option key={prompt.label} value={`${name}:${prompt.label}`}>{nameOf(name, prompt.label)}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <button type="submit" className="key key-go" disabled={busy || (category === item.category && label === item.label)}>Save correction</button>
      <button type="button" className="key" onClick={onCancel}>Cancel</button>
    </form>
  );
}
