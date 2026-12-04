import { errorMessage } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, http, isAddress } from "viem";
import { base, baseSepolia } from "viem/chains";
import { DARKNAV_ORACLE_LOG_ABI, INDEX_TO_VERDICT } from "@/lib/oracle-abi";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const addr =
      req.nextUrl.searchParams.get("address")?.trim() ||
      process.env.DARKNAV_ORACLE_LOG_ADDRESS?.trim() ||
      "";
    const networkParam =
      req.nextUrl.searchParams.get("network") ||
      process.env.NEXT_PUBLIC_ORACLE_NETWORK ||
      "base";
    const useSepolia = networkParam === "base-sepolia";
    const chain = useSepolia ? baseSepolia : base;

    if (!addr || !isAddress(addr)) {
      return NextResponse.json(
        { error: `Provide a valid ${chain.name} DarkNavOracleLog contract ?address=0x...` },
        { status: 400 }
      );
    }

    const rpc = useSepolia
      ? process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org"
      : process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org";
    const client = createPublicClient({
      chain,
      transport: http(rpc, { timeout: 8_000 }),
      batch: { multicall: true },
    });

    const total = await client.readContract({
      address: addr as `0x${string}`,
      abi: DARKNAV_ORACLE_LOG_ABI,
      functionName: "signalCount",
    });

    const countNum = Number(total);
    const start = Math.max(0, countNum - 10);
    const indices = Array.from({ length: countNum - start }, (_, i) => countNum - 1 - i);

    const rows = await Promise.all(
      indices.map(async (idx) => {
        const s = await client.readContract({
          address: addr as `0x${string}`,
          abi: DARKNAV_ORACLE_LOG_ABI,
          functionName: "signals",
          args: [BigInt(idx)],
        });
        return {
          signalId: idx,
          agent: s[0],
          b20Token: s[1],
          symbol: s[2],
          spreadVsNavBps: Number(s[3]),
          dexPriceUsd: Number(s[4]) / 1e6,
          liquidityUsd: Number(s[5]),
          verdict: INDEX_TO_VERDICT[Number(s[6])] ?? "UNKNOWN",
          thesisHash: s[7],
          timestamp: new Date(Number(s[8]) * 1000).toISOString(),
        };
      })
    );

    return NextResponse.json({
      network: useSepolia ? "base-sepolia" : "base",
      contractAddress: addr,
      totalSignals: countNum,
      latest: rows,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('returned no data')) {
      return NextResponse.json(
        { error: "No DarkNavOracleLog contract found at that address on the selected network." },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { error: errorMessage(err, "Failed to read onchain attestations") },
      { status: 500 }
    );
  }
}
