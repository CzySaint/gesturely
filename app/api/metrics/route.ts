import { NextResponse } from "next/server";
import metrics from "@/config/metrics.json";

/** Results of real evaluations. null means not trained yet. */
export function GET() {
  return NextResponse.json(metrics);
}
