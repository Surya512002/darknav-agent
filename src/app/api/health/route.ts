import { NextResponse } from "next/server";
import { createPublicClient, http } from "viem";
import { base } from "viem/chains";
import { getConfiguredBuilderCode } from "@/lib/builder-code";

export const dynamic = "force-dynamic";

export async function GET() {
  const rpc = process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org";
  const client = createPublicClient({
    chain: base,
    transport: http(rpc, { timeout: 5_000 }),
  });

  const [blockRes, apiRes] = await Promise.allSettled([
    client.getBlockNumber(),
    fetch("https://api.coinbase.com/v1/tokenized-stocks?page_size=1", {
      signal: AbortSignal.timeout(5_000),
    }),
  ]);

  const baseBlock =
    blockRes.status === "fulfilled" ? blockRes.value.toString() : null;
  const coinbaseApiOk = apiRes.status === "fulfilled" && apiRes.value.ok;

  return NextResponse.json({
    ok: Boolean(baseBlock && coinbaseApiOk),
    timestamp: new Date().toISOString(),
    network: process.env.NEXT_PUBLIC_ORACLE_NETWORK || "base",
    baseMainnetBlock: baseBlock,
    coinbaseB20ApiOk: coinbaseApiOk,
    builderCode: getConfiguredBuilderCode(),
    oracleConfigured: Boolean(process.env.DARKNAV_ORACLE_LOG_ADDRESS?.trim()),
    x402Strict: process.env.X402_STRICT === "true",
  });
}
