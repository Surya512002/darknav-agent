import {
  getRawB20Universe,
  inferSector,
  PRE_IPO_SYMBOLS,
} from "./coinbase-b20";
import {
  classifyLiquidityTier,
  computeMaxSafeTradeUsd,
  fetchBaseDexQuotes,
} from "./dex-liquidity";
import type { EnrichedB20Stock, StockCategory } from "./types";

const UNIVERSE_CACHE_TTL_MS = 60_000;
let enrichedCache: {
  fetchedAt: number;
  items: EnrichedB20Stock[];
} | null = null;

function classifyCategory(
  symbol: string,
  hasNavFeed: boolean,
  navPrice: number | null
): StockCategory {
  if (PRE_IPO_SYMBOLS.has(symbol)) return "PRE_IPO";
  if (hasNavFeed || navPrice !== null) return "NAV_ANCHORED";
  return "DARK_NAV";
}

export async function getEnrichedUniverse(options?: {
  forceRefresh?: boolean;
}): Promise<{
  items: EnrichedB20Stock[];
  stats: {
    totalTokens: number;
    preIpoCount: number;
    navAnchoredCount: number;
    darkNavCount: number;
    nonOneMultiplierCount: number;
    chainlinkFeedCount: number;
    dexActiveCount: number;
    updatedAt: string;
  };
}> {
  const force = Boolean(options?.forceRefresh);
  if (!force && enrichedCache && Date.now() - enrichedCache.fetchedAt < UNIVERSE_CACHE_TTL_MS) {
    const items = enrichedCache.items;
    return { items, stats: buildStats(items, enrichedCache.fetchedAt) };
  }

  const raw = await getRawB20Universe(force);

  // Prioritize DEX lookups for Pre-IPO, NAV-anchored, and highest-supply/newest Dark-NAV tokens first
  // (or all tokens with positive supply so we cover active pools across Base).
  const activeTokens = raw.tokens.filter((t) => (t.total_supply ?? 0) > 0);
  const prioritized = [...activeTokens].sort((a, b) => {
    const aPre = PRE_IPO_SYMBOLS.has(a.symbol) ? 2 : 0;
    const bPre = PRE_IPO_SYMBOLS.has(b.symbol) ? 2 : 0;
    if (aPre !== bPre) return bPre - aPre;
    const aNav = a.nav_price != null ? 1 : 0;
    const bNav = b.nav_price != null ? 1 : 0;
    if (aNav !== bNav) return bNav - aNav;
    return (b.total_supply ?? 0) - (a.total_supply ?? 0);
  });

  const dexTargetAddrs = prioritized.map((t) => t.contract_address);

  const dexMap = await fetchBaseDexQuotes(dexTargetAddrs);

  const items: EnrichedB20Stock[] = raw.tokens.map((t) => {
    const addrLower = t.contract_address.toLowerCase();
    const navFeedAddress = raw.navFeeds.get(addrLower) ?? null;
    const cl = raw.chainlinkLive.get(addrLower);
    const navPrice = cl?.price ?? t.nav_price ?? null;
    const dex = dexMap.get(addrLower) ?? null;
    const multiplier = typeof t.multiplier === "number" && t.multiplier > 0 ? t.multiplier : 1;
    const totalSupplyRaw = t.total_supply ?? 0;
    const shareEquivalentSupply = totalSupplyRaw * multiplier;
    const refPrice = dex?.priceUsd ?? navPrice;
    // DEX and NAV prices are per raw token (they already embed the multiplier).
    const impliedMarketCapUsd =
      refPrice !== null && totalSupplyRaw > 0
        ? Math.round(totalSupplyRaw * refPrice)
        : null;

    const spreadVsNavPct =
      dex?.priceUsd && navPrice && navPrice > 0
        ? Number((((dex.priceUsd - navPrice) / navPrice) * 100).toFixed(3))
        : null;

    const liquidityUsd = dex?.liquidityUsd ?? 0;
    const category = classifyCategory(t.symbol, Boolean(navFeedAddress), navPrice);

    return {
      contractAddress: t.contract_address,
      symbol: t.symbol,
      name: t.name,
      decimals: t.decimals,
      iconUrl: t.icon_url ?? null,
      category,
      isPreIpo: PRE_IPO_SYMBOLS.has(t.symbol),
      totalSupplyRaw,
      multiplier,
      shareEquivalentSupply,
      navPrice,
      navUpdatedAt: t.nav_price_updated_at ?? null,
      navFeedAddress,
      chainlinkLivePrice: cl?.price ?? null,
      chainlinkUpdatedAt: cl?.updatedAt ?? null,
      dexPriceUsd: dex?.priceUsd ?? null,
      dexLiquidityUsd: liquidityUsd,
      dexVolume24hUsd: dex?.volume24hUsd ?? 0,
      dexPriceChange24hPct: dex ? dex.priceChange24hPct : null,
      primaryDex: dex?.dexId ?? null,
      dexPairUrl: dex?.url ?? null,
      spreadVsNavPct,
      impliedMarketCapUsd,
      maxSafeTradeUsd: computeMaxSafeTradeUsd(liquidityUsd),
      liquidityTier: classifyLiquidityTier(liquidityUsd),
      pausedFeatures: t.paused_features ?? [],
      firstMintDate: t.first_mint_date ?? null,
      isin: t.isin ?? null,
      adgmIsin: t.adgm_isin ?? null,
      prospectusUrl: raw.prospectuses.get(t.symbol.toUpperCase())?.url ?? null,
      prospectusApprovalDate:
        raw.prospectuses.get(t.symbol.toUpperCase())?.approvalDate ?? null,
      sectorTag: inferSector(t.symbol, t.name),
    };
  });

  // Sort: Pre-IPO first, then by 24h DEX volume, then supply
  items.sort((a, b) => {
    if (a.isPreIpo !== b.isPreIpo) return a.isPreIpo ? -1 : 1;
    if (b.dexVolume24hUsd !== a.dexVolume24hUsd) {
      return b.dexVolume24hUsd - a.dexVolume24hUsd;
    }
    if (b.dexLiquidityUsd !== a.dexLiquidityUsd) {
      return b.dexLiquidityUsd - a.dexLiquidityUsd;
    }
    return (b.impliedMarketCapUsd ?? 0) - (a.impliedMarketCapUsd ?? 0);
  });

  enrichedCache = { fetchedAt: Date.now(), items };
  return { items, stats: buildStats(items, enrichedCache.fetchedAt) };
}

function buildStats(items: EnrichedB20Stock[], fetchedAt: number) {
  return {
    totalTokens: items.length,
    preIpoCount: items.filter((i) => i.category === "PRE_IPO").length,
    navAnchoredCount: items.filter((i) => i.category === "NAV_ANCHORED").length,
    darkNavCount: items.filter((i) => i.category === "DARK_NAV").length,
    nonOneMultiplierCount: items.filter((i) => Math.abs(i.multiplier - 1) > 1e-6).length,
    chainlinkFeedCount: items.filter((i) => i.navFeedAddress !== null).length,
    dexActiveCount: items.filter((i) => i.dexPriceUsd !== null).length,
    updatedAt: new Date(fetchedAt).toISOString(),
  };
}
