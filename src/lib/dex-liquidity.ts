import type {
  DexPairSummary,
  EnrichedB20Stock,
  LiquidityTier,
  OrderGuardrailCheck,
} from "./types";

interface DexScreenerPair {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; symbol?: string };
  quoteToken?: { address?: string; symbol?: string };
  priceUsd?: string;
  volume?: { h24?: number };
  priceChange?: { h24?: number };
  liquidity?: { usd?: number };
}

const DEX_CACHE_TTL_MS = 60_000;
const dexCache = new Map<string, { fetchedAt: number; pair: DexPairSummary | null }>();

export function classifyLiquidityTier(liquidityUsd: number): LiquidityTier {
  if (liquidityUsd >= 250_000) return "DEEP";
  if (liquidityUsd >= 40_000) return "MODERATE";
  if (liquidityUsd >= 5_000) return "THIN";
  return "ILLIQUID";
}

export function computeMaxSafeTradeUsd(liquidityUsd: number): number {
  if (liquidityUsd < 5_000) return 0;
  // Cap single execution at 1.5% of active pool USD liquidity to limit price impact
  return Math.round(liquidityUsd * 0.015);
}

/**
 * Estimates constant-product AMM price impact assuming ~50% of TVL sits on the quote side.
 */
export function estimatePriceImpactPct(orderUsd: number, liquidityUsd: number): number {
  if (orderUsd <= 0) return 0;
  if (liquidityUsd <= 0) return 100;
  const quoteReserve = liquidityUsd / 2;
  const impact = (orderUsd / (quoteReserve + orderUsd)) * 100;
  return Number(Math.min(100, impact).toFixed(2));
}

export function evaluateOrderGuardrail(
  stock: EnrichedB20Stock,
  desiredUsd: number
): OrderGuardrailCheck {
  const safeDesired = Math.max(0, Number(desiredUsd) || 0);
  const rawImpactPct = estimatePriceImpactPct(safeDesired, stock.dexLiquidityUsd);
  const reasons: string[] = [];

  if (stock.pausedFeatures.length > 0) {
    reasons.push(`B20 feature pause active (${stock.pausedFeatures.join(", ")}).`);
    return {
      symbol: stock.symbol,
      desiredUsd: safeDesired,
      approvedUsd: 0,
      decision: "ABSTAIN",
      liquidityTier: stock.liquidityTier,
      poolLiquidityUsd: stock.dexLiquidityUsd,
      maxSafeTradeUsd: stock.maxSafeTradeUsd,
      rawImpactPct,
      guardedImpactPct: 0,
      reasons,
    };
  }

  if (stock.liquidityTier === "ILLIQUID" || stock.dexPriceUsd === null || stock.maxSafeTradeUsd <= 0) {
    reasons.push(
      `Pool liquidity is $${Math.round(stock.dexLiquidityUsd).toLocaleString("en-US")} (<$5,000 minimum). Guardrail blocks market execution.`
    );
    return {
      symbol: stock.symbol,
      desiredUsd: safeDesired,
      approvedUsd: 0,
      decision: "ABSTAIN",
      liquidityTier: stock.liquidityTier,
      poolLiquidityUsd: stock.dexLiquidityUsd,
      maxSafeTradeUsd: stock.maxSafeTradeUsd,
      rawImpactPct,
      guardedImpactPct: 0,
      reasons,
    };
  }

  if (stock.spreadVsNavPct !== null && stock.spreadVsNavPct >= 1.5) {
    reasons.push(
      `DEX spot is +${stock.spreadVsNavPct}% above reference NAV; verify off-hours spread before signing.`
    );
  }

  if (safeDesired > stock.maxSafeTradeUsd) {
    const guardedImpactPct = estimatePriceImpactPct(
      stock.maxSafeTradeUsd,
      stock.dexLiquidityUsd
    );
    reasons.push(
      `Order ($${safeDesired.toLocaleString("en-US")}) exceeds 1.5% pool depth cap; trimmed to $${stock.maxSafeTradeUsd.toLocaleString("en-US")} (reduces est. impact from ${rawImpactPct}% to ${guardedImpactPct}%).`
    );
    return {
      symbol: stock.symbol,
      desiredUsd: safeDesired,
      approvedUsd: stock.maxSafeTradeUsd,
      decision: "CAPPED",
      liquidityTier: stock.liquidityTier,
      poolLiquidityUsd: stock.dexLiquidityUsd,
      maxSafeTradeUsd: stock.maxSafeTradeUsd,
      rawImpactPct,
      guardedImpactPct,
      reasons,
    };
  }

  reasons.push(
    `Order is within 1.5% of active ${stock.primaryDex?.toUpperCase() || "DEX"} pool depth (est. impact ${rawImpactPct}%).`
  );
  return {
    symbol: stock.symbol,
    desiredUsd: safeDesired,
    approvedUsd: safeDesired,
    decision: "PASS",
    liquidityTier: stock.liquidityTier,
    poolLiquidityUsd: stock.dexLiquidityUsd,
    maxSafeTradeUsd: stock.maxSafeTradeUsd,
    rawImpactPct,
    guardedImpactPct: rawImpactPct,
    reasons,
  };
}

export async function fetchBaseDexQuotes(
  contractAddresses: string[]
): Promise<Map<string, DexPairSummary>> {
  const result = new Map<string, DexPairSummary>();
  const now = Date.now();
  const toFetch: string[] = [];

  for (const addr of contractAddresses) {
    const key = addr.toLowerCase();
    const hit = dexCache.get(key);
    if (hit && now - hit.fetchedAt < DEX_CACHE_TTL_MS) {
      if (hit.pair) result.set(key, hit.pair);
    } else {
      toFetch.push(addr);
    }
  }

  // DexScreener accepts up to 30 comma-separated addresses per request
  const chunks: string[][] = [];
  for (let i = 0; i < toFetch.length; i += 30) {
    chunks.push(toFetch.slice(i, i + 30));
  }

  await Promise.allSettled(
    chunks.map(async (chunk) => {
      const url = `https://api.dexscreener.com/tokens/v1/base/${chunk.join(",")}`;
      const res = await fetch(url, {
        headers: { "User-Agent": "DarkNAV-Agent/0.1" },
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return;
      const pairs = (await res.json()) as DexScreenerPair[];
      const bestByToken = new Map<string, DexPairSummary>();

      for (const p of pairs) {
        if (p.chainId !== "base") continue;
        const baseAddr = p.baseToken?.address?.toLowerCase();
        if (!baseAddr) continue;
        const priceUsd = Number(p.priceUsd ?? 0);
        const liquidityUsd = Number(p.liquidity?.usd ?? 0);
        const volume24hUsd = Number(p.volume?.h24 ?? 0);
        if (!Number.isFinite(priceUsd) || priceUsd <= 0) continue;

        const existing = bestByToken.get(baseAddr);
        if (!existing || liquidityUsd > existing.liquidityUsd) {
          bestByToken.set(baseAddr, {
            dexId: p.dexId || "base-dex",
            pairAddress: p.pairAddress || "",
            quoteSymbol: p.quoteToken?.symbol || "USDC",
            priceUsd,
            liquidityUsd,
            volume24hUsd,
            priceChange24hPct: Number(p.priceChange?.h24 ?? 0),
            url: p.url || `https://dexscreener.com/base/${baseAddr}`,
          });
        }
      }

      for (const addr of chunk) {
        const key = addr.toLowerCase();
        const best = bestByToken.get(key) ?? null;
        dexCache.set(key, { fetchedAt: Date.now(), pair: best });
        if (best) result.set(key, best);
      }
    })
  );

  return result;
}
