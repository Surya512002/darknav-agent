import type { EnrichedB20Stock, SpreadOpportunity } from "./types";

export interface SpreadReport {
  generatedAt: string;
  topDiscounts: SpreadOpportunity[];
  topPremiums: SpreadOpportunity[];
  topDarkNavActive: EnrichedB20Stock[];
  multiplierAdjustedCount: number;
}

export function buildSpreadReport(universe: EnrichedB20Stock[]): SpreadReport {
  const comparable: SpreadOpportunity[] = universe
    .filter(
      (s): s is EnrichedB20Stock & {
        dexPriceUsd: number;
        navPrice: number;
        spreadVsNavPct: number;
      } =>
        s.dexPriceUsd !== null &&
        s.navPrice !== null &&
        s.spreadVsNavPct !== null &&
        s.dexLiquidityUsd >= 5_000
    )
    .map((s) => ({
      symbol: s.symbol,
      name: s.name,
      category: s.category,
      dexPriceUsd: s.dexPriceUsd,
      navPrice: s.navPrice,
      spreadVsNavPct: s.spreadVsNavPct,
      dexLiquidityUsd: s.dexLiquidityUsd,
      maxSafeTradeUsd: s.maxSafeTradeUsd,
      primaryDex: s.primaryDex,
      multiplier: s.multiplier,
      signal:
        s.spreadVsNavPct <= -0.25
          ? "DISCOUNT"
          : s.spreadVsNavPct >= 0.5
          ? "PREMIUM"
          : "PARITY",
    }));

  const topDiscounts = [...comparable]
    .filter((c) => c.spreadVsNavPct < 0)
    .sort((a, b) => a.spreadVsNavPct - b.spreadVsNavPct)
    .slice(0, 6);

  const topPremiums = [...comparable]
    .filter((c) => c.spreadVsNavPct > 0)
    .sort((a, b) => b.spreadVsNavPct - a.spreadVsNavPct)
    .slice(0, 6);

  const topDarkNavActive = universe
    .filter((s) => s.category === "DARK_NAV" && s.dexPriceUsd !== null)
    .sort((a, b) => b.dexVolume24hUsd - a.dexVolume24hUsd)
    .slice(0, 6);

  return {
    generatedAt: new Date().toISOString(),
    topDiscounts,
    topPremiums,
    topDarkNavActive,
    multiplierAdjustedCount: universe.filter((u) => Math.abs(u.multiplier - 1) > 1e-6).length,
  };
}
