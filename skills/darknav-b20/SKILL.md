---
name: darknav-b20
description: Pre-IPO and Dark-NAV research, liquidity guardrail verification, and ERC-8021 basket planning for Coinbase B20 tokenized stocks on Base.
---

# DarkNAV B20 Skill (Base Stocks Maxxing / Bankr Compatible)

Use this skill when an agent needs to inspect, value, or safely size trades across **all 478+ Coinbase B20 tokenized stocks on Base**, especially **Pre-IPO equities (`ANTc`, `SPCXc`, `CBRSc`)** and **Dark-NAV equities** that lack Chainlink price feeds.

## Capabilities

1. **Discovery & Universe Scan (`GET /api/agent-manifest`, `GET /.well-known/x402.json`, `GET /api/universe`)**
   - Returns all live B20 tokens (`478+`) from `https://api.coinbase.com/v1/tokenized-stocks`, classified into `PRE_IPO`, `NAV_ANCHORED`, and `DARK_NAV`.
   - Enriches positive-supply tokens with live Base DEX liquidity, 24h volume, multiplier (`balanceOfUI`), and Chainlink `latestRoundData()` reads.

2. **Deep Research Dossier, Catalysts & x402 Catalog (`GET /api/x402/catalog`, `GET /api/x402/research/{symbol}`, `GET /api/x402/spreads`, `GET /api/sectors`, `GET /api/catalysts`)**
   - Computes DEX-vs-NAV spread, `maxSafeOrderUsd` (capped at 1.5% of pool liquidity), `navStaleHours`, liquidity-weighted sector comp-basket valuation, ADGM Prospectus URL, SEC EDGAR filings, and onchain attestations (`GET /api/attestations`).
   - Refuses execution (`ILLIQUID_ABSTAIN`) if active DEX liquidity is under `$5,000` (e.g., `CBRSc`).
   - Supports **x402 (`$0.01–$0.02 USDC` on Base)** using the standard `exact` scheme, settled onchain.

3. **Guarded Non-Custodial Basket & KyberSwap Router (`POST /api/guardrail-check`, `POST /api/quote`, `POST /api/swap-tx`)**
   - Accepts natural language (e.g., `"Build a $100 Pre-IPO AI basket"`) and returns sized legs + blocked illiquid legs + live KyberSwap Base calldata with **ERC-8021 Builder Code `dataSuffix`**.

## How to call

Set `DARKNAV_URL` to the deployed app (local default: `http://localhost:3000`). All responses are JSON; errors are `{ "error": string }`.

```bash
# 1. Research one ticker (free judge preview; add ?strict=1 to get the 402 challenge)
curl "$DARKNAV_URL/api/x402/research/ANTc"

# 2. Check an order size before acting
curl -X POST "$DARKNAV_URL/api/guardrail-check" -H "content-type: application/json" \
  -d '{"symbol":"ANTc","desiredUsd":5000}'

# 3. Plan a guarded basket
curl -X POST "$DARKNAV_URL/api/quote" -H "content-type: application/json" \
  -d '{"prompt":"Build a $100 Pre-IPO basket","budgetUsd":100}'

# 4. Read-only swap quote (no calldata that can be signed)
curl -X POST "$DARKNAV_URL/api/swap-tx" -H "content-type: application/json" \
  -d '{"symbol":"ANTc","amountUsdc":25}'
```

Executable calldata: add `senderAddress` **and** `"nonUsAttested": true`, only after the user has explicitly confirmed they are an eligible non-US person. Never set it on their behalf. Only send a transaction when the response has `"executable": true`; the sender must first approve `amountInUsdc` USDC to `routerAddress`.

Paid x402: use any x402 v1 client (for example `x402-fetch`) with `?strict=1`. It signs an EIP-3009 USDC authorization to `payTo` and sends it as the base64 `X-PAYMENT` header; the server settles it on Base. Do not send USDC manually.

## Agent decision rules

- `decision: "ABSTAIN"` or verdict `ILLIQUID_ABSTAIN`: do not trade; report the reason.
- `decision: "CAPPED"`: use `approvedUsd`, not the requested size.
- Present results as research, not financial advice.

## Compliance Rules

- **Non-US only:** Do not execute or enable tokenized stock trading for U.S. persons.
- **Certificate disclosure:** B20 tokens confer economic exposure only—no shareholder or voting rights in underlying companies.
