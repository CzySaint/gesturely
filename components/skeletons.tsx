import { CONSENT, REVIEW } from "./contribute/layout";
import { DEMO } from "./demo";
import { FLOW } from "./flow";
import { GLASSES } from "./glasses";
import { HEADERS } from "./headers";
import { HOME } from "./home";
import { HomeIntro } from "./HomeIntro";
import { LIVE } from "./live";
import { RECORD } from "./record";
import { PAGE, PageHeader } from "./ui/Layout";
import { Skeleton, SkeletonGroup, SkeletonRows } from "./ui/Skeleton";
import { WORK } from "./work";

// Each loading screen uses the layout classes and the real heading of its page, so nothing moves
// when the page arrives. Grey bars stand only for what is still unknown.

const Key = ({ className = "w-full" }: { className?: string }) => <Skeleton className={`h-11 rounded-[6px] ${className}`} />;
const Choice = ({ className }: { className: string }) => <Skeleton className={`h-[2.6875rem] rounded-[6px] pointer-coarse:h-[3.1875rem] ${className}`} />;
const Picture = ({ className }: { className: string }) => <div className={`optic overflow-hidden rounded-[6px] ${className}`}><Skeleton className="h-full w-full" /></div>;

/** A section with its rule and heading line. `className` can give it the height of the real one. */
function Block({ rows = 3, className = "" }: { rows?: number; className?: string }) {
  return (
    <div className={`overflow-hidden border-t-[1.5px] border-ink pt-3 ${className}`}>
      <Skeleton className="mb-3 h-6 w-44" />
      <SkeletonRows rows={rows} />
    </div>
  );
}

/** Same height as an empty CaptionBand. */
const Caption = () => (
  <div className="optic rounded-[6px]">
    <div className="h-1 bg-hair" />
    <div className="px-4 pb-4 pt-2.5 sm:px-6">
      <div className="flex min-h-6 items-center"><Skeleton className="h-4 w-48" /></div>
      <div className="caption mt-1 flex min-h-[1.25em] items-center"><Skeleton className="h-[0.7em] w-3/5" /></div>
    </div>
  </div>
);

export function InspectorSkeleton() {
  return (
    <SkeletonGroup label="live data"><Readings /></SkeletonGroup>
  );
}

function Readings() {
  return (
    <>
      <div className="mb-3 flex min-h-11 items-center"><Skeleton className="h-4 w-80 max-w-full" /></div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16.5rem),1fr))] gap-x-8 gap-y-7">
        {Array.from({ length: 4 }, (_, i) => <div key={i}><Skeleton className="mb-3 h-5 w-32" /><SkeletonRows rows={11} /></div>)}
      </div>
    </>
  );
}

export function HomeSkeleton() {
  return (
    <main className={PAGE}>
      <div className={HOME.hero}>
        <HomeIntro><Key className="w-[7.3rem]" /><Key className="w-[8.5rem]" /><Key className="w-[10.4rem]" /></HomeIntro>
        <div><Picture className={HOME.picture} /><div className="mt-2 min-h-11"><Skeleton className="h-4 w-3/4" /></div></div>
      </div>
      <SkeletonGroup label="the overview" className={HOME.body}>
        <div className="border-t-[1.5px] border-ink pt-3">
          <Skeleton className="mb-3 h-6 w-44" />
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className={`${HOME.row} h-[8.8rem] content-start sm:h-[6.2rem]`}>
              <div className="space-y-2.5"><Skeleton className="h-5 w-52" /><Skeleton className="max-w-prose" /><Skeleton className="h-4 w-1/3" /></div>
              <Skeleton className="h-5 w-32" />
            </div>
          ))}
        </div>
        <div className="space-y-12"><Block rows={8} /><Block rows={4} /></div>
      </SkeletonGroup>
    </main>
  );
}

export function LiveSkeleton() {
  return (
    <main className={LIVE.page}>
      <h1 className="sr-only">Live translator</h1>
      <div className={LIVE.settings}><Choice className="w-44" /><Choice className="w-36" /></div>
      <SkeletonGroup label="the translator" className={LIVE.body}>
        <div className={LIVE.stage}><Picture className={LIVE.picture} /><Caption /></div>
        <div className={LIVE.side}>
          <div className={LIVE.dock}><Key className="flex-1" /><Key className="w-28" /><Key className="w-24" /></div>
          <div className="grid grid-cols-3 gap-2"><Key /><Key /><Key /></div>
          <div><Skeleton className="mb-3 h-5 w-36" /><SkeletonRows rows={3} /></div>
          <div className="space-y-2"><Skeleton /><Skeleton /><Skeleton className="h-4 w-2/3" /></div>
        </div>
      </SkeletonGroup>
    </main>
  );
}

