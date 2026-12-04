import { encodeBuilderCodeSuffix, getConfiguredBuilderCode } from "./builder-code";
import type { EnrichedB20Stock, SwapCalldataResult } from "./types";

const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const KYBER_BASE_API = "https://aggregator-api.kyberswap.com/base/api/v1";

interface KyberRouteSummary {
  amountOut?: string;
  amountOutUsd?: string;
  gasUsd?: string;
}

export async function buildGuardedKyberSwap(params: {
  stock: EnrichedB20Stock;
  amountUsdc: number;
  senderAddress?: string;
  customBuilderCode?: string;
}): Promise<SwapCalldataResult> {
  const { stock, amountUsdc, senderAddress, customBuilderCode } = params;
  if (stock.pausedFeatures.length > 0) {
    throw new Error(`Blocked by Guardrail: ${stock.symbol} has paused B20 features.`);
  }
  if (stock.liquidityTier === "ILLIQUID" || stock.dexPriceUsd === null) {
    throw new Error(
      `Blocked by Liquidity Guard: ${stock.symbol} pool depth ($${Math.round(stock.dexLiquidityUsd)}) is below $5,000 minimum.`
    );
  }
  const cappedUsdc =
    stock.maxSafeTradeUsd > 0 ? Math.min(amountUsdc, stock.maxSafeTradeUsd) : amountUsdc;
  const amountInRaw = String(Math.max(1_000_000, Math.round(cappedUsdc * 1e6)));

  const routeUrl = `${KYBER_BASE_API}/routes?tokenIn=${BASE_USDC}&tokenOut=${stock.contractAddress}&amountIn=${amountInRaw}`;
  const routeRes = await fetch(routeUrl, {
    headers: { "User-Agent": "DarkNAV-Agent/0.1" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!routeRes.ok) {
    throw new Error(`KyberSwap route lookup failed (${routeRes.status})`);
  }

  const routeJson = (await routeRes.json()) as {
    data?: { routeSummary?: KyberRouteSummary; routerAddress?: string };
  };
  const routeSummary = routeJson.data?.routeSummary;
  let routerAddress = routeJson.data?.routerAddress || "";
  if (!routeSummary?.amountOut || !routerAddress) {
    throw new Error(`No executable Base DEX route found for USDC -> ${stock.symbol}`);
  }

  const outTokens = Number(routeSummary.amountOut) / 10 ** stock.decimals;
  const outUsdNum = Number(routeSummary.amountOutUsd || 0) || outTokens * stock.dexPriceUsd;
  if (outUsdNum < cappedUsdc * 0.94) {
    throw new Error(
      `Blocked by Route Guard: KyberSwap output ($${outUsdNum.toFixed(2)}) is >6% below input ($${cappedUsdc}).`
    );
  }

  const builderCode = getConfiguredBuilderCode(customBuilderCode);
  const erc8021Suffix = encodeBuilderCodeSuffix(builderCode);
  let calldataWithBuilderCode: `0x${string}` = erc8021Suffix;
  let executable = false;

  if (senderAddress) {
    const buildRes = await fetch(`${KYBER_BASE_API}/route/build`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "DarkNAV-Agent/0.1",
      },
      body: JSON.stringify({
        routeSummary,
        sender: senderAddress,
        recipient: senderAddress,
        slippageTolerance: 100, // 1.00% max slippage guardrail
      }),
      signal: AbortSignal.timeout(8_000),
    });

    const built = buildRes.ok
      ? ((await buildRes.json()) as { data?: { data?: string; routerAddress?: string } })
      : null;
    const rawData = built?.data?.data;
    if (!rawData?.startsWith("0x")) {
      throw new Error(`KyberSwap could not build calldata for ${stock.symbol}; re-quote and retry.`);
    }
    calldataWithBuilderCode = `${rawData}${erc8021Suffix.slice(2)}` as `0x${string}`;
    routerAddress = built?.data?.routerAddress || routerAddress;
    executable = true;
  }

  return {
    symbol: stock.symbol,
    tokenOut: stock.contractAddress,
    amountInUsdc: cappedUsdc,
    expectedOutFormatted: outTokens.toFixed(4),
    expectedOutUsd: Number(outUsdNum.toFixed(2)),
    executable,
    estimatedGasUsd: Number(Number(routeSummary.gasUsd || 0).toFixed(4)),
    routerAddress,
    calldataWithBuilderCode,
    builderCode,
    erc8021Suffix,
  };
}
