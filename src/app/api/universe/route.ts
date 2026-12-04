import { errorMessage } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { getEnrichedUniverse } from "@/lib/universe";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl;
    const category = searchParams.get("category")?.toUpperCase() || "ALL";
    const query = searchParams.get("q")?.trim().toLowerCase() || "";
    const limit = Math.min(2000, Math.max(1, Math.floor(Number(searchParams.get("limit"))) || 120));
    const refresh = searchParams.get("refresh") === "1";

    const { items, stats } = await getEnrichedUniverse({ forceRefresh: refresh });

    let filtered = items;
    if (category !== "ALL") {
      filtered = filtered.filter((item) => item.category === category);
    }
    if (query) {
      filtered = filtered.filter(
        (item) =>
          item.symbol.toLowerCase().includes(query) ||
          item.name.toLowerCase().includes(query) ||
          item.sectorTag.toLowerCase().includes(query)
      );
    }

    return NextResponse.json({
      stats,
      count: filtered.length,
      items: filtered.slice(0, limit),
      disclaimer:
        "Read-only reference data and research. Not investment advice. Coinbase Tokenized Stocks are restricted to eligible jurisdictions outside the United States.",
    });
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Failed to load Base B20 universe") },
      { status: 500 }
    );
  }
}
