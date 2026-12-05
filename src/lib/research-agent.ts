import { keccak256, stringToHex } from "viem";
import { buildCompBasketAnchor, gatherStockCatalysts } from "./catalysts";
import type { AgentVerdict, EnrichedB20Stock, ResearchDossier } from "./types";

const COMPLIANCE_LINE =
  "Compliance: Economic exposure certificate only (no shareholder/voting rights); non-US eligible jurisdictions only. Not financial advice.";

function computeVerdict(stock: EnrichedB20Stock): {
  verdict: AgentVerdict;
  confidenceScore: number;
  headline: string;
  warnings: string[];
  navStaleHours: number | null;
} {
  const warnings: string[] = [];

  if (stock.pausedFeatures.length > 0) {
    warnings.push(`Paused B20 features detected: ${stock.pausedFeatures.join(", ")}.`);
  }

  let navStaleHours: number | null = null;
  if (stock.navUpdatedAt) {
    const ms = Date.now() - new Date(stock.navUpdatedAt).getTime();
    if (Number.isFinite(ms) && ms > 0) {
      navStaleHours = Number((ms / 3_600_000).toFixed(1));
      if (navStaleHours > 26) {
        warnings.push(
          `ADGM/Chainlink NAV updated ${navStaleHours}h ago (likely US market closed or corporate action window).`
        );
      }
    }
  }

  if (Math.abs(stock.multiplier - 1) > 1e-6) {
    warnings.push(
      `Active B20 multiplier ${stock.multiplier}x — 1 token represents ${stock.multiplier.toFixed(4)} share-equivalent units (use balanceOfUI).`
    );
  }

  if (stock.liquidityTier === "ILLIQUID" || stock.dexPriceUsd === null) {
    warnings.push(
      `Pool depth is $${Math.round(stock.dexLiquidityUsd).toLocaleString("en-US")} (<$5,000 minimum). Market execution blocked to prevent severe slippage.`
    );
    return {
      verdict: "ILLIQUID_ABSTAIN",
      confidenceScore: 88,
      headline: `${stock.symbol}: Insufficient Base DEX liquidity — agent abstains from execution`,
      warnings,
      navStaleHours,
    };
  }

  if (stock.liquidityTier === "THIN") {
    warnings.push(
      `Thin DEX liquidity ($${Math.round(stock.dexLiquidityUsd).toLocaleString("en-US")}). Cap order size at $${stock.maxSafeTradeUsd}.`
    );
  }

  if (stock.spreadVsNavPct !== null && stock.navPrice !== null) {
    if (stock.spreadVsNavPct <= -0.25) {
      return {
        verdict: "DISCOUNT_OPPORTUNITY",
        confidenceScore: stock.liquidityTier === "DEEP" ? 84 : 72,
        headline: `${stock.symbol} trades at ${stock.spreadVsNavPct}% discount to ADGM NAV ($${stock.dexPriceUsd.toFixed(2)} vs $${stock.navPrice.toFixed(2)})`,
        warnings,
        navStaleHours,
      };
    }
    if (stock.spreadVsNavPct >= 1.25) {
      warnings.push(
        `DEX spot is +${stock.spreadVsNavPct}% above latest reference NAV — avoid chasing thin off-hours prints.`
      );
      return {
        verdict: "PREMIUM_CAUTION",
        confidenceScore: 80,
        headline: `${stock.symbol} trades at +${stock.spreadVsNavPct}% premium over reference NAV`,
        warnings,
        navStaleHours,
      };
    }
    return {
      verdict: "FAIR_VALUE",
      confidenceScore: 82,
      headline: `${stock.symbol} tracks ADGM NAV tightly (${stock.spreadVsNavPct >= 0 ? "+" : ""}${stock.spreadVsNavPct}% spread)`,
      warnings,
      navStaleHours,
    };
  }

  return {
    verdict: "DARK_NAV_WATCH",
    confidenceScore: stock.liquidityTier === "DEEP" ? 74 : 61,
    headline: `${stock.symbol} is Dark-NAV (no Chainlink feed) — priced at $${stock.dexPriceUsd.toFixed(2)} on ${stock.primaryDex?.toUpperCase() || "Base DEX"}`,
    warnings,
    navStaleHours,
  };
}

function buildDeterministicNarrative(
  stock: EnrichedB20Stock,
  verdict: AgentVerdict,
  compNote: string,
  warnings: string[]
): string {
  const cap = stock.impliedMarketCapUsd
    ? `$${stock.impliedMarketCapUsd.toLocaleString("en-US")}`
    : "unpriced";
  const dexStr =
    stock.dexPriceUsd !== null
      ? `$${stock.dexPriceUsd.toFixed(2)} on ${stock.primaryDex?.toUpperCase() || "Base DEX"} ($${Math.round(stock.dexLiquidityUsd).toLocaleString("en-US")} depth, $${Math.round(stock.dexVolume24hUsd).toLocaleString("en-US")} 24h vol)`
      : "no active Base DEX pool";
  const navStr =
    stock.navPrice !== null
      ? `$${stock.navPrice.toFixed(2)} (${stock.spreadVsNavPct !== null ? `${stock.spreadVsNavPct >= 0 ? "+" : ""}${stock.spreadVsNavPct}% DEX spread` : "no DEX quote"})`
      : "no Chainlink NAV feed (Dark-NAV)";

  const actionLine =
    verdict === "ILLIQUID_ABSTAIN"
      ? `Guardrail Decision: ABSTAIN. Onchain liquidity is too thin for safe automated sizing.`
      : `Guardrail Decision: Max safe single order $${stock.maxSafeTradeUsd.toLocaleString("en-US")} (1.5% of active pool depth).`;

  return [
    `${stock.name} (${stock.symbol}) — ${stock.isPreIpo ? "Pre-IPO Private Equity B20 Certificate" : stock.category.replace("_", " ")} on Base.`,
    `Market Telemetry: Implied onchain supply value ${cap}; DEX spot ${dexStr}; Reference NAV ${navStr}.`,
    `Sector Anchor: ${compNote}`,
    actionLine,
    warnings.length ? `Risk Flags: ${warnings.join(" ")}` : "Risk Flags: No active pause or liquidity anomalies detected.",
    COMPLIANCE_LINE,
  ].join("\n\n");
}

