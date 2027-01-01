// The Record page and its loading screen share these, so both have the same shape.
export const RECORD = {
  grid: "grid gap-x-10 gap-y-8 pb-16 lg:grid-cols-[minmax(0,1fr)_24rem]",
  booth: "min-w-0 space-y-3",
  side: "min-w-0 space-y-9",
  prompt: "optic flex min-h-[5.5rem] flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-[6px] px-4 py-3 sm:px-6",
  picture: "aspect-[4/3] max-h-[62dvh] w-full",
  keys: "grid grid-cols-[2fr_1fr] gap-2",
} as const;
