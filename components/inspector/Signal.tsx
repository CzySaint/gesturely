"use client";

import { useState } from "react";

const W = 220;
const H = 40;

/** One measured signal over the last ten seconds. Gaps are moments without a hand. */
export function Signal({ name, unit, values, max, limit }: {
  name: string;
  unit: string;
  values: (number | null)[];
  /** Top of the scale. Grows if a reading is higher. */
  max: number;
  limit?: { value: number; meaning: string };
}) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(max, ...values.map((value) => value ?? 0));
  const x = (i: number) => (values.length > 1 ? (i / (values.length - 1)) * W : W);
  const y = (value: number) => H - 2 - (Math.max(0, value) / top) * (H - 4);
  // A break in the data must be a break in the line.
  const lines: string[] = [];
  let line = "";
  values.forEach((value, i) => {
    if (value === null) {
      if (line) lines.push(line);
      line = "";
    } else line += `${x(i).toFixed(1)},${y(value).toFixed(1)} `;
  });
  if (line) lines.push(line);

  const latest = values.at(-1) ?? null;
  const shown = hover === null ? latest : values[hover];
  return (
    <figure className="border-t border-hair py-2">
      <figcaption className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-soft">{name}</span>
        <span className="font-mono text-xs">{shown === null ? "No hand" : `${shown.toFixed(2)} ${unit}`}</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${name}, last ten seconds. ${latest === null ? "No hand now." : `Now ${latest.toFixed(2)} ${unit}.`}`}
        className="mt-1 h-10 w-full overflow-visible"
        onPointerMove={({ currentTarget, clientX }) => {
          const { left, width } = currentTarget.getBoundingClientRect();
          const i = Math.round(((clientX - left) / width) * (values.length - 1));
          setHover(values.length ? Math.max(0, Math.min(values.length - 1, i)) : null);
        }}
        onPointerLeave={() => setHover(null)}
      >
        <line x1={0} x2={W} y1={H - 1} y2={H - 1} className="stroke-hair" vectorEffect="non-scaling-stroke" />
        {limit && (
          <line x1={0} x2={W} y1={y(limit.value)} y2={y(limit.value)} strokeDasharray="6 4" strokeWidth={1.5} className="stroke-soft" vectorEffect="non-scaling-stroke" />
        )}
        {lines.map((points, i) => (
          <polyline key={i} points={points} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-data" vectorEffect="non-scaling-stroke" />
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="stroke-ink" vectorEffect="non-scaling-stroke" />}
      </svg>
      {limit && <p className="mt-0.5 text-xs text-soft">Dashed line: {limit.value} {unit}, {limit.meaning}</p>}
    </figure>
  );
}
