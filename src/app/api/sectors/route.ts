import { errorMessage } from "@/lib/api";
import { NextResponse } from "next/server";
import { buildSectorBenchmarks } from "@/lib/comp-valuation";
import { getEnrichedUniverse } from "@/lib/universe";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { items } = await getEnrichedUniverse();
    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      sectors: buildSectorBenchmarks(items),
    });
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Failed to compute sector benchmarks") },
      { status: 500 }
    );
  }
}
