import assert from "node:assert/strict";
import test from "node:test";
import { decodeBuilderCodeSuffix, encodeBuilderCodeSuffix } from "../src/lib/builder-code";
import { planBasketFromPrompt } from "../src/lib/basket-planner";
import {
  classifyLiquidityTier,
  computeMaxSafeTradeUsd,
  estimatePriceImpactPct,
  evaluateOrderGuardrail,
} from "../src/lib/dex-liquidity";
import { buildSpreadReport } from "../src/lib/spread-scanner";
import { buildSectorBenchmarks, computeCompValuationAnchor } from "../src/lib/comp-valuation";
import { buildSecFilingUrl, isMatchingSecEntity } from "../src/lib/catalysts";
import { INDEX_TO_VERDICT, VERDICT_INDEX } from "../src/lib/oracle-abi";
import { buildX402Challenge, parseX402PaymentHeader, settleX402Payment } from "../src/lib/x402";
import { tryOptionalFreeLlmSynthesis, usesOnlyKnownNumbers } from "../src/lib/research-agent";
import { errorMessage } from "../src/lib/api";
import { getConfiguredBuilderCode } from "../src/lib/builder-code";
import { isAuthorizedCronRequest } from "../src/lib/autonomous-runner";
import type { EnrichedB20Stock } from "../src/lib/types";

const paymentHeader = (overrides: Record<string, unknown> = {}) =>
  Buffer.from(
    JSON.stringify({
      x402Version: 1,
      scheme: "exact",
      network: "base",
      payload: {
        signature: "0x" + "11".repeat(65),
        authorization: {
          from: "0x3333333333333333333333333333333333333333",
          to: "0x1111111111111111111111111111111111111111",
          value: "10000",
          validAfter: "0",
          validBefore: "9999999999",
          nonce: "0x" + "ab".repeat(32),
        },
      },
      ...overrides,
    })
  ).toString("base64");

test("ERC-8021 Builder Code roundtrip encoding and decoding", () => {
  const suffix = encodeBuilderCodeSuffix("bc_darknav");
  assert.ok(suffix.endsWith("80218021802180218021802180218021"));
  const decoded = decodeBuilderCodeSuffix(`0xdeadbeef${suffix.slice(2)}`);
  assert.equal(decoded.valid, true);
  assert.equal(decoded.schemaId, 0);
  assert.deepEqual(decoded.codes, ["bc_darknav"]);

  const multiSuffix = encodeBuilderCodeSuffix(["bc_darknav", "bc_bankr"]);
  const multiDecoded = decodeBuilderCodeSuffix(`0x12345678${multiSuffix.slice(2)}`);
  assert.equal(multiDecoded.valid, true);
  assert.deepEqual(multiDecoded.codes, ["bc_darknav", "bc_bankr"]);

  const invalidDecoded = decodeBuilderCodeSuffix("0xdeadbeef");
  assert.equal(invalidDecoded.valid, false);
  assert.deepEqual(invalidDecoded.codes, []);
});

test("Liquidity tier and max safe trade caps protect thin pools", () => {
  assert.equal(classifyLiquidityTier(0), "ILLIQUID");
  assert.equal(classifyLiquidityTier(115_000), "MODERATE");
  assert.equal(classifyLiquidityTier(1_133_000), "DEEP");
  assert.equal(computeMaxSafeTradeUsd(2_000), 0);
  assert.equal(computeMaxSafeTradeUsd(100_000), 1500);
});

