import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, decodeEventLog, http, parseAbi } from "viem";
import { base } from "viem/chains";
import { errorMessage } from "./api";
import { getConfiguredBuilderCode } from "./builder-code";

export const BASE_MAINNET_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const MAX_PAYMENT_AGE_SECONDS = 600;

const TRANSFER_ABI = parseAbi([
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

const redeemedTxHashes = new Set<string>();

export interface ParsedX402Header {
  txHash: `0x${string}`;
  network: "base" | "base-sepolia";
}

export function getX402PayTo(): string {
  return (
    process.env.AGENT_WALLET_ADDRESS?.trim() ||
    "0x000000000000000000000000000000000000dEaD"
  );
}

export function parseX402PaymentHeader(rawHeader: string): ParsedX402Header | null {
  const trimmed = rawHeader.trim();
  if (!trimmed) return null;

  if (/^0x[a-fA-F0-9]{64}$/.test(trimmed)) {
    return { txHash: trimmed as `0x${string}`, network: "base" };
  }

  let candidateJson = trimmed;
  if (!trimmed.startsWith("{")) {
    try {
      candidateJson = Buffer.from(trimmed, "base64").toString("utf8");
    } catch {
      return null;
    }
  }

  try {
    const parsed = JSON.parse(candidateJson) as {
      txHash?: string;
      network?: string;
      payload?: { txHash?: string };
    };
    const hash = (parsed.txHash || parsed.payload?.txHash || "").trim();
    if (!/^0x[a-fA-F0-9]{64}$/.test(hash)) return null;
    const net = parsed.network === "base-sepolia" ? "base-sepolia" : "base";
    return { txHash: hash as `0x${string}`, network: net };
  } catch {
    return null;
  }
}

export function buildX402Challenge(params: {
  resource: string;
  description: string;
  priceUsdc: string;
  payTo?: string;
}) {
  const payTo = params.payTo || getX402PayTo();
  const maxAmountRequired = String(Math.max(1, Math.round(Number(params.priceUsdc) * 1e6)));
  return {
    x402Version: 1,
    error: "X-PAYMENT header required",
    ...(/^0x0{36}dead$/i.test(payTo)
      ? { warning: "Demo challenge: AGENT_WALLET_ADDRESS is not configured. Do not send payment." }
      : {}),
    accepts: [
      {
        scheme: "exact",
        network: "base",
        maxAmountRequired,
        resource: params.resource,
        description: params.description,
        mimeType: "application/json",
        payTo,
        maxTimeoutSeconds: 120,
        asset: BASE_MAINNET_USDC,
        extra: { name: "USD Coin", version: "2" },
      },
    ],
  };
}

export async function verifyX402UsdcPayment(
  rawHeader: string,
  minUsdcUnits: bigint,
  expectedPayTo: string
): Promise<{ verified: boolean; txHash?: string; paidUnits?: string; reason?: string }> {
  const parsed = parseX402PaymentHeader(rawHeader);
  if (!parsed) {
    return { verified: false, reason: "Malformed X-PAYMENT header (expected txHash or x402 JSON)." };
  }

  if (parsed.network !== "base") {
    return { verified: false, reason: "Payments must settle in USDC on Base Mainnet." };
  }
  if (/^0x0{36}dead$/i.test(expectedPayTo)) {
    return { verified: false, reason: "Paid mode disabled: AGENT_WALLET_ADDRESS is not configured." };
  }

  // shortcut: replay set is per server instance, bounded by the payment age limit below;
  // move to a shared KV store or an EIP-3009 facilitator before charging real volume.
  const key = `${parsed.network}:${parsed.txHash.toLowerCase()}`;
  if (redeemedTxHashes.has(key)) {
    return { verified: false, reason: "Payment txHash already redeemed (replay blocked)." };
  }

  const rpc = process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org";
  // Reserve before awaiting so concurrent requests cannot redeem the same hash.
  redeemedTxHashes.add(key);
  let verified = false;
  try {
    const client = createPublicClient({ chain: base, transport: http(rpc, { timeout: 8_000 }) });
    const receipt = await client.getTransactionReceipt({ hash: parsed.txHash });
    if (receipt.status !== "success") {
      return { verified: false, reason: "Payment transaction reverted onchain." };
    }
    const block = await client.getBlock({ blockNumber: receipt.blockNumber });
    if (Date.now() / 1000 - Number(block.timestamp) > MAX_PAYMENT_AGE_SECONDS) {
      return { verified: false, reason: "Payment is older than 10 minutes; send a fresh transfer." };
    }

    const payToLower = expectedPayTo.toLowerCase();
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== BASE_MAINNET_USDC.toLowerCase()) continue;
      try {
        const decoded = decodeEventLog({ abi: TRANSFER_ABI, data: log.data, topics: log.topics });
        if (
          decoded.eventName === "Transfer" &&
          decoded.args.to.toLowerCase() === payToLower &&
          decoded.args.value >= minUsdcUnits
        ) {
          verified = true;
          return { verified: true, txHash: parsed.txHash, paidUnits: decoded.args.value.toString() };
        }
      } catch {
        // Ignore non-Transfer logs
      }
    }
    return {
      verified: false,
      reason: `No Base USDC Transfer >= ${minUsdcUnits.toString()} units to ${expectedPayTo} found in tx.`,
    };
  } catch (err) {
    return { verified: false, reason: errorMessage(err, "Onchain receipt lookup failed.") };
  } finally {
    if (!verified) redeemedTxHashes.delete(key);
  }
}

