# DarkNAV Agent — Pre-IPO & Dark-NAV Intelligence on Base

Built for **Base Stocks Maxxing Season** (*Agentic Stock Finance* track + *Bankr* partner track).

> **Compliance & Demo Disclosure:** Coinbase B20 tokenized stocks are onchain certificates providing economic exposure only (no shareholder or voting rights) and are restricted to eligible jurisdictions outside the United States. This repository provides read-only research, liquidity guardrails, and non-custodial transaction previews—not financial or investment advice.

## Why DarkNAV Agent?

Auditing Coinbase's live [Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks) reveals a massive blind spot:
- **478+ Coinbase B20 tokenized stocks** are live on Base.
- Only **13–14** have active Chainlink NAV feeds (`/nav-feeds`).
- **464+ are "Dark-NAV"**—including Coinbase's flagship **Pre-IPO equities**: **Anthropic (`ANTc`)**, **SpaceX (`SPCXc`)**, and **Cerebras (`CBRSc`)**.

Existing stock agents focus on `AAPL`/`NVDA`/`TSLA` using TradFi feeds that return nothing for private companies. **DarkNAV Agent** is the autonomous research, liquidity-safety, x402 monetization, and ERC-8021 execution layer for Base's Pre-IPO and Dark-NAV universe—running at **\$0 infrastructure cost**.

## Architecture & Capabilities

1. **Full-Universe B20 + Chainlink + DEX Radar** ([universe.ts](src/lib/universe.ts)): Indexes all 478+ Coinbase B20 tokens, reads Base Mainnet Chainlink `latestRoundData()`, tracks active ERC-8056 `multiplier` values (`balanceOfUI`), and enriches 100% of positive-supply Base DEX pools via DexScreener.
2. **Pre-Trade Liquidity Guardrails & Slippage Simulator** ([dex-liquidity.ts](src/lib/dex-liquidity.ts), `/api/guardrail-check`): Caps single orders at `1.5%` of active pool depth, computes constant-product slippage impact, and blocks thin pools (`<$5,000` depth, e.g. `CBRSc`) with `ILLIQUID_ABSTAIN`.
3. **Liquidity-Weighted Sector Comp Benchmarks** ([comp-valuation.ts](src/lib/comp-valuation.ts), `/api/sectors`): Values unpriced Dark-NAV & Pre-IPO stocks against liquidity-weighted public Base DEX peers (`NVDAc`, `MSFTc`, `ASTSc`, etc.) with fair-value bands and divergence signals.
4. **SEC EDGAR + ADGM Prospectus + B20 Event Catalysts** ([catalysts.ts](src/lib/catalysts.ts), [b20-events.ts](src/lib/b20-events.ts), `/api/catalysts`): Matches issuer-filed SEC Form D / S-1 / 8-K filings only (third-party funds/SPVs that merely name the company are excluded), ADGM prospectus approval metadata, and Base Mainnet `Announcement` / `UIMultiplierUpdated` logs.
5. **x402 Machine-to-Machine USDC API** ([x402.ts](src/lib/x402.ts), `/.well-known/x402.json`, `/api/x402/*`): HTTP `402` challenge with Base Mainnet USDC `Transfer` receipt verification (tx-hash proof, 10-minute window, per-instance replay protection) (`$0.01–$0.02 USDC` per call) and interactive judge preview mode.
6. **Multi-Leg Guarded Basket + KyberSwap ERC-8021 Execution** ([basket-planner.ts](src/lib/basket-planner.ts), [kyberswap.ts](src/lib/kyberswap.ts), [builder-code.ts](src/lib/builder-code.ts)): Natural-language basket sizing, batch KyberSwap Base quotes, non-US browser wallet execution (`window.ethereum`), `api.base.dev` Builder Code registration, and live ERC-8021 tx/calldata verification.
7. **Base Onchain Attestations & Bankr Skill** ([DarkNavOracleLog.sol](contracts/DarkNavOracleLog.sol), `/api/attestations`, [SKILL.md](skills/darknav-b20/SKILL.md), [.github/workflows/darknav-agent.yml](.github/workflows/darknav-agent.yml)).

## API Endpoints

| Endpoint | Purpose |
| :--- | :--- |
| `GET /api/universe` | All 478+ Base B20 tokens enriched with Chainlink NAV & DEX liquidity |
| `GET /api/research/[symbol]` | Full research dossier, guardrails, sector comp band, catalysts, `thesisHash` |
| `GET /api/spreads` | Ranked DEX-vs-NAV discounts, premiums, and top Dark-NAV movers |
| `GET /api/sectors` | Liquidity-weighted onchain sector benchmarks |
| `GET /api/catalysts` | Newest B20 mints, multiplier-adjusted tickers, and per-ticker catalysts |
| `POST /api/guardrail-check` | Pre-trade order slippage & `PASS / CAPPED / ABSTAIN` audit |
| `POST /api/quote` | Natural-language guarded basket plan + ERC-8021 `dataSuffix` |
| `POST /api/swap-tx` | Keyless KyberSwap Base quote & swap calldata with ERC-8021 suffix |
| `POST /api/builder-code` | Free Base.dev agent Builder Code registration |
| `POST /api/builder-code/verify` | Verify ERC-8021 Builder Codes in any Base / Base Sepolia tx or calldata |
| `GET /api/attestations` | Read committed `DarkNavOracleLog` signals from Base Mainnet or Base Sepolia |
| `GET /api/portfolio` | Read connected wallet Base USDC + `balanceOfUI` B20 holdings |
| `GET /api/cron/agent` | Autonomous Vercel Cron endpoint (`0 12 * * *` via `vercel.json`) |
| `GET /api/health` | Live Base Mainnet RPC block height, Coinbase B20 API, and config health |
| `GET /.well-known/x402.json` | Machine-readable x402 service catalog (`/api/x402/catalog`) |
| `GET /api/x402/research/[symbol]` | Paid/preview x402 dossier endpoint (`$0.01 USDC`) |
| `GET /api/x402/spreads` | Paid/preview x402 spread scanner endpoint (`$0.02 USDC`) |
| `GET /api/agent-manifest` | Discovery manifest for Bankr / MCP / A2A agents |
| `GET /api/x-post?day=N` | Live-telemetry Build-in-Public X post generator (Days 1–14) |

## Quickstart

```bash
npm install
cp .env.example .env.local
npm run dev
```

Run tests, autonomous agent loop, x402 demo, X post generator, and production build:

```bash
npm test
npm run agent
npm run x402-demo
npm run xpost
npm run build
npm run deploy:oracle   # compile + cost estimate; add -- --broadcast to deploy
```

See [SUBMISSION.md](SUBMISSION.md) for the 2-minute Loom walkthrough script and Base Stocks Maxxing submission checklist.
