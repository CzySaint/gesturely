// The home page and its loading screen share these, so both have the same shape.
export const HOME = {
  hero: "grid items-center gap-x-12 gap-y-8 py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:py-14",
  picture: "aspect-[4/3]",
  body: "grid gap-x-12 gap-y-12 pb-16 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]",
  row: "grid gap-x-6 gap-y-1 border-t border-hair py-3.5 sm:grid-cols-[minmax(0,1fr)_13rem]",
} as const;
