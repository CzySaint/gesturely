import type { Metadata } from "next";
import { Withdraw } from "@/components/contribute/Withdraw";
import { HEADERS } from "@/components/headers";
import { PAGE, PageHeader } from "@/components/ui/Layout";

export const metadata: Metadata = { title: "Withdraw a contribution" };

export default function Page() {
  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.withdraw} />
      <Withdraw />
    </main>
  );
}
