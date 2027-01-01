"use client";

/** Pick one of a few. The label is visible, so the choice needs no guessing. */
export function Segmented<T extends string>({ label, hideLabel = false, value, options, onChange, disabled = false }: {
  label: string;
  hideLabel?: boolean;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="min-w-0">
      {!hideLabel && <span aria-hidden className="mb-1 block text-sm text-soft">{label}</span>}
      <div className="inline-flex max-w-full rounded-[6px] border-[1.5px] border-line bg-field p-[2px]">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={`min-h-9 pointer-coarse:min-h-11 rounded-[4px] px-3 text-sm font-semibold transition-colors disabled:opacity-60 ${
              value === option.value ? "bg-ink text-canvas" : "text-soft hover:text-ink"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
