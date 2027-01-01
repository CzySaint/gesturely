// The Live page and its loading screen share these, so both have the same shape.
export const LIVE = {
  page: "flex flex-1 flex-col px-3 pb-28 sm:px-5 lg:h-[calc(100dvh-var(--header))] lg:min-h-[38rem] lg:flex-none lg:pb-4",
  settings: "flex min-h-[3.75rem] flex-wrap items-center gap-2 py-2",
  body: "grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-6",
  stage: "flex min-h-0 flex-col gap-1",
  picture: "h-[44dvh] min-h-64 lg:h-auto lg:min-h-0 lg:flex-1",
  // The padding leaves room for focus rings, which scrolling would clip.
  side: "flex min-h-0 flex-col gap-5 lg:-mx-1.5 lg:-mt-1.5 lg:overflow-y-auto lg:px-1.5 lg:pb-2 lg:pt-1.5",
  dock: "fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t-[1.5px] border-ink bg-canvas px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-5 lg:static lg:border-0 lg:p-0 lg:pt-0.5",
} as const;
