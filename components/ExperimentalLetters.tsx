import { checkVote, DEFAULT_VOTE, VOTE_LIMITS, type VoteConfig } from "@/lib/letterVote";
import { percent } from "@/lib/format";
import { Badge } from "./ui/Badge";

const SLIDERS = [
  { key: "threshold", label: "Confidence a frame needs", show: (value: number) => percent(value) },
  { key: "needed", label: "Frames that must agree", show: String },
  { key: "window", label: "Out of the last", show: (value: number) => `${value} frames` },
] as const;

/** The switch and settings for a letter model that did not reach its precision target. */
export function ExperimentalLetters({ on, settings, onToggle, onChange }: {
  on: boolean;
  settings: VoteConfig;
  onToggle: (on: boolean) => void;
  onChange: (next: VoteConfig) => void;
}) {
  return (
    <section aria-label="Experimental letters" className="border-t border-hair pt-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <label className="flex min-h-11 items-center gap-3 font-semibold">
          <input type="checkbox" name="experimental-letters" checked={on} onChange={(event) => onToggle(event.target.checked)} className="h-5 w-5 accent-ink" />
          Experimental letters
        </label>
        <Badge tone="caution" icon="warning">Experimental, calibrating</Badge>
      </div>
      <p className="text-sm text-soft">
        {on
          ? "Expect wrong letters. In training, no setting was reliable enough to switch this on for everyone."
          : "The letter model is trained, but it makes too many mistakes to run by default. Switch it on to test it on your own hand."}
      </p>
      {on && (
        <div className="mt-3 space-y-3">
          {SLIDERS.map(({ key, label, show }) => (
            <label key={key} className="block text-sm">
              <span className="flex justify-between gap-4">
                {label} <output className="font-mono text-xs">{show(settings[key])}</output>
              </span>
              <input
                type="range"
                name={key}
                {...VOTE_LIMITS[key]}
                value={settings[key]}
                onChange={(event) => onChange(checkVote({ ...settings, [key]: event.target.valueAsNumber }))}
                className="block h-9 w-full accent-ink"
              />
            </label>
          ))}
          <button type="button" className="key" onClick={() => onChange(DEFAULT_VOTE)}>Use the starting values</button>
          <p className="text-sm text-soft">
            J and Z come from a simple rule about the fingertip’s path, not from the model. They are marked as a rule-based preview.
          </p>
        </div>
      )}
    </section>
  );
}
