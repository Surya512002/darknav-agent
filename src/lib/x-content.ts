import type { EnrichedB20Stock } from "./types";

export interface DailyXPost {
  dayNumber: number;
  dateIso: string;
  theme: string;
  postText: string;
  characterCount: number;
}

const DAILY_THEMES = [
  "Day 1 — The Dark-NAV Discovery",
  "Day 2 — Pre-IPO Live Telemetry (ANTc & SPCXc)",
  "Day 3 — Liquidity Guard Saves Traders from Thin Pools (CBRSc)",
  "Day 4 — ERC-8021 Builder Codes + Zero-Capital Architecture",
  "Day 5 — Sector Comp Anchoring for Unpriced B20 Stocks",
  "Day 6 — x402 Machine-to-Machine Research API ($0.01 USDC)",
  "Day 7 — SEC EDGAR + Official ADGM Prospectus Reader",
  "Day 8 — Onchain Thesis Commitments on Base",
  "Day 9 — Non-Custodial Guarded Basket Execution",
  "Day 10 — Bankr Skill Integration (SKILL.md)",
  "Day 11 — Full-Universe Stress Test",
  "Day 12 — Open-Source Release & Security Checks",
  "Day 13 — Live 2-Minute Loom Demo Walkthrough",
  "Day 14 — Final Stocks Maxxing Season Submission",
];

/** Build-in-Public day number: Day 1 is 28 Nov 2026 (UTC), clamped to 1-14. */
export function currentCampaignDay(now = new Date()): number {
  const day = Math.floor((now.getTime() - Date.UTC(2026, 10, 28)) / 86_400_000) + 1;
  return Math.max(1, Math.min(14, day));
}

