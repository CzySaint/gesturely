import type { Metadata } from "next";
import { headers } from "next/headers";
import { HEADERS } from "@/components/headers";
import { ReviewDesk } from "@/components/review/ReviewDesk";
import { SignIn } from "@/components/review/SignIn";
import { Notice } from "@/components/ui/Notice";
import { PAGE, PageHeader } from "@/components/ui/Layout";
import { requireReviewer } from "@/lib/portal";
import { portalConfig } from "@/lib/portal/config";
import { Refusal } from "@/lib/portal/service";

export const metadata: Metadata = { title: "Review clips", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Checked on the server, so nobody else even gets the desk. Every API route checks again. */
export default async function Page() {
  const requested = await headers();
  const refusal = await requireReviewer(requested).then(
    () => null,
    (error: unknown) => (error instanceof Refusal ? error : new Refusal(503, "The reviewer desk cannot be opened right now. Check the server log."))
  );
  const config = portalConfig();
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.review} />
      {!refusal ? (
        <ReviewDesk />
      ) : refusal.status === 401 ? (
        <SignIn local={config.mode === "local"} />
      ) : (
        <div className="max-w-2xl pb-16">
          <Notice kind="guard" title="Not available">
            <p>{refusal.message}</p>
            {config.mode === "off" && <p className="mt-1">How to set it up is in docs/STORAGE_SETUP.md.</p>}
          </Notice>
        </div>
      )}
    </main>
  );
}
