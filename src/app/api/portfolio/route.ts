import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, formatUnits, http, isAddress, parseAbi } from "viem";
import { base } from "viem/chains";
import { errorMessage } from "@/lib/api";
import { getEnrichedUniverse } from "@/lib/universe";
import { BASE_MAINNET_USDC } from "@/lib/x402";

export const dynamic = "force-dynamic";

const BALANCE_ABI = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function balanceOfUI(address owner) view returns (uint256)",
]);

export async function GET(req: NextRequest) {
  try {
    const address = req.nextUrl.searchParams.get("address")?.trim() || "";
    if (!address || !isAddress(address)) {
      return NextResponse.json({ error: "Provide valid ?address=0x..." }, { status: 400 });
    }

    const { items } = await getEnrichedUniverse();
    const tokens = items.filter((i) => i.totalSupplyRaw > 0);
    const client = createPublicClient({
      chain: base,
      transport: http(process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org", {
        timeout: 8_000,
      }),
    });
    const read = (token: string, functionName: "balanceOf" | "balanceOfUI") => ({
      address: token as `0x${string}`,
      abi: BALANCE_ABI,
      functionName,
      args: [address as `0x${string}`] as const,
    });
    const results = await client.multicall({
      contracts: [
        read(BASE_MAINNET_USDC, "balanceOf"),
        ...tokens.flatMap((t) => [
          read(t.contractAddress, "balanceOf"),
          read(t.contractAddress, "balanceOfUI"),
        ]),
      ],
      batchSize: 4_096,
    });

    const [usdc, ...rest] = results;
    if (usdc.status !== "success") throw new Error("Base RPC balance read failed; retry shortly.");

    let failedReads = 0;
    const holdings = tokens.flatMap((tok, idx) => {
      const raw = rest[idx * 2];
      const ui = rest[idx * 2 + 1];
      if (raw.status !== "success" || ui.status !== "success") {
        failedReads++;
        return [];
      }
      if (raw.result === BigInt(0)) return [];
      const rawTokens = Number(formatUnits(raw.result as bigint, tok.decimals));
      return [
        {
          symbol: tok.symbol,
          name: tok.name,
          contractAddress: tok.contractAddress,
          shareEquivalentBalance: Number(
            Number(formatUnits(ui.result as bigint, tok.decimals)).toFixed(6)
          ),
          multiplier: tok.multiplier,
          // Market prices are per raw token, so value the raw balance (not balanceOfUI).
          estimatedValueUsd: Number((rawTokens * (tok.dexPriceUsd ?? tok.navPrice ?? 0)).toFixed(2)),
        },
      ];
    });

    return NextResponse.json({
      network: "base",
      address,
      usdcBalance: Number(Number(formatUnits(usdc.result as bigint, 6)).toFixed(2)),
      scannedTokens: tokens.length,
      failedReads,
      holdings,
    });
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Failed to read Base portfolio") },
      { status: 502 }
    );
  }
}
