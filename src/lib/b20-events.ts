import { createPublicClient, http, parseAbiItem } from "viem";
import { base } from "viem/chains";
import type { CatalystItem } from "./types";

const ANNOUNCEMENT_EVENT = parseAbiItem(
  "event Announcement(bytes32 indexed id, string description, string uri)"
);
const MULTIPLIER_EVENT = parseAbiItem(
  "event UIMultiplierUpdated(uint256 newMultiplier, uint256 effectiveAtTimestamp)"
);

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
          events: [ANNOUNCEMENT_EVENT, MULTIPLIER_EVENT],
          fromBlock: latest - span * BigInt(i + 1) + BigInt(1),
          toBlock: latest - span * BigInt(i),
        })
      )
    );
    const logs = chunks.reverse().flatMap((c) => (c.status === "fulfilled" ? c.value : []));
    const announcements = logs.flatMap((l) => (l.eventName === "Announcement" ? [l] : []));
    const multUpdates = logs.flatMap((l) => (l.eventName === "UIMultiplierUpdated" ? [l] : []));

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
      const mult = log.args.newMultiplier
        ? (Number(log.args.newMultiplier) / 1e18).toFixed(6)
        : "updated";
      const eff = log.args.effectiveAtTimestamp
        ? new Date(Number(log.args.effectiveAtTimestamp) * 1000).toISOString()
        : null;
      out.push({
        source: "B20_ANNOUNCEMENT",
        title: `Scheduled ERC-8056 Multiplier Update (${mult}x)`,
        summary: `Onchain UIMultiplierUpdated emitted for ${symbol}. Effective ${eff || "on schedule"}.`,
        timestamp: eff,
        url: `https://basescan.org/tx/${log.transactionHash}`,
      });
    }
  } catch {
    // Non-fatal if public RPC rate-limits log ranges
  }
  return out;
}
