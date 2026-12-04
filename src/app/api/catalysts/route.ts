import { errorMessage } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { gatherStockCatalysts } from "@/lib/catalysts";
import { getEnrichedUniverse } from "@/lib/universe";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const symbol = req.nextUrl.searchParams.get("symbol")?.trim();
    const { items, stats } = await getEnrichedUniverse();

    if (symbol) {
      const target = items.find((i) => i.symbol.toLowerCase() === symbol.toLowerCase());
      if (!target) {
        return NextResponse.json({ error: `Stock '${symbol}' not found` }, { status: 404 });
      }
      const catalysts = await gatherStockCatalysts(target);
      return NextResponse.json({ symbol: target.symbol, catalysts });
    }

    const newestMints = [...items]
      .filter((i) => i.firstMintDate)
      .sort((a, b) => (b.firstMintDate || "").localeCompare(a.firstMintDate || ""))
      .slice(0, 12)
      .map((s) => ({
        symbol: s.symbol,
        name: s.name,
        category: s.category,
        firstMintDate: s.firstMintDate,
        prospectusApprovalDate: s.prospectusApprovalDate,
        prospectusUrl: s.prospectusUrl,
        totalSupplyRaw: s.totalSupplyRaw,
        dexPriceUsd: s.dexPriceUsd,
        dexLiquidityUsd: s.dexLiquidityUsd,
      }));

    const multiplierAdjusted = items
      .filter((i) => Math.abs(i.multiplier - 1) > 1e-6)
      .map((s) => ({
        symbol: s.symbol,
        name: s.name,
        multiplier: s.multiplier,
        totalSupplyRaw: s.totalSupplyRaw,
        shareEquivalentSupply: s.shareEquivalentSupply,
      }));

    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      totalTokens: stats.totalTokens,
      newestMints,
      multiplierAdjusted,
    });
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Failed to load catalyst feed") },
      { status: 500 }
    );
  }
}
