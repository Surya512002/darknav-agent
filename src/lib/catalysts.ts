import { fetchRecentB20Events } from "./b20-events";
import { computeCompValuationAnchor } from "./comp-valuation";
import type { CatalystItem, CompBasketAnchor, EnrichedB20Stock } from "./types";

export function buildCompBasketAnchor(
  target: EnrichedB20Stock,
  universe: EnrichedB20Stock[]
): CompBasketAnchor {
  return computeCompValuationAnchor(target, universe);
}

export interface SecEftsHit {
  _id?: string;
  _source?: {
    ciks?: string[];
    display_names?: string[];
    form?: string;
    file_date?: string;
    adsh?: string;
    biz_locations?: string[];
  };
}

export function buildSecFilingUrl(hit: SecEftsHit, fallbackQuery: string): string {
  const cikRaw = hit._source?.ciks?.[0];
  const adsh = hit._source?.adsh;
  if (cikRaw && adsh) {
    const cikNum = String(Number(cikRaw));
    const adshNoDash = adsh.replace(/-/g, "");
    return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${adshNoDash}/${adsh}-index.htm`;
  }
  return `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(fallbackQuery)}`;
}

function normalizeEntity(name: string): string {
  return name
    .replace(/\([^)]*\)/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(class [a-c]|inc|incorporated|corp|corporation|company|co|pbc|plc|ltd|limited|holdings?|nv|sa|de)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True only for filings by the issuer itself, not funds / SPVs that merely name it. */
export function isMatchingSecEntity(displayName: string, companyName: string): boolean {
  const company = normalizeEntity(companyName);
  return company.length > 0 && normalizeEntity(displayName) === company;
}

export async function gatherStockCatalysts(
  stock: EnrichedB20Stock
): Promise<CatalystItem[]> {
  const catalysts: CatalystItem[] = [];

  // 1. Coinbase B20 Mint & Supply Telemetry
  catalysts.push({
    source: "COINBASE_B20",
    title: `${stock.symbol} B20 Issuance & Share-Equivalent Supply`,
    summary: `Issued under ADGM SPV (${stock.adgmIsin || "N/A"}). Current supply: ${stock.totalSupplyRaw.toLocaleString("en-US", { maximumFractionDigits: 2 })} raw tokens (multiplier ${stock.multiplier}x = ${stock.shareEquivalentSupply.toLocaleString("en-US", { maximumFractionDigits: 2 })} share-equivalent units). First minted ${stock.firstMintDate ? stock.firstMintDate.slice(0, 10) : "recently"}.`,
    timestamp: stock.firstMintDate,
    url: `https://basescan.org/token/${stock.contractAddress}`,
  });

  // 2. Official ADGM Prospectus Document
  if (stock.prospectusUrl) {
    catalysts.push({
      source: "ADGM_PROSPECTUS",
      title: `Official ADGM Prospectus Available (${stock.symbol}${stock.prospectusApprovalDate ? ` • Approved ${stock.prospectusApprovalDate}` : ""})`,
      summary: `Regulated prospectus filed for ${stock.name} (ISIN ${stock.isin || "N/A"}, ADGM ISIN ${stock.adgmIsin || "N/A"}). Certificate over shares held in segregated custody (share-to-token ratio can change); no shareholder voting rights.`,
      timestamp: stock.prospectusApprovalDate,
      url: stock.prospectusUrl,
    });
  }

  // 3. Onchain DEX vs NAV Signal
  if (stock.dexPriceUsd !== null) {
    const spreadText =
      stock.spreadVsNavPct !== null
        ? `Trading at ${stock.spreadVsNavPct >= 0 ? "+" : ""}${stock.spreadVsNavPct}% vs. ADGM NAV ($${stock.navPrice?.toFixed(2)}).`
        : "No Chainlink NAV feed configured (Dark-NAV asset — DEX is primary 24/7 price discovery).";
    catalysts.push({
      source: "ONCHAIN_SUPPLY",
      title: `Base DEX Pool (${stock.primaryDex?.toUpperCase() || "DEX"}): $${stock.dexPriceUsd.toFixed(2)}`,
      summary: `${spreadText} Pool depth $${Math.round(stock.dexLiquidityUsd).toLocaleString("en-US")}, 24h volume $${Math.round(stock.dexVolume24hUsd).toLocaleString("en-US")}.`,
      timestamp: new Date().toISOString(),
      url: stock.dexPairUrl,
    });
  }

  // 4. Parallel: Base Mainnet B20 Announcement / Multiplier Logs + SEC EDGAR EFTS Filings
  const cleanCompany = stock.name
    .replace(/,?\s*(Inc\.|Corp\.|Corporation|PBC|plc|Ltd\.?|Co\.?)/gi, "")
    .trim();

  const secPromise = (async (): Promise<CatalystItem[]> => {
    if (cleanCompany.length < 3) return [];
    const items: CatalystItem[] = [];
    try {
      const q = `"${cleanCompany}"`;
      const forms = stock.isPreIpo ? "D,D/A,S-1" : "8-K,10-Q,10-K";
      const edgarUrl = `https://efts.sec.gov/LATEST/search-index?q=${encodeURIComponent(q)}&forms=${forms}`;
      const res = await fetch(edgarUrl, {
        headers: {
          "User-Agent": "DarkNAVAgent research@darknav.base.eth",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const json = (await res.json()) as { hits?: { hits?: SecEftsHit[] } };
        const all = json.hits?.hits ?? [];
        const hits = all
          .filter((h) => {
            const name = h._source?.display_names?.[0] || "";
            return Boolean(h._source?.form) && isMatchingSecEntity(name, stock.name);
          })
          .sort((a, b) =>
            (b._source?.file_date || "").localeCompare(a._source?.file_date || "")
          )
          .slice(0, 2);

        if (hits.length === 0 && stock.isPreIpo && all.length > 0) {
          items.push({
            source: "SEC_EDGAR",
            title: "Entity disambiguation: no issuer-filed SEC form in top results",
            summary: `${all.length} filing(s) mention ${cleanCompany}, but they come from other entities (funds/SPVs) and are excluded as catalysts.`,
            timestamp: null,
            url: `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(q)}&forms=${forms}`,
          });
        }

        for (const h of hits) {
          const src = h._source!;
          items.push({
            source: "SEC_EDGAR",
            title: `SEC Form ${src.form} (${src.file_date || "recent"})`,
            summary: `Matched entity: ${src.display_names?.[0] || cleanCompany}${src.biz_locations?.[0] ? ` • ${src.biz_locations[0]}` : ""}. Verified via SEC EDGAR EFTS.`,
            timestamp: src.file_date || null,
            url: buildSecFilingUrl(h, q),
          });
        }
      }
    } catch {
      // Non-fatal if SEC EDGAR times out
    }
    return items;
  })();

  const [b20Logs, secItems] = await Promise.all([
    fetchRecentB20Events(stock.contractAddress, stock.symbol),
    secPromise,
  ]);

  catalysts.push(...b20Logs, ...secItems);
  return catalysts;
}
