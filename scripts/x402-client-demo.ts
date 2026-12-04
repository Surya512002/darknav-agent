import { buildX402Challenge, getX402PayTo } from "../src/lib/x402";
import { generateResearchDossier } from "../src/lib/research-agent";
import { getEnrichedUniverse } from "../src/lib/universe";

async function main() {
  const symbol = (process.argv[2] || "ANTc").trim();
  const remoteBase = process.env.DARKNAV_URL?.trim();

  if (remoteBase) {
    console.log(`[Consumer Agent] Requesting ${remoteBase}/api/x402/research/${symbol}?strict=1 ...`);
    const challengeRes = await fetch(`${remoteBase}/api/x402/research/${symbol}?strict=1`);
    console.log(`[Consumer Agent] Received HTTP ${challengeRes.status}`);
    console.log(JSON.stringify(await challengeRes.json(), null, 2));
    return;
  }

  console.log(`[Consumer Agent] Step 1: Simulate HTTP 402 Challenge for /api/x402/research/${symbol}?strict=1`);
  const challenge = buildX402Challenge({
    resource: `/api/x402/research/${symbol}`,
    description: `DarkNAV Pre-IPO & B20 Research Dossier for ${symbol}`,
    priceUsdc: process.env.X402_PRICE_USDC || "0.01",
    payTo: getX402PayTo(),
  });
  console.log(JSON.stringify(challenge, null, 2));

  console.log(`\n[Consumer Agent] Step 2: Inspecting delivered ${symbol} Pre-IPO / Dark-NAV payload...`);
  const { items } = await getEnrichedUniverse();
  const target = items.find((i) => i.symbol.toLowerCase() === symbol.toLowerCase());
  if (!target) {
    throw new Error(`Symbol ${symbol} not found`);
  }
  const dossier = await generateResearchDossier(target, items);
  console.log(
    JSON.stringify(
      {
        symbol: dossier.symbol,
        verdict: dossier.verdict,
        dexPriceUsd: dossier.stock.dexPriceUsd,
        navPrice: dossier.stock.navPrice,
        spreadVsNavPct: dossier.stock.spreadVsNavPct,
        maxSafeOrderUsd: dossier.guardrails.maxSafeOrderUsd,
        relativeSignal: dossier.compAnchor.relativeSignal,
        thesisHash: dossier.thesisHash,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[x402-client-demo] Error:", err);
  process.exit(1);
});