test("Basket planner blocks illiquid CBRSc while sizing ANTc and SPCXc safely", () => {
  const mk = (overrides: Partial<EnrichedB20Stock>): EnrichedB20Stock => ({
    contractAddress: "0x0000000000000000000000000000000000000001",
    symbol: "TESTc",
    name: "Test Corp",
    decimals: 8,
    iconUrl: null,
    category: "PRE_IPO",
    isPreIpo: true,
    totalSupplyRaw: 1000,
    multiplier: 1,
    shareEquivalentSupply: 1000,
    navPrice: 100,
    navUpdatedAt: new Date().toISOString(),
    navFeedAddress: null,
    chainlinkLivePrice: null,
    chainlinkUpdatedAt: null,
    dexPriceUsd: 99,
    dexLiquidityUsd: 200_000,
    dexVolume24hUsd: 500_000,
    dexPriceChange24hPct: 1.2,
    primaryDex: "uniswap",
    dexPairUrl: null,
    spreadVsNavPct: -1,
    impliedMarketCapUsd: 99_000,
    maxSafeTradeUsd: 3000,
    liquidityTier: "MODERATE",
    pausedFeatures: [],
    firstMintDate: null,
    isin: null,
    adgmIsin: null,
    prospectusUrl: null,
    prospectusApprovalDate: null,
    sectorTag: "Pre-IPO AI Labs",
    ...overrides,
  });

  const universe: EnrichedB20Stock[] = [
    mk({ symbol: "ANTc", name: "Anthropic, PBC", dexLiquidityUsd: 115_966, maxSafeTradeUsd: 1739 }),
    mk({ symbol: "SPCXc", name: "SpaceX", dexLiquidityUsd: 1_133_157, maxSafeTradeUsd: 16997 }),
    mk({
      symbol: "CBRSc",
      name: "Cerebras Systems Inc.",
      dexPriceUsd: null,
      dexLiquidityUsd: 0,
      maxSafeTradeUsd: 0,
      liquidityTier: "ILLIQUID",
    }),
  ];

  const plan = planBasketFromPrompt("Build a $100 Pre-IPO basket", 100, universe);
  assert.equal(plan.legs.length, 2);
  assert.equal(plan.blockedLegs.length, 1);
  assert.equal(plan.blockedLegs[0].symbol, "CBRSc");
  assert.ok(plan.builderCodeSuffixHex.endsWith("80218021802180218021802180218021"));

  const report = buildSpreadReport([
    mk({ symbol: "SPCXc", spreadVsNavPct: -0.45, dexLiquidityUsd: 1_000_000 }),
    mk({ symbol: "TSLAc", spreadVsNavPct: 0.75, dexLiquidityUsd: 500_000 }),
    mk({
      symbol: "HOODc",
      category: "DARK_NAV",
      isPreIpo: false,
      navPrice: null,
      spreadVsNavPct: null,
      dexVolume24hUsd: 900_000,
    }),
  ]);
  assert.equal(report.topDiscounts[0].symbol, "SPCXc");
  assert.equal(report.topPremiums[0].symbol, "TSLAc");
  assert.equal(report.topDarkNavActive[0].symbol, "HOODc");
});

test("Liquidity guardrail simulator computes impact and PASS/CAPPED/ABSTAIN verdicts", () => {
  const mk = (overrides: Partial<EnrichedB20Stock>): EnrichedB20Stock => ({
    contractAddress: "0x0000000000000000000000000000000000000001",
    symbol: "ANTc",
    name: "Anthropic, PBC",
    decimals: 8,
    iconUrl: null,
    category: "PRE_IPO",
    isPreIpo: true,
    totalSupplyRaw: 18000,
    multiplier: 1,
    shareEquivalentSupply: 18000,
    navPrice: 91.44,
    navUpdatedAt: new Date().toISOString(),
    navFeedAddress: null,
    chainlinkLivePrice: null,
    chainlinkUpdatedAt: null,
    dexPriceUsd: 91.75,
    dexLiquidityUsd: 116_000,
    dexVolume24hUsd: 220_000,
    dexPriceChange24hPct: 0.5,
    primaryDex: "uniswap",
    dexPairUrl: null,
    spreadVsNavPct: 0.34,
    impliedMarketCapUsd: 1_650_000,
    maxSafeTradeUsd: 1740,
    liquidityTier: "MODERATE",
    pausedFeatures: [],
    firstMintDate: null,
    isin: null,
    adgmIsin: null,
    prospectusUrl: null,
    prospectusApprovalDate: null,
    sectorTag: "Pre-IPO AI Labs",
    ...overrides,
  });

  assert.equal(estimatePriceImpactPct(0, 100_000), 0);
  assert.equal(estimatePriceImpactPct(100, 0), 100);

  const pass = evaluateOrderGuardrail(mk({}), 1000);
  assert.equal(pass.decision, "PASS");
  assert.equal(pass.approvedUsd, 1000);

  const capped = evaluateOrderGuardrail(mk({}), 5000);
  assert.equal(capped.decision, "CAPPED");
  assert.equal(capped.approvedUsd, 1740);
  assert.ok(capped.rawImpactPct > capped.guardedImpactPct);

  const abstain = evaluateOrderGuardrail(
    mk({ symbol: "CBRSc", dexPriceUsd: null, dexLiquidityUsd: 0, maxSafeTradeUsd: 0, liquidityTier: "ILLIQUID" }),
    500
  );
  assert.equal(abstain.decision, "ABSTAIN");
  assert.equal(abstain.approvedUsd, 0);
});