export function RecordSkeleton() {
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.record}><Choice className="w-72" /></PageHeader>
      <SkeletonGroup label="the recording booth" className={RECORD.grid}>
        <div className={RECORD.booth}>
          <div className={RECORD.prompt}><div className="space-y-2"><Skeleton className="h-4 w-24" /><Skeleton className="h-10 w-20 sm:h-11" /></div><Skeleton className="h-4 w-32" /></div>
          <Picture className={RECORD.picture} />
          <div className={RECORD.keys}><Key /><Key /></div>
          <div className="flex flex-wrap justify-between gap-x-6 gap-y-2"><Skeleton className="h-12 w-full sm:h-5 sm:w-80" /><Key className="w-24" /></div>
        </div>
        <div className={RECORD.side}>
          <Block rows={11} className="h-[24.4rem]" />
          <div className="h-[21rem] overflow-hidden border-t-[1.5px] border-ink pt-3">
            <Skeleton className="mb-3 h-6 w-32" />
            <div className="flex flex-wrap gap-1.5">{Array.from({ length: 70 }, (_, i) => <Skeleton key={i} className="h-9 w-10" />)}</div>
          </div>
          <Block rows={2} className="h-[8.75rem]" />
        </div>
      </SkeletonGroup>
    </main>
  );
}

/** Also shown while the page asks the server whether this browser has contributed before. */
export function ContributeBody() {
  return (
    <SkeletonGroup label="the contribution notice" className={CONSENT.grid}>
      <div className={CONSENT.notice}>
        <Skeleton className="h-20 w-full" />
        {Array.from({ length: 4 }, (_, i) => <Block key={i} rows={4} />)}
      </div>
      <div className={CONSENT.form}><Block rows={2} /><Block rows={6} /><Key /></div>
    </SkeletonGroup>
  );
}

export function ContributeSkeleton() {
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.contribute} />
      <ContributeBody />
    </main>
  );
}

export function WithdrawSkeleton() {
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.withdraw} />
      <SkeletonGroup label="the withdrawal form" className="grid max-w-5xl gap-x-12 gap-y-9 pb-16 lg:grid-cols-2">
        <div className="min-w-0"><Block rows={2} /><Key className="mt-3 w-full" /></div>
        <Block rows={5} />
      </SkeletonGroup>
    </main>
  );
}

export function ReviewSkeleton() {
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.review} />
      <ReviewBody />
    </main>
  );
}

export function ReviewBody() {
  return (
    <SkeletonGroup label="the clips to review" className={REVIEW.grid}>
      <div className={REVIEW.list}><Block rows={9} /></div>
      <div className={REVIEW.desk}>
        <div className={REVIEW.panes}><Picture className="aspect-[4/3]" /><Picture className="aspect-[4/3]" /></div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Key key={i} />)}</div>
      </div>
    </SkeletonGroup>
  );
}

export function DemoSkeleton() {
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.demo} />
      <SkeletonGroup label="the demo" className={DEMO.grid}>
        <div>
          <div className={DEMO.code}><Skeleton className="h-full w-full" /></div>
          <Skeleton className="mt-4 h-5 w-3/4" />
          <div className="mt-3.5 grid grid-cols-2 gap-2"><Key /><Key /></div>
        </div>
        <div className="space-y-10">
          <div className="border-t-[1.5px] border-ink pt-3">
            <Skeleton className="mb-3 h-6 w-44" />
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="h-[12.3rem] space-y-2.5 border-t border-hair py-4 pl-10 sm:h-[9.35rem]"><Skeleton className="h-7 w-40" /><Skeleton className="max-w-prose" /><Skeleton className="h-4 w-1/2" /></div>
            ))}
          </div>
          <Block rows={2} className="h-[7.75rem]" />
        </div>
      </SkeletonGroup>
    </main>
  );
}

export function GlassesSkeleton() {
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.glasses}><Choice className="w-64" /></PageHeader>
      <SkeletonGroup label="the glasses view" className={GLASSES.grid}>
        <div>
          <Skeleton className="mb-4 h-6 w-64" />
          <div className={GLASSES.lens}><Skeleton className="h-full w-full" /></div>
          <div className={GLASSES.keys}><Key className="w-36" /><Key className="w-32" /></div>
        </div>
        <div className="space-y-9"><Block rows={2} /><Block rows={3} /><Block rows={2} /></div>
      </SkeletonGroup>
    </main>
  );
}

export function FlowSkeleton() {
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.flow} />
      <SkeletonGroup label="the pipeline" className={FLOW.grid}>
        <div className={FLOW.chart}><Skeleton className="h-full w-full" /></div>
        <div className={FLOW.side}>
          <Picture className="aspect-[4/3]" />
          <div className="space-y-4"><div className="grid grid-cols-2 gap-2"><Key /><Key /></div><div className="h-[3.75rem] space-y-1"><Skeleton /><Skeleton /><Skeleton className="h-4 w-2/3" /></div></div>
        </div>
      </SkeletonGroup>
    </main>
  );
}

export function WorkspaceSkeleton() {
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.workspace} />
      <SkeletonGroup label="the workspace" className={WORK.page}>
        <div>
          <div className={WORK.settings}>
            {["w-[8.4rem]", "w-[11.9rem]", "w-[12rem]"].map((width, i) => <div key={i}><Skeleton className="mb-1 h-5 w-24" /><Choice className={width} /></div>)}
          </div>
          <div className={WORK.top}>
            <Picture className={WORK.picture} />
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-2"><Key /><Key /></div>
              <Caption />
              <div className="grid grid-cols-3 gap-2"><Key /><Key /><Key /></div>
              <Key />
              <SkeletonRows rows={3} />
            </div>
          </div>
        </div>
        <div className="border-t-[1.5px] border-ink pt-3"><Skeleton className="mb-3 h-6 w-28" /><Readings /></div>
      </SkeletonGroup>
    </main>
  );
}
