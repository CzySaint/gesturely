"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { Upload } from "lucide-react";
import {
  confusedPairs,
  groupTrials,
  METRICS,
  readResultFile,
  type Experiment,
  type Matrix,
  type Metric,
  type Pair,
  type Scores,
  type Trial,
} from "@/lib/experiments";
import { formatBytes, formatMs, NONE, percent } from "@/lib/format";
import { Badge } from "./ui/Badge";
import { DataRows, Section } from "./ui/Layout";
import { Notice } from "./ui/Notice";
import { Segmented } from "./ui/Segmented";

interface Loaded {
  /** File the training runs came from */
  source: string | null;
  rows: Experiment[];
  scores: { file: string; title: string; scores: Scores }[];
  confusion: { file: string; matrix: Matrix | null; pairs: Pair[] } | null;
  notes: string[];
}

/** Horizontal bars in one color, because every bar is the same kind of thing. */
function Bars({ rows }: { rows: { key: string; name: string; share: number; value: string; detail: string }[] }) {
  return (
    <ul>
      {rows.map(({ key, name, share, value, detail }) => (
        <li
          key={key}
          tabIndex={0}
          className="group relative grid grid-cols-[minmax(0,1fr)_3.5rem] items-center gap-x-3 border-t border-hair py-1.5 text-sm sm:grid-cols-[13rem_minmax(0,1fr)_3.5rem]"
        >
          <span className="col-span-2 [overflow-wrap:anywhere] sm:col-span-1">{name}</span>
          <span aria-hidden className="h-4">
            <span className="block h-full origin-left rounded-r-[4px] bg-data" style={{ width: `${share * 100}%` }} />
          </span>
          <span className="text-right font-mono text-xs">{value}</span>
          <span className="pointer-events-none absolute right-16 top-full z-10 hidden max-w-[90%] rounded-[4px] bg-ink px-2.5 py-1.5 text-xs text-canvas group-hover:block group-focus-visible:block">
            {detail}
          </span>
        </li>
      ))}
    </ul>
  );
}

const SHOWN = 12;
const STAGES = { letters: "Letters", words: "Signs" } as const;

function Trials({ trials, metric }: { trials: Trial[]; metric: Metric }) {
  const sorted = [...trials].sort((a, b) => b[metric] - a[metric]);
  return (
    <div>
      <h3 className="mb-1">{STAGES[trials[0].stage]}, {METRICS[metric]}</h3>
      <Bars
        rows={sorted.slice(0, SHOWN).map((trial) => ({
          key: trial.key,
          name: trial.name,
          share: trial[metric],
          value: percent(trial[metric], 1),
          detail:
            trial.folds.length > 1
              ? `Average of ${trial.folds.length} groups of signers: ${trial.folds.map((fold) => percent(fold[metric], 1)).join(", ")}`
              : "Tested on one group of signers",
        }))}
      />
      {sorted.length > SHOWN && <p className="mt-1 text-sm text-soft">The best {SHOWN} of {sorted.length}. The table has the rest.</p>}
    </div>
  );
}

