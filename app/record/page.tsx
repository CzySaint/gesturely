"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { DatasetStudio } from "@/components/DatasetStudio";
import { HEADERS } from "@/components/headers";
import { RecordSkeleton } from "@/components/skeletons";
import { TeachSign } from "@/components/TeachSign";
import { PAGE, PageHeader } from "@/components/ui/Layout";
import { Segmented } from "@/components/ui/Segmented";

/** The tab is part of the address, so it can be linked to. */
function Record() {
  const router = useRouter();
  const teach = useSearchParams().get("tab") === "teach";
  return (
    <main className={PAGE}>
      <PageHeader {...(teach ? HEADERS.teach : HEADERS.record)}>
        <Segmented
          label="What to do here"
          hideLabel
          value={teach ? "teach" : "dataset"}
          onChange={(tab) => router.replace(tab === "teach" ? "/record?tab=teach" : "/record", { scroll: false })}
          options={[
            { value: "dataset", label: "Record for training" },
            { value: "teach", label: "Teach a sign" },
          ]}
        />
      </PageHeader>
      {teach ? <TeachSign /> : <DatasetStudio />}
    </main>
  );
}

export default function RecordPage() {
  return (
    <Suspense fallback={<RecordSkeleton />}>
      <Record />
    </Suspense>
  );
}
