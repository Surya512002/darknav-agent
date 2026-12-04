import { createPublicClient, http, parseAbi } from "viem";
import { base } from "viem/chains";
import type { NavFeedEntry, ProspectusEntry, RawB20Token } from "./types";

const COINBASE_STOCKS_API = "https://api.coinbase.com/v1/tokenized-stocks";
const CACHE_TTL_MS = 90_000;

export const PRE_IPO_SYMBOLS = new Set(["ANTc", "SPCXc", "CBRSc"]);

const SECTOR_MAP: Record<string, string> = {
  ANTc: "Pre-IPO AI Labs",
  SPCXc: "Pre-IPO Aerospace",
  CBRSc: "Pre-IPO AI Chips",
  NVDAc: "AI & Semiconductors",
  AMDc: "AI & Semiconductors",
  INTCc: "AI & Semiconductors",
  AVGOc: "AI & Semiconductors",
  MRVLc: "AI & Semiconductors",
  MUc: "AI & Semiconductors",
  LRCXc: "AI & Semiconductors",
  ARMc: "AI & Semiconductors",
  MSFTc: "AI Cloud & Big Tech",
  GOOGLc: "AI Cloud & Big Tech",
  AMZNc: "AI Cloud & Big Tech",
  METAc: "AI Cloud & Big Tech",
  AAPLc: "Consumer & Edge AI",
  TSLAc: "Autonomy & Robotics",
  ASTSc: "Space & Telecom",
  RKLBc: "Space & Telecom",
  CRCLc: "Onchain Fintech",
  MSTRc: "Crypto Treasuries",
  HOODc: "Fintech & Brokers",
  PLTRc: "Enterprise AI",
  IONQc: "Quantum Computing",
  MARAc: "Bitcoin Mining & Compute",
  WULFc: "Bitcoin Mining & Compute",
  HUTc: "Bitcoin Mining & Compute",
  RIOTc: "Bitcoin Mining & Compute",
  SOUNc: "Voice & Applied AI",
};

const AGGREGATOR_ABI = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
]);

interface CachedUniverse {
  fetchedAt: number;
  tokens: RawB20Token[];
  navFeeds: Map<string, string>;
  prospectuses: Map<string, { url: string; approvalDate: string | null }>;
  chainlinkLive: Map<string, { price: number; updatedAt: number }>;
}

let cache: CachedUniverse | null = null;

function getBaseClient() {
  const rpc = process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org";
  return createPublicClient({
    chain: base,
    transport: http(rpc, { timeout: 8_000 }),
  });
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { "User-Agent": "DarkNAV-Agent/0.1 (Base StocksMaxxing)" },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return (await res.json()) as T;
}

export async function fetchAllB20Tokens(): Promise<RawB20Token[]> {
  const all: RawB20Token[] = [];
  let pageToken: string | undefined;

  for (let i = 0; i < 6; i++) {
    const qs = new URLSearchParams({ page_size: "500" });
    if (pageToken) qs.set("page_token", pageToken);
    const data = await fetchJson<{ tokens?: RawB20Token[]; next_page_token?: string }>(
      `${COINBASE_STOCKS_API}?${qs.toString()}`
    );
    if (data.tokens?.length) {
      all.push(...data.tokens);
    }
    if (!data.next_page_token) break;
    pageToken = data.next_page_token;
  }

  return all;
}

export async function fetchNavFeedsMap(): Promise<Map<string, string>> {
  const data = await fetchJson<{ nav_feeds?: NavFeedEntry[] }>(
    `${COINBASE_STOCKS_API}/nav-feeds`
  );
  const map = new Map<string, string>();
  for (const item of data.nav_feeds ?? []) {
    map.set(item.contract_address.toLowerCase(), item.nav_feed_address);
  }
  return map;
}

export async function fetchProspectusesMap(): Promise<
  Map<string, { url: string; approvalDate: string | null }>
> {
  const data = await fetchJson<{ prospectuses?: ProspectusEntry[] }>(
    `${COINBASE_STOCKS_API}/prospectuses`
  );
  const map = new Map<string, { url: string; approvalDate: string | null }>();
  for (const item of data.prospectuses ?? []) {
    const doc = item.documents?.[0];
    if (doc?.url) {
      map.set(item.ticker.toUpperCase(), {
        url: doc.url,
        approvalDate: doc.approval_date ?? null,
      });
    }
  }
  return map;
}

export async function fetchChainlinkLivePrices(
  navFeeds: Map<string, string>
): Promise<Map<string, { price: number; updatedAt: number }>> {
  const out = new Map<string, { price: number; updatedAt: number }>();
  const client = getBaseClient();
  const entries = Array.from(navFeeds.entries());

  const results = await Promise.allSettled(
    entries.map(async ([tokenAddr, feedAddr]) => {
      const round = await client.readContract({
        address: feedAddr as `0x${string}`,
        abi: AGGREGATOR_ABI,
        functionName: "latestRoundData",
      });
      const price = Number(round[1]) / 1e8;
      const updatedAt = Number(round[3]);
      return { tokenAddr, price, updatedAt };
    })
  );

  for (const r of results) {
    if (r.status === "fulfilled" && Number.isFinite(r.value.price) && r.value.price > 0) {
      out.set(r.value.tokenAddr, {
        price: r.value.price,
        updatedAt: r.value.updatedAt,
      });
    }
  }
  return out;
}

export async function getRawB20Universe(forceRefresh = false): Promise<CachedUniverse> {
  if (!forceRefresh && cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return cache;
  }

  let tokens: RawB20Token[];
  let navFeeds: Map<string, string>;
  let prospectuses: CachedUniverse["prospectuses"];
  try {
    [tokens, navFeeds, prospectuses] = await Promise.all([
      fetchAllB20Tokens(),
      fetchNavFeedsMap().catch(() => cache?.navFeeds ?? new Map<string, string>()),
      fetchProspectusesMap().catch(
        () => cache?.prospectuses ?? new Map<string, { url: string; approvalDate: string | null }>()
      ),
    ]);
    if (tokens.length === 0) throw new Error("Coinbase B20 API returned zero tokens");
  } catch (err) {
    // Serve the last good snapshot rather than failing every page during an upstream outage.
    if (cache) return cache;
    throw err;
  }

  const chainlinkLive = await fetchChainlinkLivePrices(navFeeds).catch(
    () => new Map<string, { price: number; updatedAt: number }>()
  );

  cache = {
    fetchedAt: Date.now(),
    tokens,
    navFeeds,
    prospectuses,
    chainlinkLive,
  };
  return cache;
}

export function inferSector(symbol: string, name: string): string {
  if (SECTOR_MAP[symbol]) return SECTOR_MAP[symbol];
  const lower = name.toLowerCase();
  if (lower.includes("ai") || lower.includes("semiconductor") || lower.includes("nvidia")) {
    return "AI & Semiconductors";
  }
  if (lower.includes("space") || lower.includes("aerospace") || lower.includes("rocket")) {
    return "Aerospace & Defense";
  }
  if (lower.includes("bank") || lower.includes("financial") || lower.includes("pay")) {
    return "Fintech & Financials";
  }
  if (lower.includes("bio") || lower.includes("pharma") || lower.includes("health")) {
    return "Biotech & Health";
  }
  if (lower.includes("energy") || lower.includes("solar") || lower.includes("mining")) {
    return "Energy & Compute";
  }
  return "US Equities (Dark-NAV)";
}
