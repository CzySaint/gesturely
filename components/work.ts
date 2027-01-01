// The Workspace page and its loading screen share these, so both have the same shape.
export const WORK = {
  page: "space-y-12 pb-16",
  settings: "-mt-2 mb-6 flex flex-wrap items-end gap-x-5 gap-y-3",
  top: "grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]",
  picture: "aspect-[4/3] max-h-[60dvh] w-full",
  checks: "grid gap-x-12 gap-y-12 lg:grid-cols-2",
} as const;