test("Comp valuation anchor weights peers by liquidity and computes sector benchmarks", () => {
  const mk = (overrides: Partial<EnrichedB20Stock>): EnrichedB20Stock => ({
    contractAddress: "0x0000000000000000000000000000000000000001",
    symbol: "ANTc",
    name: "Anthropic, PBC",
    decimals: 8,
    iconUrl: null,
    category: "PRE_IPO",
    isPreIpo: true,
    totalSupplyRaw: 18000,
    multiplier: 1,
    shareEquivalentSupply: 18000,
    navPrice: 100,
    navUpdatedAt: new Date().toISOString(),
    navFeedAddress: null,
    chainlinkLivePrice: null,
    chainlinkUpdatedAt: null,
    dexPriceUsd: 100,
    dexLiquidityUsd: 120_000,
    dexVolume24hUsd: 220_000,
    dexPriceChange24hPct: -1.0,
    primaryDex: "uniswap",
    dexPairUrl: null,
    spreadVsNavPct: 0,
    impliedMarketCapUsd: 1_800_000,
    maxSafeTradeUsd: 1800,
    liquidityTier: "MODERATE",
    pausedFeatures: [],
    firstMintDate: null,
    isin: null,
    adgmIsin: null,
    prospectusUrl: null,
    prospectusApprovalDate: null,
    sectorTag: "Pre-IPO AI Labs",
    ...overrides,
  });

  const universe: EnrichedB20Stock[] = [
    mk({ symbol: "ANTc", dexPriceChange24hPct: -1.0 }),
    mk({
      symbol: "NVDAc",
      category: "NAV_ANCHORED",
      isPreIpo: false,
      sectorTag: "AI & Semiconductors",
      dexLiquidityUsd: 1_800_000,
      dexVolume24hUsd: 30_000_000,
      dexPriceChange24hPct: 4.0,
    }),
    mk({
      symbol: "MSFTc",
      category: "NAV_ANCHORED",
      isPreIpo: false,
      sectorTag: "AI Cloud & Big Tech",
      dexLiquidityUsd: 200_000,
      dexVolume24hUsd: 1_000_000,
      dexPriceChange24hPct: -6.0,
    }),
  ];

  // Weighted peer change = 4.0 * 0.9 + (-6.0) * 0.1 = +3.0%; ANTc (-1.0%) lags by -4.0%
  const anchor = computeCompValuationAnchor(universe[0], universe);
  assert.equal(anchor.peerAvgChange24hPct, 3.0);
  assert.equal(anchor.divergenceVsSectorPct, -4.0);
  assert.equal(anchor.relativeSignal, "LAGGING_PEERS");
  assert.equal(anchor.impliedFairValueBand?.midUsd, 103);

  const sectors = buildSectorBenchmarks(universe);
  assert.equal(sectors[0].sector, "AI & Semiconductors");
  assert.equal(sectors[0].weightedChange24hPct, 4.0);
});

test("x402 builds strict HTTP 402 challenges and parses signed payment headers", () => {
  const challenge = buildX402Challenge({
    resource: "/api/x402/research/ANTc",
    description: "Anthropic dossier",
    priceUsdc: "0.01",
    payTo: "0x1111111111111111111111111111111111111111",
  });
  assert.equal(challenge.x402Version, 1);
  assert.equal(challenge.accepts[0].maxAmountRequired, "10000");
  assert.equal(challenge.accepts[0].network, "base");

  const parsed = parseX402PaymentHeader(paymentHeader());
  assert.equal(parsed?.value, BigInt(10000));
  assert.equal(parseX402PaymentHeader(paymentHeader({ network: "base-sepolia" })), null);
  assert.equal(parseX402PaymentHeader("0x" + "ab".repeat(32)), null); // bare tx hashes no longer pay
  assert.equal(parseX402PaymentHeader("invalid-header"), null);
});

test("SEC EDGAR helper builds direct archive URLs and filters lookalike LP funds", () => {
  const url = buildSecFilingUrl(
    {
      _source: {
        ciks: ["0001181412"],
        adsh: "0001181412-19-000004",
        form: "D/A",
      },
    },
    "Space Exploration Technologies"
  );
  assert.equal(
    url,
    "https://www.sec.gov/Archives/edgar/data/1181412/000118141219000004/0001181412-19-000004-index.htm"
  );

  assert.equal(
    isMatchingSecEntity("Anthropic Capital Fund, LP (CIK 0001931731)", "Anthropic, PBC"),
    false
  );
  assert.equal(
    isMatchingSecEntity(
      "SPACE EXPLORATION TECHNOLOGIES CORP (CIK 0001181412)",
      "Space Exploration Technologies Corp."
    ),
    true
  );
});

