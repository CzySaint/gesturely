import type { Metadata } from "next";
import { Contribute } from "@/components/contribute/Contribute";
import { HEADERS } from "@/components/headers";
import { PAGE, PageHeader } from "@/components/ui/Layout";

export const metadata: Metadata = { title: "Contribute signs" };

export default function Page() {
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.contribute} />
      <Contribute />
    </main>
  );
}
