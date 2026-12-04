import type { CompBasketAnchor, EnrichedB20Stock, SectorBenchmark } from "./types";

export const SECTOR_PEER_TICKERS: Record<string, string[]> = {
  "Pre-IPO AI Labs": ["NVDAc", "MSFTc", "GOOGLc", "AMZNc"],
  "Pre-IPO Aerospace": ["ASTSc", "TSLAc", "NVDAc"],
  "Pre-IPO AI Chips": ["NVDAc", "AMDc", "AVGOc", "INTCc"],
  "AI & Semiconductors": ["NVDAc", "AMDc", "INTCc", "AVGOc", "MRVLc", "LRCXc"],
  "AI Cloud & Big Tech": ["MSFTc", "GOOGLc", "AMZNc", "METAc"],
  "Enterprise AI": ["PLTRc", "MSFTc", "NOWc", "ORCLc"],
  "Quantum Computing": ["IONQc", "NVDAc", "MSFTc", "GOOGLc"],
  "Autonomy & Robotics": ["TSLAc", "NVDAc", "RIVNc", "NIOc"],
  "Consumer & Edge AI": ["AAPLc", "MSFTc", "GOOGLc"],
  "Voice & Applied AI": ["SOUNc", "NVDAc", "GOOGLc"],
  "Space & Telecom": ["ASTSc", "SPCXc", "TSLAc"],
  "Aerospace & Defense": ["SPCXc", "ASTSc", "LMTc"],
  "Onchain Fintech": ["CRCLc", "HOODc", "MSTRc", "PYPLc"],
  "Crypto Treasuries": ["MSTRc", "CRCLc", "MARAc", "RIOTc"],
  "Fintech & Brokers": ["HOODc", "CRCLc", "PYPLc", "SOFIc", "AFRMc"],
  "Fintech & Financials": ["HOODc", "PYPLc", "SOFIc", "CRCLc"],
  "Bitcoin Mining & Compute": ["MARAc", "WULFc", "HUTc", "RIOTc"],
  "Biotech & Health": ["UNHc", "JNJc", "PFEc", "MRKc", "NVOc"],
  "Energy & Compute": ["VSTc", "BEc", "FSLRc", "MARAc"],
};

