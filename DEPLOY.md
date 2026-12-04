# Deploy Runbook (Base Mainnet + Vercel)

Run from `D:\Agent` in PowerShell. Use a **new burner wallet** only. Never paste a seed phrase or your main wallet key anywhere.

## 1. Burner wallet (key goes straight into `.env.local`, only the address is printed)

```powershell
node -e "const {generatePrivateKey,privateKeyToAccount}=require('viem/accounts');const k=generatePrivateKey(),a=privateKeyToAccount(k).address;require('fs').appendFileSync('.env.local','\nAGENT_PRIVATE_KEY='+k+'\nAGENT_WALLET_ADDRESS='+a+'\nBASE_NETWORK=base\nNEXT_PUBLIC_ORACLE_NETWORK=base\n');console.log(a)"
```

Run once. Send about $1 of ETH **on Base** to the printed address.

## 2. Builder Code (ERC-8021)

```powershell
Invoke-RestMethod -Method Post -Uri https://api.base.dev/v1/agents/builder-codes -ContentType application/json -Body (@{walletAddress="0xYOUR_BURNER_ADDRESS"} | ConvertTo-Json)
```

Add `NEXT_PUBLIC_BUILDER_CODE=bc_...` to `.env.local`. Do this before step 3: `bc_darknav` is only a placeholder, not a registered code.

## 3. Deploy `DarkNavOracleLog.sol`

Dry run (compiles, estimates cost, sends nothing):

```powershell
npm run deploy:oracle
```

Deploy:

```powershell
npm run deploy:oracle -- --broadcast
```

Add the printed `DARKNAV_ORACLE_LOG_ADDRESS=0x...` to `.env.local`.

Verify on Basescan: contract page → *Verify and Publish* → *Solidity (Standard-Json-Input)* → compiler `v0.8.28+commit.7893614a`, MIT → upload `artifacts/DarkNavOracleLog.standard-input.json` → constructor argument is your burner address, ABI-encoded (Basescan usually fills it in).

## 4. First attributed commit (onchain proof)

This sends real transactions (ANTc and SPCXc):

```powershell
npm run agent
```

Paste a printed tx hash into Tab 3 → *Verify*. Expect `valid: true` and your `bc_...` code.

## 5. GitHub

```powershell
gh repo create darknav-agent --public --source . --push
```

The 6-hour schedule is a dry run; only a manual *Run workflow* commits onchain. Secrets for it (each prompts for the value, so nothing lands in shell history):

```powershell
gh secret set AGENT_PRIVATE_KEY
```

```powershell
gh secret set DARKNAV_ORACLE_LOG_ADDRESS
```

```powershell
gh secret set NEXT_PUBLIC_BUILDER_CODE
```

## 6. Vercel (free tier)

Import the GitHub repo at vercel.com/new, then add these Environment Variables (Production) and redeploy:

| Variable | Value |
| --- | --- |
| `BASE_NETWORK` | `base` |
| `NEXT_PUBLIC_ORACLE_NETWORK` | `base` |
| `NEXT_PUBLIC_BUILDER_CODE` | your `bc_...` |
| `AGENT_WALLET_ADDRESS` | burner address (also the x402 `payTo`) |
| `DARKNAV_ORACLE_LOG_ADDRESS` | from step 3 |
| `GEMINI_API_KEY` | optional, AI-written dossier summaries (mark Sensitive) |
| `GEMINI_BACKUP_KEYS` | optional, comma-separated spare keys (mark Sensitive) |
| `AGENT_PRIVATE_KEY` | burner key (mark Sensitive) |
| `CRON_SECRET` | random string, command below (mark Sensitive) |

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Paid x402 calls are settled by this wallet, so it needs `AGENT_PRIVATE_KEY` and a little Base ETH.

Without `CRON_SECRET` the cron endpoint returns 401 whenever a private key is set.

## 7. Verify the live site

```powershell
$u="https://YOUR-APP.vercel.app"; "/api/health","/.well-known/x402.json","/api/attestations" | % { $_; Invoke-RestMethod "$u$_" | ConvertTo-Json -Depth 4 }
```

Cron (sends real transactions):

```powershell
Invoke-RestMethod "https://YOUR-APP.vercel.app/api/cron/agent" -Headers @{Authorization="Bearer YOUR_CRON_SECRET"}
```

## 8. Pre-Loom checklist

- [ ] `/api/health` shows `ok: true`, your `bc_...` code, `oracleConfigured: true`.
- [ ] Tab 2 → *Load Signals* lists your commits; Basescan links open.
- [ ] A real tx hash verifies as ERC-8021 in Tab 3.
- [ ] Contract verified on Basescan.
- [ ] `/.well-known/x402.json` shows your burner as `payTo` (not `...dEaD`).
- [ ] Tab 2: ANTc and SPCXc dossiers; CBRSc slider shows `ABSTAIN`.
- [ ] Tab 3: $150 Pre-IPO basket blocks CBRSc; *Quote All Safe Legs* succeeds.
- [ ] Rehearse once right before recording: prices, verdicts and counts are live and change.
- [ ] Recording on a US IP: executable swap calldata is refused by design; show the read-only quote.
- [ ] Say "economic exposure only, no shareholder rights, non-US, not financial advice".
- [ ] Post on X tagging `@buildonbase`, then submit the form before **Dec 12, 11:59 PM UTC** with Project ID, Builder Code, live URL, repo and post link.
