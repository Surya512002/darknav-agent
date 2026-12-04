# DarkNAV Agent — Base Stocks Maxxing Submission Pack

**Program:** Base Builder Quest — Stocks Maxxing Season  
**Primary Track:** Agentic Stock Finance (`$20,000` Base pool)  
**Partner Track:** Bankr (`$1,000` + inference grants via `skills/darknav-b20/SKILL.md`)  
**Award Eligibility:** Build-in-Public (`$6,000` community vote — tag `@buildonbase`)  
**Deadline:** December 12, 2026 at 11:59 PM UTC

---

## 1. 2-Minute Loom Video Demo Script

1. **0:00–0:20 — The Problem & Live Gap (`Tab 1: Radar`):**
   - Show the live KPI strip (`478+` Coinbase B20 tokens, `3` Pre-IPO flagships, `464+` Dark-NAV equities with no Chainlink feed, `13` non-1x ERC-8056 multipliers).
   - Highlight the **Top DEX Discounts / Dark-NAV Movers** and **Onchain Sector Comp Benchmarks** strip.
2. **0:20–0:55 — Autonomous Pre-IPO & Dark-NAV Dossier (`Tab 2: Dossier`):**
   - Open `ANTc` (Anthropic) and `SPCXc` (SpaceX): show DEX-vs-ADGM-NAV spread, `Peer-Implied Band`, SEC EDGAR entity disambiguation (third-party SPV filings excluded), ADGM Prospectus approval dates, and `thesisHash`.
   - Switch to `CBRSc` (Cerebras) and drag the **Order-Size Guardrail Simulator**: show how DarkNAV Agent returns `ILLIQUID_ABSTAIN` or caps order size at `1.5%` of pool depth to prevent slippage.
3. **0:55–1:25 — x402 Machine-to-Machine API + Onchain Attestation (`Tab 2`):**
   - Click **1. Trigger 402** to show the `HTTP 402 Payment Required` Base USDC challenge (`maxAmountRequired: "10000"`), then **2. Preview Payload** and `/api/x402/catalog`.
   - Show `DarkNavOracleLog.sol` commit + live signal readback via `/api/attestations`.
4. **1:25–1:55 — Multi-Leg Guarded Basket + ERC-8021 Builder Code (`Tab 3`):**
   - Run `"Build a $150 Pre-IPO AI basket with safety guardrails"` -> show `CBRSc` auto-blocked while `ANTc` & `SPCXc` are safely sized.
   - Click **Quote All Safe Legs** to pull live KyberSwap Base routes with the ERC-8021 `dataSuffix` attached, and verify an `8021` calldata/tx hash in the verifier panel.
5. **1:55–2:00 — Compliance & Zero-Cost Summary:**
   - Point to the Non-US eligibility gate and economic-exposure-only disclosure.

---

## 2. Official Submission Checklist

- [ ] **Register Project ID** via Base Stocks Maxxing `Apply Now` form (if not already registered).
- [ ] **Register Builder Code** via Tab 3 (`POST /api/builder-code`) or `POST https://api.base.dev/v1/agents/builder-codes`, and set `NEXT_PUBLIC_BUILDER_CODE` in `.env.local` / Vercel.
- [ ] **Deploy Web App + Autonomous Vercel Cron (\$0):** Push repo to GitHub and import into **Vercel Free Tier**. [vercel.json](vercel.json) automatically schedules `GET /api/cron/agent` daily (`0 12 * * *`) with zero user interaction (set `CRON_SECRET`, `AGENT_PRIVATE_KEY`, `DARKNAV_ORACLE_LOG_ADDRESS`, `NEXT_PUBLIC_BUILDER_CODE`, and `BASE_NETWORK=base` in Vercel Environment Variables).
- [ ] **Deploy `DarkNavOracleLog.sol` on Base Mainnet (or Base Sepolia):** Open [DarkNavOracleLog.sol](contracts/DarkNavOracleLog.sol) in Remix, deploy to **Base Mainnet (`8453`)** (or Base Sepolia `84532`), set `BASE_NETWORK=base` and `DARKNAV_ORACLE_LOG_ADDRESS` in `.env.local` and GitHub Secrets (for `.github/workflows/darknav-agent.yml`).
- [ ] **Record & Post Loom Demo on X:** Publish public X post with Loom video demo tagging `@buildonbase` before **Dec 12, 11:59 PM UTC**.
- [ ] **Submit Official Form:** Submit Project ID, Builder Code, live URL, GitHub repo, and X post link on the Base submission form.