function TrialTable({ trials }: { trials: Trial[] }) {
  const average = (values: (number | undefined)[]) => {
    const known = values.filter((value) => value !== undefined);
    return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
  };
  return (
    <div tabIndex={0} role="group" aria-label="All training runs" className="mt-2 max-h-80 overflow-auto border-y border-hair">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-soft">
            {["For", "Model", "Input", "Groups", "Top-1", "Top-3", "Macro-F1", "Size", "Time on CPU"].map((name) => (
              <th key={name} scope="col" className="whitespace-nowrap py-1.5 pr-5 font-normal">{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {trials.map((trial) => {
            const bytes = average(trial.folds.map((fold) => fold.int8Bytes));
            return (
              <tr key={trial.key} className="border-t border-hair">
                <td className="py-1.5 pr-5">{STAGES[trial.stage]}</td>
                <td className="whitespace-nowrap py-1.5 pr-5">{trial.name}</td>
                <td className="whitespace-nowrap py-1.5 pr-5">{trial.features}</td>
                {[
                  String(trial.folds.length),
                  ...(Object.keys(METRICS) as Metric[]).map((metric) => percent(trial[metric], 1)),
                  bytes === null ? NONE : formatBytes(bytes),
                  formatMs(average(trial.folds.map((fold) => fold.cpuMs))),
                ].map((value, i) => <td key={i} className="whitespace-nowrap py-1.5 pr-5 font-mono text-xs">{value}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const LARGEST_GRID = 30;

/** Every answer against the truth. Darker means a larger share of that sign's examples. */
function Grid({ labels, matrix }: Matrix) {
  const [cell, setCell] = useState<{ t: number; p: number } | null>(null);
  const totals = matrix.map((row) => row.reduce((sum, count) => sum + count, 0));
  const size = labels.length;
  const share = ({ t, p }: { t: number; p: number }) => (totals[t] ? matrix[t][p] / totals[t] : 0);
  return (
    <div>
      <h3>Every answer</h3>
      <p className="mb-2 min-h-10 text-sm text-soft">
        {cell
          ? `${labels[cell.t]} was read as ${labels[cell.p]} ${matrix[cell.t][cell.p]} of ${totals[cell.t]} times (${percent(share(cell), 1)}).`
          : "Rows are the real sign, columns are the answer. Darker means more often. Point at a square to read it."}
      </p>
      <svg
        viewBox={`-1.6 -1.6 ${size + 1.7} ${size + 1.7}`}
        role="img"
        aria-label="Grid of real signs against answers. The list of mix-ups has the same mistakes as text."
        className="w-full max-w-xl bg-panel"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const unit = box.width / (size + 1.7);
          const p = Math.floor((event.clientX - box.left) / unit - 1.6);
          const t = Math.floor((event.clientY - box.top) / unit - 1.6);
          setCell(p >= 0 && t >= 0 && p < size && t < size ? { t, p } : null);
        }}
        onPointerLeave={() => setCell(null)}
      >
        {labels.map((label, i) => (
          <g key={label} className="fill-soft" fontSize={size > 12 && label.length > 2 ? 0.34 : 0.62}>
            <text x={-0.2} y={i + 0.7} textAnchor="end">{label}</text>
            <text x={i + 0.5} y={-0.3} textAnchor="middle">{label}</text>
          </g>
        ))}
        {matrix.map((row, t) =>
          row.map((count, p) => count > 0 && (
            <rect key={`${t}-${p}`} x={p + 0.04} y={t + 0.04} width={0.92} height={0.92} className="fill-data" opacity={0.12 + 0.88 * share({ t, p })} />
          ))
        )}
        {cell && <rect x={cell.p} y={cell.t} width={1} height={1} fill="none" className="stroke-ink" strokeWidth={0.09} />}
      </svg>
    </div>
  );
}

const EMPTY: Loaded = { source: null, rows: [], scores: [], confusion: null, notes: [] };

/** Training results from files the run wrote. Empty until a real file is opened. */
export function ResultsViewer({ built }: { built: Experiment[] }) {
  const [loaded, setLoaded] = useState<Loaded>(EMPTY);
  const [metric, setMetric] = useState<Metric>("macroF1");
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement | null>(null);

  const open = async (files: FileList | null) => {
    if (!files?.length) return;
    const next: Loaded = { ...loaded, scores: [...loaded.scores], notes: [] };
    for (const file of files) {
      try {
        const result = readResultFile(await file.text());
        if (result.kind === "experiments") {
          next.source = file.name;
          next.rows = result.rows;
          if (result.skipped) next.notes.push(`${file.name}: ${result.skipped} lines left out. They are damaged or not from real data.`);
        } else if (result.kind === "scores") {
          next.scores = [...next.scores.filter((entry) => entry.file !== file.name), { file: file.name, title: result.title, scores: result.scores }];
          if (result.matrix) next.confusion = { file: file.name, matrix: result.matrix, pairs: confusedPairs(result.matrix) };
        } else if (result.kind === "matrix") {
          next.confusion = { file: file.name, matrix: result.matrix, pairs: confusedPairs(result.matrix) };
        } else if (!next.confusion?.matrix) {
          // A full matrix already holds these pairs.
          next.confusion = { file: file.name, matrix: null, pairs: result.pairs.slice(0, 10) };
        }
      } catch (error) {
        next.notes.push(`${file.name}: ${error instanceof Error ? error.message : "could not be read."}`);
      }
    }
    setLoaded(next);
  };

  const { scores, confusion, notes } = loaded;
  const rows = loaded.source ? loaded.rows : built;
  const source = loaded.source ?? (built.length ? "ml/experiments.jsonl, when this site was built" : null);
  const trials = useMemo(() => groupTrials(rows), [rows]);
  const empty = !rows.length && !scores.length && !confusion;
  const most = Math.max(1, ...(confusion?.pairs.map(({ count }) => count) ?? []));
  const byStage = (["letters", "words"] as const).map((stage) => trials.filter((trial) => trial.stage === stage)).filter((list) => list.length);

  const heading = (name: string, file: ReactNode) => (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4"><h3 className="text-lg">{name}</h3><span className="text-sm text-soft">{file}</span></div>
  );

  return (
    <Section title="Training results" aside={empty && <Badge tone="caution" icon="untrained">No Kaggle output downloaded yet</Badge>}>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          void open(event.dataTransfer.files);
        }}
        className={`flex flex-wrap items-center justify-between gap-4 border-[1.5px] border-dashed px-4 ${empty ? "py-8" : "py-3"} ${over ? "border-ink bg-field" : "border-line bg-panel"}`}
      >
        <div className="max-w-2xl">
          <p className="font-semibold">{empty ? "Kaggle run not imported yet" : "Open more results"}</p>
          <p className="text-sm text-soft">
            Drop files from ml/runs/kaggle/ here: experiments.jsonl, evaluation.json, a model card, confusion-matrix.json or
            top-confused-pairs.json. They are read in this browser and not uploaded.
          </p>
        </div>
        <button type="button" className="key" onClick={() => picker.current?.click()}><Upload aria-hidden /> Choose files</button>
        <input
          ref={picker}
          type="file"
          multiple
          accept=".json,.jsonl,application/json"
          aria-label="Training result files"
          className="hidden"
          onChange={(event) => {
            void open(event.target.files).finally(() => (event.target.value = ""));
          }}
        />
      </div>

      {notes.length > 0 && (
        <div className="mt-3">
          <Notice kind="error" title="Some results are not shown"><ul>{notes.map((note) => <li key={note}>{note}</li>)}</ul></Notice>
        </div>
      )}

      {scores.length > 0 && (
        <div className="mt-8">
          {heading("Final test", "Signers the model never saw")}
          <div className="grid gap-x-12 gap-y-6 md:grid-cols-2">
            {scores.map(({ file, title, scores: s }) => (
              <div key={file}>
                <p className="mb-1 font-semibold">{title} <span className="text-sm font-normal text-soft">{file}</span></p>
                <DataRows
                  rows={[
                    ["Top-1", percent(s.top1, 1)],
                    ["Top-3", percent(s.top3, 1)],
                    ["Macro-F1", percent(s.macroF1, 1)],
                    ["Simple baseline, macro-F1", s.baseline ? percent(s.baseline.macroF1, 1) : NONE],
                    ["Tested on", `${s.samples} examples, ${s.signers} signers`],
                    ["Weakest", s.worstClass && s.worstClassF1 !== undefined ? `${s.worstClass}, F1 ${percent(s.worstClassF1, 1)}` : NONE],
                  ]}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {trials.length > 0 && (
        <div className="mt-8">
          {heading("Training runs", source)}
          <p className="mb-3 max-w-prose text-sm text-soft">
            Scores on validation signers, used to choose a model. They are not the final test.
          </p>
          <Segmented
            label="Score to compare"
            hideLabel
            value={metric}
            onChange={setMetric}
            options={(Object.keys(METRICS) as Metric[]).map((value) => ({ value, label: METRICS[value] }))}
          />
          <div className="mt-4 grid gap-x-12 gap-y-8 lg:grid-cols-2">
            {byStage.map((list) => <Trials key={list[0].stage} trials={list} metric={metric} />)}
          </div>
          <details className="mt-4">
            <summary className="min-h-8 font-semibold">All runs as a table</summary>
            <TrialTable trials={trials} />
          </details>
        </div>
      )}

      {confusion && (
        <div className="mt-8">
          {heading("Most common mix-ups", confusion.file)}
          <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
            {confusion.pairs.length ? (
              <Bars
                rows={confusion.pairs.map((pair) => ({
                  key: `${pair.true}-${pair.predicted}`,
                  name: `${pair.true} read as ${pair.predicted}`,
                  share: pair.count / most,
                  value: String(pair.count),
                  detail: `${pair.true} was read as ${pair.predicted} ${pair.count} times`,
                }))}
              />
            ) : (
              <p>This file holds no mistakes.</p>
            )}
            {confusion.matrix &&
              (confusion.matrix.labels.length <= LARGEST_GRID ? (
                <Grid {...confusion.matrix} />
              ) : (
                <p className="text-sm text-soft">With {confusion.matrix.labels.length} signs the full grid is too small to read, so only the mix-ups are listed.</p>
              ))}
          </div>
        </div>
      )}
    </Section>
  );
}
