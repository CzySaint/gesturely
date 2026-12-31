"use client";

import { useEffect, useState } from "react";
import { DatasetStudio } from "@/components/DatasetStudio";
import { Toggle } from "@/components/ModeToggle";
import { TeachSign } from "@/components/TeachSign";

export default function RecordPage() {
  const [tab, setTab] = useState<"dataset" | "teach">("dataset");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "teach") setTab("teach");
  }, []);
  return (
    <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-zinc-100">Dataset studio</h1>
          <p className="text-xs text-zinc-400">
            Record real signing as landmarks. Video never leaves the camera view and is never saved.
          </p>
        </div>
        <Toggle
          label="Studio tab"
          value={tab}
          onChange={setTab}
          options={[
            { value: "dataset", label: "Record dataset" },
            { value: "teach", label: "Teach a Sign" },
          ]}
        />
      </header>
      {tab === "dataset" ? <DatasetStudio /> : <TeachSign />}
    </main>
  );
}
