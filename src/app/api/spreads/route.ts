import { errorMessage } from "@/lib/api";
import { NextResponse } from "next/server";
import { buildSpreadReport } from "@/lib/spread-scanner";
import { getEnrichedUniverse } from "@/lib/universe";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { items } = await getEnrichedUniverse();
    return NextResponse.json(buildSpreadReport(items));
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Failed to build spread report") },
      { status: 500 }
    );
  }
}