/** True only if every number in the model's text appears verbatim in the verified facts. */
export function usesOnlyKnownNumbers(text: string, facts: string): boolean {
  const numbers = (s: string) => s.replace(/(\d),(?=\d{3})/g, "$1").match(/\d+(\.\d+)?/g) ?? [];
  const known = new Set(numbers(facts));
  return numbers(text).every((n) => known.has(n));
}

// The number check cannot catch a real figure used in the wrong place, so the source data (with its compliance line) always follows.
const withVerifiedData = (summary: string, verified: string) =>
  `AI summary:\n${summary}\n\nVerified data:\n\n${verified}`;

export async function tryOptionalFreeLlmSynthesis(
  fallbackNarrative: string,
  stock: Pick<EnrichedB20Stock, "name" | "symbol">,
  headline: string
): Promise<{ narrative: string; enhanced: boolean }> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const geminiKeys = [process.env.GEMINI_API_KEY, ...(process.env.GEMINI_BACKUP_KEYS ?? "").split(",")]
    .map((k) => k?.trim())
    .filter((k): k is string => Boolean(k));
  if (!groqKey && !geminiKeys.length) {
    return { narrative: fallbackNarrative, enhanced: false };
  }

  const prompt = `You are DarkNAV Agent on Base. Summarize this verified onchain data for ${stock.name} (${stock.symbol}) in exactly 3 crisp bullet points with no intro line (plain text, no markdown; copy numbers exactly as written and never round or compute new ones; do not add a compliance caveat, one is appended automatically):\nHeadline: ${headline}\nFacts:\n${fallbackNarrative}`;

  try {
    if (groqKey) {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model: "llama-3.1-8b-instant",
          messages: [{ role: "user", content: prompt }],
          temperature: 0.2,
          max_tokens: 280,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = json.choices?.[0]?.message?.content?.trim();
        if (text && usesOnlyKnownNumbers(text, prompt)) return { narrative: withVerifiedData(text, fallbackNarrative), enhanced: true };
      }
    }

  } catch {
    // Groq failed; try Gemini
  }

  // Backup keys are used only when the one before fails (quota, revoked key, timeout).
  for (const key of geminiKeys) {
    try {
      const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
          }),
          signal: AbortSignal.timeout(6000),
        }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        candidates?: Array<{
          finishReason?: string;
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        }>;
      };
      const candidate = json.candidates?.[0];
      // A reply can be split across parts; one that stopped early is not shown at all.
      const text =
        candidate?.finishReason && candidate.finishReason !== "STOP"
          ? undefined
          : candidate?.content?.parts
              ?.filter((p) => !p.thought)
              .map((p) => p.text ?? "")
              .join("")
              .trim();
      if (text && usesOnlyKnownNumbers(text, prompt)) return { narrative: withVerifiedData(text, fallbackNarrative), enhanced: true };
      break;
    } catch {
      // Try the next key, then fall back to the deterministic narrative
    }
  }

  return { narrative: fallbackNarrative, enhanced: false };
}

export async function generateResearchDossier(
  stock: EnrichedB20Stock,
  universe: EnrichedB20Stock[]
): Promise<ResearchDossier> {
  const [{ verdict, confidenceScore, headline, warnings, navStaleHours }, catalysts] =
    await Promise.all([
      Promise.resolve(computeVerdict(stock)),
      gatherStockCatalysts(stock),
    ]);

  const compAnchor = buildCompBasketAnchor(stock, universe);
  const deterministic = buildDeterministicNarrative(
    stock,
    verdict,
    compAnchor.impliedFairValueNote,
    warnings
  );
  const { narrative, enhanced } = await tryOptionalFreeLlmSynthesis(
    deterministic,
    stock,
    headline
  );

  const generatedAt = new Date().toISOString();
  const thesisPayload = JSON.stringify({
    symbol: stock.symbol,
    contractAddress: stock.contractAddress,
    verdict,
    dexPriceUsd: stock.dexPriceUsd,
    navPrice: stock.navPrice,
    spreadVsNavPct: stock.spreadVsNavPct,
    generatedAt: generatedAt.slice(0, 16),
  });

  return {
    symbol: stock.symbol,
    generatedAt,
    verdict,
    confidenceScore,
    headline,
    stock,
    compAnchor,
    catalysts,
    guardrails: {
      nonUsOnly: true,
      maxSafeOrderUsd: stock.maxSafeTradeUsd,
      navStaleHours,
      multiplierAdjusted: Math.abs(stock.multiplier - 1) > 1e-6,
      warnings,
    },
    agentNarrative: narrative,
    llmEnhanced: enhanced,
    thesisHash: keccak256(stringToHex(thesisPayload)),
  };
}