export async function evaluateX402Gate(
  req: NextRequest,
  opts: { description: string; priceUsdc: string }
): Promise<{
  allowed: boolean;
  mode: "paid" | "judge-preview";
  paymentTx?: string;
  challengeResponse?: NextResponse;
}> {
  const strictMode =
    process.env.X402_STRICT === "true" || req.nextUrl.searchParams.get("strict") === "1";
  const paymentHeader = req.headers.get("x-payment");
  const payTo = getX402PayTo();
  const builderCode = getConfiguredBuilderCode();

  if (paymentHeader) {
    const minUnits = BigInt(Math.max(1, Math.round(Number(opts.priceUsdc) * 1e6)));
    const check = await verifyX402UsdcPayment(paymentHeader, minUnits, payTo);
    if (!check.verified) {
      return {
        allowed: false,
        mode: "paid",
        challengeResponse: NextResponse.json(
          {
            ...buildX402Challenge({
              resource: `${req.nextUrl.origin}${req.nextUrl.pathname}`,
              description: opts.description,
              priceUsdc: opts.priceUsdc,
              payTo,
            }),
            error: check.reason || "Invalid X-PAYMENT proof",
          },
          {
            status: 402,
            headers: {
              "X-Payment-Required": "true",
              "X-Builder-Code": builderCode,
            },
          }
        ),
      };
    }
    return { allowed: true, mode: "paid", paymentTx: check.txHash };
  }

  if (strictMode) {
    return {
      allowed: false,
      mode: "paid",
      challengeResponse: NextResponse.json(
        buildX402Challenge({
          resource: `${req.nextUrl.origin}${req.nextUrl.pathname}`,
          description: opts.description,
          priceUsdc: opts.priceUsdc,
          payTo,
        }),
        {
          status: 402,
          headers: {
            "X-Payment-Required": "true",
            "X-Builder-Code": builderCode,
          },
        }
      ),
    };
  }

  return { allowed: true, mode: "judge-preview" };
}

export function buildX402Manifest(baseUrl = "") {
  const priceUsdc = process.env.X402_PRICE_USDC || "0.01";
  return {
    protocol: "x402",
    x402Version: 1,
    agent: "DarkNAV Agent",
    network: "base",
    asset: BASE_MAINNET_USDC,
    payTo: getX402PayTo(),
    builderCode: getConfiguredBuilderCode(),
    baseUrl,
    payment: {
      proof: "Send USDC on Base to payTo, then retry with header X-PAYMENT: <txHash> within 10 minutes. Each hash redeems once.",
      preview: "Without ?strict=1 (and unless X402_STRICT=true) endpoints return a free judge preview.",
    },
    disclosure: "Research data only. Non-US eligible users; economic exposure only; not financial advice.",
    endpoints: [
      {
        method: "GET",
        path: "/api/x402/research/{symbol}",
        priceUsdc,
        description:
          "Pre-IPO & Dark-NAV research dossier, liquidity guardrail cap, sector comp anchor, and thesisHash.",
        strictChallengeExample: "/api/x402/research/ANTc?strict=1",
      },
      {
        method: "GET",
        path: "/api/x402/spreads",
        priceUsdc: "0.02",
        description:
          "Ranked Base DEX vs ADGM NAV discounts, premiums, and highest-volume Dark-NAV movers.",
        strictChallengeExample: "/api/x402/spreads?strict=1",
      },
    ],
  };
}
