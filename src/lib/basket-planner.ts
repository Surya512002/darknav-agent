import { encodeBuilderCodeSuffix, getConfiguredBuilderCode } from "./builder-code";
import type { BasketLeg, BasketQuotePlan, EnrichedB20Stock } from "./types";

const BASE_USDC_ADDRESS = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

interface StrategyPreset {
  name: string;
  allocations: Array<{ symbol: string; weightPct: number }>;
}

const PRESETS: Record<string, StrategyPreset> = {
  "pre-ipo": {
    name: "Pre-IPO Frontier Basket (Anthropic + SpaceX + Cerebras Guarded)",
    allocations: [
      { symbol: "ANTc", weightPct: 45 },
      { symbol: "SPCXc", weightPct: 45 },
      { symbol: "CBRSc", weightPct: 10 },
    ],
  },
  "ai-stack": {
    name: "Full-Stack AI (Pre-IPO Labs + Public Silicon)",
    allocations: [
      { symbol: "ANTc", weightPct: 35 },
      { symbol: "NVDAc", weightPct: 35 },
      { symbol: "GOOGLc", weightPct: 15 },
      { symbol: "CBRSc", weightPct: 15 },
    ],
  },
  "dark-nav-movers": {
    name: "High-Liquidity Dark-NAV Momentum Basket",
    allocations: [
      { symbol: "HOODc", weightPct: 35 },
      { symbol: "PLTRc", weightPct: 35 },
      { symbol: "MARAc", weightPct: 30 },
    ],
  },
};

export function planBasketFromPrompt(
  prompt: string,
  budgetUsd: number,
  universe: EnrichedB20Stock[],
  customSymbols?: string[],
  customBuilderCode?: string
): BasketQuotePlan {
  const safeBudget = Math.max(10, Math.min(250_000, Number(budgetUsd) || 100));
  const bySymbol = new Map(universe.map((s) => [s.symbol.toUpperCase(), s]));

  let preset = PRESETS["pre-ipo"];
  const lower = prompt.toLowerCase();
  if (/\b(dark|hoodc?|pltrc?)\b/.test(lower)) {
    preset = PRESETS["dark-nav-movers"];
  } else if (!/pre-?ipo/.test(lower) && /\b(ai|nvdac?|chips?)\b/.test(lower)) {
    preset = PRESETS["ai-stack"];
  }

  let targets = preset.allocations;
  let strategyName = preset.name;

  if (customSymbols && customSymbols.length > 0) {
    const valid = customSymbols
      .map((s) => s.trim())
      .filter((s) => bySymbol.has(s.toUpperCase()));
    if (valid.length > 0) {
      const equal = Math.floor(100 / valid.length);
      targets = valid.map((sym, idx) => ({
        symbol: bySymbol.get(sym.toUpperCase())!.symbol,
        weightPct: idx === 0 ? 100 - equal * (valid.length - 1) : equal,
      }));
      strategyName = `Custom Guarded Basket (${targets.map((t) => t.symbol).join(" + ")})`;
    }
  } else {
    // Detect explicit B20 symbols mentioned in natural language (e.g. "ANTc", "SPCXc")
    const mentioned = universe
      .filter((u) => new RegExp(`\\b${u.symbol}\\b`, "i").test(prompt))
      .slice(0, 5);
    if (mentioned.length > 0) {
      const equal = Math.floor(100 / mentioned.length);
      targets = mentioned.map((m, idx) => ({
        symbol: m.symbol,
        weightPct: idx === 0 ? 100 - equal * (mentioned.length - 1) : equal,
      }));
      strategyName = `Prompt-Matched Guarded Basket (${targets.map((t) => t.symbol).join(" + ")})`;
    }
  }

  const legs: BasketLeg[] = [];
  const blockedLegs: Array<{ symbol: string; reason: string }> = [];

  for (const target of targets) {
    const stock = bySymbol.get(target.symbol.toUpperCase());
    if (!stock) {
      blockedLegs.push({ symbol: target.symbol, reason: "Token not found in Base B20 registry." });
      continue;
    }
    if (stock.pausedFeatures.length > 0) {
      blockedLegs.push({
        symbol: stock.symbol,
        reason: `Paused B20 features: ${stock.pausedFeatures.join(", ")}.`,
      });
      continue;
    }
    if (stock.dexPriceUsd === null || stock.liquidityTier === "ILLIQUID") {
      blockedLegs.push({
        symbol: stock.symbol,
        reason: `Blocked by Liquidity Guard: pool depth is $${Math.round(stock.dexLiquidityUsd).toLocaleString("en-US")} (<$5,000 safe minimum).`,
      });
      continue;
    }

    const desiredUsd = Number(((safeBudget * target.weightPct) / 100).toFixed(2));
    const safeWithinDepth = desiredUsd <= stock.maxSafeTradeUsd;
    const cappedUsd = safeWithinDepth ? desiredUsd : stock.maxSafeTradeUsd;

    legs.push({
      symbol: stock.symbol,
      contractAddress: stock.contractAddress,
      weightPct: target.weightPct,
      amountUsd: cappedUsd,
      dexPriceUsd: stock.dexPriceUsd,
      navPrice: stock.navPrice,
      spreadVsNavPct: stock.spreadVsNavPct,
      liquidityUsd: stock.dexLiquidityUsd,
      safeWithinDepth,
      primaryDex: stock.primaryDex,
    });
  }

  const builderCode = getConfiguredBuilderCode(customBuilderCode);
  const builderCodeSuffixHex = encodeBuilderCodeSuffix(builderCode);
  const totalExecutableUsd = Number(
    legs.reduce((sum, l) => sum + l.amountUsd, 0).toFixed(2)
  );

  return {
    strategyName,
    budgetUsd: safeBudget,
    builderCode,
    builderCodeSuffixHex,
    legs,
    blockedLegs,
    totalExecutableUsd,
    complianceNote:
      "Non-custodial transaction preview only. Eligible non-US jurisdictions only. B20 tokens represent economic exposure certificates without shareholder voting rights.",
    calldataPreview: {
      chainId: 8453,
      network: "Base Mainnet (or Base Sepolia 84532 for testnet demo)",
      usdcAddress: BASE_USDC_ADDRESS,
      erc8021DataSuffix: builderCodeSuffixHex,
      note: `Append ERC-8021 dataSuffix (${builderCode}) to user wallet sendTransaction / writeContract calls for Base Builder attribution.`,
    },
  };
}
