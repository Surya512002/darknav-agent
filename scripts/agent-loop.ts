import { executeAutonomousCycle } from "../src/lib/autonomous-runner";

async function runAgentCycle() {
  console.log("[DarkNAV Agent] Running autonomous cycle...");
  const summary = await executeAutonomousCycle();

  console.log(
    `[DarkNAV Agent] Indexed ${summary.indexedTokens} tokens | Pre-IPO: ${summary.preIpoCount} | Dark-NAV: ${summary.darkNavCount} | Network: ${summary.network}`
  );
  for (const item of summary.evaluated) {
    console.log(
      `  -> ${item.symbol}: verdict=${item.verdict} | dex=${item.dexPriceUsd ?? "N/A"} | nav=${item.navPrice ?? "N/A"} | spread=${item.spreadVsNavPct ?? "N/A"}% | maxSafe=$${item.maxSafeOrderUsd} | thesisHash=${item.thesisHash}`
    );
  }
  for (const tx of summary.committedTxs) {
    console.log(`[DarkNAV Agent] Committed ${tx.symbol}: ${tx.explorerUrl}`);
  }
  console.log(`[DarkNAV Agent] ${summary.mode.toUpperCase()}: ${summary.note}`);
}

runAgentCycle().catch((err) => {
  console.error("[DarkNAV Agent] Error:", err);
  process.exit(1);
});