test("Oracle verdict enums map symmetrically and cron auth fails closed", () => {
  for (const [verdict, idx] of Object.entries(VERDICT_INDEX)) {
    assert.equal(INDEX_TO_VERDICT[idx], verdict);
  }

  assert.equal(isAuthorizedCronRequest(null, undefined), true);
  assert.equal(isAuthorizedCronRequest(null, undefined, true), false);
  assert.equal(isAuthorizedCronRequest("Bearer my-secret", "my-secret"), true);
  assert.equal(isAuthorizedCronRequest("Bearer wrong", "my-secret"), false);
  assert.equal(isAuthorizedCronRequest(null, "my-secret"), false);
});

test("Hardening: SPV filings rejected, errors redacted, x402 refuses testnet and unset payTo", async () => {
  assert.equal(
    isMatchingSecEntity("Anthropic II Feb 2026 a Series of CGF2021 LLC  (CIK 0002117469)", "Anthropic, PBC"),
    false
  );
  assert.equal(isMatchingSecEntity("NVIDIA CORP  (NVDA)  (CIK 0001045810)", "NVIDIA Corporation"), true);
  assert.equal(errorMessage(new Error("boom https://rpc.example/v2/KEY\nstack"), "x"), "boom [url]");
  const payTo = "0x1111111111111111111111111111111111111111";
  const reason = async (header: string, to = payTo, min = 10000) =>
    (await settleX402Payment(header, BigInt(min), to)).reason ?? "";
  assert.match(await reason(paymentHeader(), "0x000000000000000000000000000000000000dEaD"), /AGENT_WALLET_ADDRESS/);
  assert.match(await reason(paymentHeader(), "0x2222222222222222222222222222222222222222"), /wrong address/);
  assert.match(await reason(paymentHeader(), payTo, 20000), /below the price/);
  delete process.env.AGENT_PRIVATE_KEY;
  assert.match(await reason(paymentHeader()), /AGENT_PRIVATE_KEY/);
  assert.equal(getConfiguredBuilderCode("bad code; <x>"), getConfiguredBuilderCode());
  const universe = [] as EnrichedB20Stock[];
  assert.equal(planBasketFromPrompt("Build a $150 Pre-IPO AI basket", 150, universe).blockedLegs[1].symbol, "SPCXc");
});

test("LLM summaries with numbers absent from the facts are rejected", () => {
  const facts = "DEX spot $116.84, depth $111,269, spread -0.06%";
  assert.equal(usesOnlyKnownNumbers("Spot $116.84 with $111269 depth (-0.06%)", facts), true);
  assert.equal(usesOnlyKnownNumbers("Spot is about $117", facts), false);
});

test("Gemini backup keys are tried in order when a key fails", async () => {
  const realFetch = globalThis.fetch;
  const saved = { ...process.env };
  delete process.env.GROQ_API_KEY;
  process.env.GEMINI_API_KEY = "first";
  process.env.GEMINI_BACKUP_KEYS = " second , third ";
  const used: string[] = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const key = (init?.headers as Record<string, string>)["x-goog-api-key"];
    used.push(key);
    if (key === "first") return new Response("quota", { status: 429 });
    if (key === "second") throw new Error("timeout");
    return Response.json({ candidates: [{ content: { parts: [{ text: "Tracks NAV" }] } }] });
  }) as typeof fetch;
  try {
    const out = await tryOptionalFreeLlmSynthesis("facts", { name: "Anthropic", symbol: "ANTc" }, "headline");
    assert.equal(out.enhanced, true);
    assert.deepEqual(used, ["first", "second", "third"]);
  } finally {
    globalThis.fetch = realFetch;
    process.env = saved;
  }
});

test("Gemini replies split across parts are joined, and early-stopped replies are dropped", async () => {
  const realFetch = globalThis.fetch;
  const saved = { ...process.env };
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_BACKUP_KEYS;
  process.env.GEMINI_API_KEY = "k";
  let finishReason = "STOP";
  globalThis.fetch = (async () =>
    Response.json({
      candidates: [
        { finishReason, content: { parts: [{ text: "hidden", thought: true }, { text: "Tracks " }, { text: "NAV closely" }] } },
      ],
    })) as typeof fetch;
  const run = () => tryOptionalFreeLlmSynthesis("facts", { name: "Anthropic", symbol: "ANTc" }, "headline");
  try {
    const out = await run();
    assert.ok(out.narrative.startsWith("AI summary:\nTracks NAV closely\n"));
    finishReason = "MAX_TOKENS";
    assert.deepEqual(await run(), { narrative: "facts", enhanced: false });
  } finally {
    globalThis.fetch = realFetch;
    process.env = saved;
  }
});
