// The Glasses page and its loading screen share these, so both have the same shape.
export const GLASSES = {
  grid: "grid items-start gap-x-12 gap-y-8 pb-16 lg:grid-cols-[minmax(0,1fr)_20rem]",
  /** One lens: flat brow, rounder below */
  lens: "optic relative aspect-[5/4] sm:aspect-auto sm:h-[58dvh] sm:min-h-80 overflow-hidden rounded-[3.5rem_3.5rem_7rem_7rem] border-[10px] border-[#14191b] outline-[1.5px] outline-offset-4 outline-line sm:rounded-[5rem_5rem_11rem_11rem]",
  keys: "mt-5 flex flex-wrap items-center gap-2",
} as const;
