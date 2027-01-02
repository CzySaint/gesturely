// The pages and their loading screens share these, so both have the same shape.
export const CONSENT = {
  grid: "grid gap-x-12 gap-y-9 pb-16 lg:grid-cols-[minmax(0,1fr)_28rem]",
  notice: "min-w-0 space-y-6",
  form: "min-w-0 space-y-6 lg:sticky lg:top-[calc(var(--header)+1.5rem)] lg:self-start",
} as const;
export const REVIEW = {
  grid: "grid gap-x-8 gap-y-6 pb-16 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[19rem_minmax(0,1fr)]",
  list: "min-w-0 order-2 lg:order-1",
  desk: "min-w-0 space-y-4 order-1 lg:order-2",
  panes: "grid gap-2 sm:grid-cols-2",
  pane: "optic relative aspect-[4/3] overflow-hidden rounded-[6px]",
} as const;