export function generateDailyXPost(
  dayNumber: number,
  universe: EnrichedB20Stock[],
  stats: {
    totalTokens: number;
    darkNavCount: number;
    chainlinkFeedCount: number;
    nonOneMultiplierCount: number;
  }
): DailyXPost {
  const clampedDay = Math.max(1, Math.min(14, Math.floor(dayNumber || 1)));
  const antc = universe.find((s) => s.symbol === "ANTc");
  const spcxc = universe.find((s) => s.symbol === "SPCXc");
  const cbrsc = universe.find((s) => s.symbol === "CBRSc");

  const antcLine = antc?.dexPriceUsd
    ? `ANTc (Anthropic): $${antc.dexPriceUsd.toFixed(2)} DEX vs $${antc.navPrice?.toFixed(2) ?? "?"} NAV (${antc.spreadVsNavPct ?? 0}% spread)`
    : "ANTc (Anthropic): live Pre-IPO B20 tracking";

  const spcxLine = spcxc?.dexPriceUsd
    ? `SPCXc (SpaceX): $${spcxc.dexPriceUsd.toFixed(2)} DEX | $${Math.round(spcxc.dexVolume24hUsd / 1e6 * 10) / 10}M 24h vol`
    : "SPCXc (SpaceX): live 24/7 DEX tracking";

  const cbrsLine = cbrsc
    ? `CBRSc (Cerebras): $${Math.round(cbrsc.dexLiquidityUsd)} DEX depth -> Guardrail ABSTAIN`
    : "Low-liquidity pools -> auto-blocked by Guardrail";

  const templates: Record<number, string> = {
    1: `Building DarkNAV Agent for @buildonbase Stocks Maxxing Season (Day 1/14) 🔵📈

Audited Coinbase's live B20 API today:
• ${stats.totalTokens} tokenized stocks live on Base
• Only ${stats.chainlinkFeedCount} have Chainlink NAV feeds
• ${stats.darkNavCount} are "Dark-NAV" — including Pre-IPO Anthropic (ANTc), SpaceX (SPCXc) & Cerebras (CBRSc)

TradFi terminals can't price these 24/7. So I'm building the autonomous research & liquidity-safety agent for them (at $0 infra cost).

Live snapshot right now:
→ ${antcLine}
→ ${spcxLine}
→ ${cbrsLine}

Follow along as I ship daily toward Dec 12! #Base #StocksMaxxing`,

    2: `Day 2 building DarkNAV Agent on @buildonbase 🔵

Most trading bots only look at AAPL & NVDA. Meanwhile on Base Mainnet right now:
• ${antcLine}
• ${spcxLine}

Wired Coinbase's Tokenized Stocks API + direct Base RPC Chainlink reads + DexScreener pool depth into one live scanner. Next up: ADGM prospectus + SEC EDGAR catalyst matching.

#BuildInPublic #StocksMaxxing`,

    3: `Day 3 on @buildonbase Stocks Maxxing 🔵🛡️

Why AI stock agents need Liquidity Guardrails:
${cbrsc ? `CBRSc (Cerebras) is live on Base with only ${cbrsc.totalSupplyRaw.toFixed(2)} tokens and $0 active DEX depth.` : "Thin B20 pools can wreck naive market orders."}

If an agent blindly buys every ticker, users get wrecked on slippage. DarkNAV Agent automatically scores pool depth, caps safe order size at 1.5% of liquidity, and returns ILLIQUID_ABSTAIN when a pool isn't safe.

Safety first. #StocksMaxxing #Base`,

    4: `Day 4 on @buildonbase Stocks Maxxing 🔵🔗

Every autonomous trade & research commit in DarkNAV Agent now carries verifiable ERC-8021 Base Builder Code attribution:
• Register any agent wallet via api.base.dev
• Appends ERC-8021 dataSuffix onto KyberSwap B20 swaps & onchain attestations
• Live onchain tx-hash & calldata verifier built right into the terminal

Tracking ${stats.totalTokens} Base B20 stocks today (${antcLine}). #BuildInPublic #StocksMaxxing`,

    5: `Day 5 on @buildonbase Stocks Maxxing 🔵📊

How do you value ${stats.darkNavCount} "Dark-NAV" & Pre-IPO stocks that have no Chainlink feed?
Built Liquidity-Weighted Sector Comp Anchors into DarkNAV Agent:
• Weights deep Base DEX leaders (NVDAc, MSFTc, ASTSc) by pool liquidity
• Computes implied fair-value bands & peer divergence (LAGGING / OUTPERFORMING)
• New /api/sectors index tracking all ${stats.totalTokens} Base B20 stocks live

Snapshot: ${antcLine} | ${spcxLine}
#BuildInPublic #StocksMaxxing`,

    6: `Day 6 on @buildonbase Stocks Maxxing 🔵🤖

DarkNAV Agent can now charge other agents via x402 Machine-to-Machine USDC micropayments on Base:
• GET /api/x402/catalog (service discovery manifest)
• GET /api/x402/research/{symbol} ($0.01 USDC)
• GET /api/x402/spreads ($0.02 USDC)
• Standard x402 exact scheme: signed USDC authorization, settled onchain on Base

Live right now: ${antcLine} | ${spcxLine}
#BuildInPublic #StocksMaxxing`,

    7: `Day 7 on @buildonbase Stocks Maxxing 🔵📄

Upgraded DarkNAV Agent's regulatory & corporate-action catalyst pipeline:
• Direct SEC EDGAR filing links (Form D / S-1 / 8-K) with entity disambiguation
• ADGM Prospectus approval dates & SPV certificate tracking
• Live Base B20 Announcement & ERC-8056 Multiplier logs (${stats.nonOneMultiplierCount} adjusted tickers)
• New /api/catalysts feed tracking ${stats.totalTokens} Base stocks

Live: ${antcLine} | ${spcxLine}
#BuildInPublic #StocksMaxxing`,

    8: `Day 8 on @buildonbase Stocks Maxxing 🔵⛓️

Built onchain attestations on Base via DarkNavOracleLog.sol:
• Agent logs keccak256 thesisHash + DEX-vs-NAV spread + liquidity verdict before execution
• New GET /api/attestations?address=0x... reads committed signals straight from Base RPC
• Agent commits attach our ERC-8021 Builder Code

Live: ${antcLine} | ${spcxLine}
#BuildInPublic #StocksMaxxing`,

    9: `Day 9 on @buildonbase Stocks Maxxing 🔵⚡

Shipped multi-leg guarded basket execution in DarkNAV Agent:
• Type a natural-language goal (e.g. "$150 Pre-IPO AI basket")
• Liquidity Guard auto-blocks thin pools like CBRSc & caps safe legs at 1.5% depth
• Batch-quotes all safe legs via KyberSwap on Base with ERC-8021 attribution

Live: ${antcLine} | ${spcxLine}
#BuildInPublic #StocksMaxxing`,

    10: `Day 10 on @buildonbase Stocks Maxxing 🔵🤖

DarkNAV Agent is now natively discoverable for Bankr, MCP & A2A agents:
• skills/darknav-b20/SKILL.md for Bankr agent workflows
• GET /.well-known/x402.json & GET /api/agent-manifest for machine discovery
• Paid x402 research & spread feeds settled in Base USDC

Live: ${antcLine} | ${spcxLine}
#BuildInPublic #StocksMaxxing`,

    11: `Day 11 on @buildonbase Stocks Maxxing 🔵📈

Full universe stress test complete across all ${stats.totalTokens} Coinbase B20 tokenized stocks on Base:
• ${stats.darkNavCount} Dark-NAV equities & 3 Pre-IPO flagships (ANTc, SPCXc, CBRSc)
• 100% of positive-supply pools DEX-enriched
• ${stats.nonOneMultiplierCount} corporate-action multipliers tracked via ERC-8056 (balanceOfUI)

#BuildInPublic #StocksMaxxing`,

    12: `Day 12 on @buildonbase Stocks Maxxing 🔵💸

How DarkNAV Agent runs end-to-end at $0 infra cost:
• Coinbase Tokenized Stocks API + Base Mainnet RPC (free, no keys)
• KyberSwap Base DEX routing + DexScreener liquidity telemetry (free)
• Vercel daily cron + 6h GitHub Actions dry-run check (free; only gas costs)
• Non-custodial browser execution with ERC-8021 Builder Codes

#BuildInPublic #StocksMaxxing`,

    13: `Day 13 on @buildonbase Stocks Maxxing 🔵🎥

Polished the full DarkNAV Agent terminal & recorded our 2-minute walkthrough:
1. 478+ B20 Pre-IPO & Dark-NAV Radar + Sector Benchmarks
2. SEC EDGAR + ADGM Prospectus + Slippage Simulator Dossier
3. Multi-leg Guarded Basket + x402 M2M API + ERC-8021 Verifier

Final submission coming tomorrow! #BuildInPublic #StocksMaxxing`,

    14: `Final Submission for @buildonbase Stocks Maxxing Season (Agentic Stock Finance) 🔵🚀

Introducing DarkNAV Agent — the autonomous Pre-IPO & Dark-NAV research, liquidity-guardrail, and x402 pricing layer for Coinbase's ${stats.totalTokens} B20 stocks on Base:
• Covers ANTc (Anthropic), SPCXc (SpaceX), CBRSc & ${stats.darkNavCount} Dark-NAV tickers
• ERC-8021 Builder Codes + x402 USDC API + Bankr SKILL.md

#StocksMaxxing #Base`,
  };

  const fallback = `Day ${clampedDay}/14 building DarkNAV Agent for @buildonbase Stocks Maxxing 🔵

Progress update on the Pre-IPO & Dark-NAV research agent (${stats.totalTokens} Base B20 stocks indexed, ${stats.darkNavCount} Dark-NAV):
• ${antcLine}
• ${spcxLine}
• Non-1x corporate-action multipliers tracked: ${stats.nonOneMultiplierCount}
• Built with ERC-8021 Builder Codes + x402 agent API + non-custodial basket guardrails

Shipping daily until Dec 12! #BuildInPublic #StocksMaxxing`;

  const postText = templates[clampedDay] ?? fallback;

  return {
    dayNumber: clampedDay,
    dateIso: new Date().toISOString().slice(0, 10),
    theme: DAILY_THEMES[clampedDay - 1] ?? `Day ${clampedDay} Update`,
    postText,
    characterCount: postText.length,
  };
}