export function computeCompValuationAnchor(
  target: EnrichedB20Stock,
  universe: EnrichedB20Stock[]
): CompBasketAnchor {
  const peerSymbols =
    SECTOR_PEER_TICKERS[target.sectorTag] ?? ["NVDAc", "AAPLc", "MSFTc", "GOOGLc"];
  const bySymbol = new Map(universe.map((u) => [u.symbol, u]));

  const rawPeers = peerSymbols
    .filter((sym) => sym !== target.symbol)
    .map((sym) => bySymbol.get(sym))
    .filter((p): p is EnrichedB20Stock => Boolean(p));

  const peersWithChange = rawPeers.filter(
    (p) => p.dexPriceChange24hPct !== null && Number.isFinite(p.dexPriceChange24hPct)
  );

  const totalPeerLiq = peersWithChange.reduce((sum, p) => sum + Math.max(0, p.dexLiquidityUsd), 0);

  const peers = rawPeers.map((p) => {
    const hasChg = p.dexPriceChange24hPct !== null && Number.isFinite(p.dexPriceChange24hPct);
    const weightPct =
      hasChg && peersWithChange.length > 0
        ? totalPeerLiq > 0
          ? Number(((Math.max(0, p.dexLiquidityUsd) / totalPeerLiq) * 100).toFixed(1))
          : Number((100 / peersWithChange.length).toFixed(1))
        : 0;

    return {
      symbol: p.symbol,
      name: p.name,
      priceUsd: p.dexPriceUsd ?? p.navPrice,
      change24hPct: p.dexPriceChange24hPct,
      navPrice: p.navPrice,
      liquidityUsd: p.dexLiquidityUsd,
      weightPct,
    };
  });

  let peerAvgChange24hPct: number | null = null;
  if (peersWithChange.length > 0) {
    if (totalPeerLiq > 0) {
      const weighted = peersWithChange.reduce(
        (sum, p) =>
          sum + (p.dexPriceChange24hPct as number) * (Math.max(0, p.dexLiquidityUsd) / totalPeerLiq),
        0
      );
      peerAvgChange24hPct = Number(weighted.toFixed(2));
    } else {
      const avg =
        peersWithChange.reduce((sum, p) => sum + (p.dexPriceChange24hPct as number), 0) /
        peersWithChange.length;
      peerAvgChange24hPct = Number(avg.toFixed(2));
    }
  }

  let divergenceVsSectorPct: number | null = null;
  let relativeSignal: CompBasketAnchor["relativeSignal"] = "UNPRICED";

  if (target.dexPriceUsd !== null && peerAvgChange24hPct !== null) {
    if (target.dexPriceChange24hPct !== null && Number.isFinite(target.dexPriceChange24hPct)) {
      divergenceVsSectorPct = Number(
        (target.dexPriceChange24hPct - peerAvgChange24hPct).toFixed(2)
      );
      if (divergenceVsSectorPct >= 1.5) relativeSignal = "OUTPERFORMING_PEERS";
      else if (divergenceVsSectorPct <= -1.5) relativeSignal = "LAGGING_PEERS";
      else relativeSignal = "TRACKING_SECTOR";
    } else {
      relativeSignal = "TRACKING_SECTOR";
    }
  }

  const baseAnchor = target.navPrice ?? target.dexPriceUsd;
  let impliedFairValueBand: CompBasketAnchor["impliedFairValueBand"] = null;
  if (baseAnchor !== null && peerAvgChange24hPct !== null) {
    const mid = Number((baseAnchor * (1 + peerAvgChange24hPct / 100)).toFixed(2));
    impliedFairValueBand = {
      lowUsd: Number((mid * 0.985).toFixed(2)),
      midUsd: mid,
      highUsd: Number((mid * 1.015).toFixed(2)),
    };
  }

  let impliedFairValueNote =
    "No active peer change data available; anchor on onchain DEX depth and issuer metadata.";
  if (target.navPrice !== null && impliedFairValueBand && peerAvgChange24hPct !== null) {
    impliedFairValueNote = `Liquidity-weighted sector peers moved ${peerAvgChange24hPct >= 0 ? "+" : ""}${peerAvgChange24hPct}% (24h). Implied peer-beta band: $${impliedFairValueBand.lowUsd.toFixed(2)}–$${impliedFairValueBand.highUsd.toFixed(2)} (mid $${impliedFairValueBand.midUsd.toFixed(2)}) vs. ADGM NAV $${target.navPrice.toFixed(2)}.`;
  } else if (target.dexPriceUsd !== null && peerAvgChange24hPct !== null) {
    impliedFairValueNote = `Dark-NAV ticker (no Chainlink feed). Liquidity-weighted sector peers moved ${peerAvgChange24hPct >= 0 ? "+" : ""}${peerAvgChange24hPct}% (24h) vs. DEX spot $${target.dexPriceUsd.toFixed(2)}${divergenceVsSectorPct !== null ? ` (${divergenceVsSectorPct >= 0 ? "+" : ""}${divergenceVsSectorPct}% divergence)` : ""}.`;
  }

  return {
    sector: target.sectorTag,
    peers,
    peerAvgChange24hPct,
    divergenceVsSectorPct,
    relativeSignal,
    impliedFairValueBand,
    impliedFairValueNote,
  };
}

export function buildSectorBenchmarks(universe: EnrichedB20Stock[]): SectorBenchmark[] {
  const groups = new Map<string, EnrichedB20Stock[]>();
  for (const item of universe) {
    const list = groups.get(item.sectorTag) ?? [];
    list.push(item);
    groups.set(item.sectorTag, list);
  }

  const out: SectorBenchmark[] = [];
  for (const [sector, members] of groups.entries()) {
    const totalLiquidityUsd = members.reduce((s, m) => s + m.dexLiquidityUsd, 0);
    const totalVolume24hUsd = members.reduce((s, m) => s + m.dexVolume24hUsd, 0);

    const activeChg = members.filter(
      (m) => m.dexPriceChange24hPct !== null && m.dexLiquidityUsd > 0
    );
    const activeLiq = activeChg.reduce((s, m) => s + m.dexLiquidityUsd, 0);
    const weightedChange24hPct =
      activeChg.length > 0 && activeLiq > 0
        ? Number(
            activeChg
              .reduce(
                (s, m) => s + (m.dexPriceChange24hPct as number) * (m.dexLiquidityUsd / activeLiq),
                0
              )
              .toFixed(2)
          )
        : null;

    const topTickers = [...members]
      .sort((a, b) => b.dexVolume24hUsd - a.dexVolume24hUsd || b.dexLiquidityUsd - a.dexLiquidityUsd)
      .slice(0, 4)
      .map((m) => m.symbol);

    out.push({
      sector,
      tokenCount: members.length,
      preIpoCount: members.filter((m) => m.isPreIpo).length,
      darkNavCount: members.filter((m) => m.category === "DARK_NAV").length,
      totalLiquidityUsd: Math.round(totalLiquidityUsd),
      totalVolume24hUsd: Math.round(totalVolume24hUsd),
      weightedChange24hPct,
      topTickers,
    });
  }

  return out.sort(
    (a, b) => b.totalVolume24hUsd - a.totalVolume24hUsd || b.totalLiquidityUsd - a.totalLiquidityUsd
  );
}
