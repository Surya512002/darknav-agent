export type StockCategory = "PRE_IPO" | "NAV_ANCHORED" | "DARK_NAV";

export type LiquidityTier = "DEEP" | "MODERATE" | "THIN" | "ILLIQUID";

export type AgentVerdict =
  | "DISCOUNT_OPPORTUNITY"
  | "FAIR_VALUE"
  | "PREMIUM_CAUTION"
  | "ILLIQUID_ABSTAIN"
  | "DARK_NAV_WATCH";

export interface RawB20Token {
  contract_address: string;
  symbol: string;
  name: string;
  decimals: number;
  icon_url?: string;
  total_supply?: number;
  isin?: string;
  adgm_isin?: string;
  multiplier?: number;
  paused_features?: string[];
  nav_price?: number;
  nav_price_updated_at?: string;
  first_mint_date?: string;
  description?: string;
}

export interface NavFeedEntry {
  contract_address: string;
  nav_feed_address: string;
}

export interface ProspectusDoc {
  type: string;
  approval_date?: string;
  url: string;
}

export interface ProspectusEntry {
  ticker: string;
  isin?: string;
  documents: ProspectusDoc[];
}

export interface DexPairSummary {
  dexId: string;
  pairAddress: string;
  quoteSymbol: string;
  priceUsd: number;
  liquidityUsd: number;
  volume24hUsd: number;
  priceChange24hPct: number;
  url: string;
}

export interface EnrichedB20Stock {
  contractAddress: string;
  symbol: string;
  name: string;
  decimals: number;
  iconUrl: string | null;
  category: StockCategory;
  isPreIpo: boolean;
  totalSupplyRaw: number;
  multiplier: number;
  shareEquivalentSupply: number;
  navPrice: number | null;
  navUpdatedAt: string | null;
  navFeedAddress: string | null;
  chainlinkLivePrice: number | null;
  chainlinkUpdatedAt: number | null;
  dexPriceUsd: number | null;
  dexLiquidityUsd: number;
  dexVolume24hUsd: number;
  dexPriceChange24hPct: number | null;
  primaryDex: string | null;
  dexPairUrl: string | null;
  spreadVsNavPct: number | null;
  impliedMarketCapUsd: number | null;
  maxSafeTradeUsd: number;
  liquidityTier: LiquidityTier;
  pausedFeatures: string[];
  firstMintDate: string | null;
  isin: string | null;
  adgmIsin: string | null;
  prospectusUrl: string | null;
  prospectusApprovalDate: string | null;
  sectorTag: string;
}

export interface SpreadOpportunity {
  symbol: string;
  name: string;
  category: StockCategory;
  dexPriceUsd: number;
  navPrice: number;
  spreadVsNavPct: number;
  dexLiquidityUsd: number;
  maxSafeTradeUsd: number;
  primaryDex: string | null;
  multiplier: number;
  signal: "DISCOUNT" | "PREMIUM" | "PARITY";
}

export interface SwapCalldataResult {
  symbol: string;
  tokenOut: string;
  amountInUsdc: number;
  expectedOutFormatted: string;
  expectedOutUsd: number;
  estimatedGasUsd: number;
  routerAddress: string;
  /** False for quote-only previews: calldata is just the suffix and must not be sent. */
  executable: boolean;
  calldataWithBuilderCode: `0x${string}`;
  builderCode: string;
  erc8021Suffix: `0x${string}`;
}

export type GuardrailDecision = "PASS" | "CAPPED" | "ABSTAIN";

export interface OrderGuardrailCheck {
  symbol: string;
  desiredUsd: number;
  approvedUsd: number;
  decision: GuardrailDecision;
  liquidityTier: LiquidityTier;
  poolLiquidityUsd: number;
  maxSafeTradeUsd: number;
  rawImpactPct: number;
  guardedImpactPct: number;
  reasons: string[];
}

export interface CompBasketAnchor {
  sector: string;
  peers: Array<{
    symbol: string;
    name: string;
    priceUsd: number | null;
    change24hPct: number | null;
    navPrice: number | null;
    liquidityUsd: number;
    weightPct: number;
  }>;
  peerAvgChange24hPct: number | null;
  divergenceVsSectorPct: number | null;
  relativeSignal:
    | "OUTPERFORMING_PEERS"
    | "TRACKING_SECTOR"
    | "LAGGING_PEERS"
    | "UNPRICED";
  impliedFairValueBand: {
    lowUsd: number;
    midUsd: number;
    highUsd: number;
  } | null;
  impliedFairValueNote: string;
}

export interface SectorBenchmark {
  sector: string;
  tokenCount: number;
  preIpoCount: number;
  darkNavCount: number;
  totalLiquidityUsd: number;
  totalVolume24hUsd: number;
  weightedChange24hPct: number | null;
  topTickers: string[];
}

export interface CatalystItem {
  source:
    | "COINBASE_B20"
    | "ADGM_PROSPECTUS"
    | "SEC_EDGAR"
    | "ONCHAIN_SUPPLY"
    | "B20_ANNOUNCEMENT";
  title: string;
  summary: string;
  timestamp: string | null;
  url: string | null;
}

export interface ResearchDossier {
  symbol: string;
  generatedAt: string;
  verdict: AgentVerdict;
  confidenceScore: number;
  headline: string;
  stock: EnrichedB20Stock;
  compAnchor: CompBasketAnchor;
  catalysts: CatalystItem[];
  guardrails: {
    nonUsOnly: boolean;
    maxSafeOrderUsd: number;
    navStaleHours: number | null;
    multiplierAdjusted: boolean;
    warnings: string[];
  };
  agentNarrative: string;
  llmEnhanced: boolean;
  thesisHash: string;
}

export interface BasketLeg {
  symbol: string;
  contractAddress: string;
  weightPct: number;
  amountUsd: number;
  dexPriceUsd: number | null;
  navPrice: number | null;
  spreadVsNavPct: number | null;
  liquidityUsd: number;
  safeWithinDepth: boolean;
  primaryDex: string | null;
}

export interface BasketQuotePlan {
  strategyName: string;
  budgetUsd: number;
  builderCode: string;
  builderCodeSuffixHex: string;
  legs: BasketLeg[];
  blockedLegs: Array<{ symbol: string; reason: string }>;
  totalExecutableUsd: number;
  complianceNote: string;
  calldataPreview: {
    chainId: number;
    network: string;
    usdcAddress: string;
    erc8021DataSuffix: string;
    note: string;
  };
}
