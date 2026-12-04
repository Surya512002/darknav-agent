import { createPublicClient, http, parseAbi } from "viem";
import { base } from "viem/chains";
import type { CatalystItem } from "./types";

// Signatures from base/base-std (IB20Asset, IERC8056).
const B20_EVENTS = parseAbi([
  "event Announcement(address indexed caller, string id, string description, string uri)",
  "event MultiplierUpdated(uint256 multiplier)",
  "event UIMultiplierUpdated(uint256 oldMultiplier, uint256 newMultiplier, uint256 effectiveAtTimestamp)",
]);

export async function fetchRecentB20Events(
  contractAddress: string,
  symbol: string
): Promise<CatalystItem[]> {
  const out: CatalystItem[] = [];
  try {
    // mainnet.base.org rejects eth_getLogs, so logs use their own RPC (50k-block range cap).
    const rpc = process.env.BASE_LOGS_RPC_URL || "https://base-rpc.publicnode.com";
    const client = createPublicClient({
      chain: base,
      transport: http(rpc, { timeout: 3_500 }),
    });
    const latest = await client.getBlockNumber();
    const span = BigInt(49_000);
    // Six chunks of ~27h each: about the last week of Base blocks.
    const chunks = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        client.getLogs({
          address: contractAddress as `0x${string}`,
          events: B20_EVENTS,
          fromBlock: latest - span * BigInt(i + 1) + BigInt(1),
          toBlock: latest - span * BigInt(i),
        })
      )
    );
    const logs = chunks.reverse().flatMap((c) => (c.status === "fulfilled" ? c.value : []));
    const announcements = logs.flatMap((l) => (l.eventName === "Announcement" ? [l] : []));
    const multUpdates = logs.flatMap((l) =>
      l.eventName === "MultiplierUpdated" || l.eventName === "UIMultiplierUpdated" ? [l] : []
    );

    for (const log of announcements.slice(-2)) {
      const desc = log.args.description || "Issuer corporate action announcement";
      out.push({
        source: "B20_ANNOUNCEMENT",
        title: `Onchain B20 Announcement (${symbol})`,
        summary: desc,
        timestamp: null,
        url: /^https?:\/\//i.test(log.args.uri || "")
          ? log.args.uri!
          : `https://basescan.org/tx/${log.transactionHash}`,
      });
    }

    for (const log of multUpdates.slice(-2)) {
      const scheduled = log.eventName === "UIMultiplierUpdated";
      const raw = scheduled ? log.args.newMultiplier : log.args.multiplier;
      const mult = raw ? (Number(raw) / 1e18).toFixed(6) : "updated";
      const eff =
        scheduled && log.args.effectiveAtTimestamp
          ? new Date(Number(log.args.effectiveAtTimestamp) * 1000).toISOString()
          : null;
      out.push({
        source: "B20_ANNOUNCEMENT",
        title: `${scheduled ? "Scheduled ERC-8056 " : ""}Multiplier Update (${mult}x)`,
        summary: `Onchain ${log.eventName} emitted for ${symbol}.${eff ? ` Effective ${eff}.` : ""}`,
        timestamp: eff,
        url: `https://basescan.org/tx/${log.transactionHash}`,
      });
    }
  } catch {
    // Non-fatal if public RPC rate-limits log ranges
  }
  return out;
}
