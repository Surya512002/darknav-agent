import { NextRequest, NextResponse } from "next/server";
import { BaseError, createPublicClient, createWalletClient, http, isAddress, isHex, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { errorMessage } from "./api";
import { encodeBuilderCodeSuffix, getConfiguredBuilderCode } from "./builder-code";

export const BASE_MAINNET_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
// USDC's own EIP-3009 entry point: it checks signature, balance, time window and single-use nonce onchain.
const USDC_ABI = parseAbi([
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)",
]);

export interface X402Authorization {
  from: `0x${string}`;
  to: `0x${string}`;
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  nonce: `0x${string}`;
  signature: `0x${string}`;
}

export function getX402PayTo(): string {
  return (
    process.env.AGENT_WALLET_ADDRESS?.trim() ||
    "0x000000000000000000000000000000000000dEaD"
  );
}

/** Parses a standard x402 v1 "exact" X-PAYMENT header (base64 JSON) for Base Mainnet. */
export function parseX402PaymentHeader(rawHeader: string): X402Authorization | null {
  try {
    const p = JSON.parse(Buffer.from(rawHeader.trim(), "base64").toString("utf8"));
    if (p.scheme !== "exact" || p.network !== "base") return null;
    const { signature, authorization: a } = p.payload;
    const uint = (v: unknown) => typeof v === "string" && /^\d{1,30}$/.test(v);
    if (
      !isAddress(a.from) ||
      !isAddress(a.to) ||
      ![a.value, a.validAfter, a.validBefore].every(uint) ||
      !/^0x[a-fA-F0-9]{64}$/.test(a.nonce) ||
      !isHex(signature)
    ) {
      return null;
    }
    return {
      from: a.from,
      to: a.to,
      value: BigInt(a.value),
      validAfter: BigInt(a.validAfter),
      validBefore: BigInt(a.validBefore),
      nonce: a.nonce,
      signature,
    };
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

/** Settles a signed payment onchain; data is only released once USDC has actually moved. */
export async function settleX402Payment(
  rawHeader: string,
  minUsdcUnits: bigint,
  expectedPayTo: string
): Promise<{ verified: boolean; txHash?: string; reason?: string }> {
  const no = (reason: string) => ({ verified: false, reason });
  const auth = parseX402PaymentHeader(rawHeader);
  if (!auth) return no("Malformed X-PAYMENT header (expected base64 x402 v1 exact payload on base).");
  if (/^0x0{36}dead$/i.test(expectedPayTo)) {
    return no("Paid mode disabled: AGENT_WALLET_ADDRESS is not configured.");
  }
  if (auth.to.toLowerCase() !== expectedPayTo.toLowerCase()) return no("Authorization pays the wrong address.");
  if (auth.value < minUsdcUnits) return no(`Authorization is below the price of ${minUsdcUnits} USDC units.`);
  const key = process.env.AGENT_PRIVATE_KEY?.trim().replace(/^0x/, "") ?? "";
  if (!/^[a-fA-F0-9]{64}$/.test(key)) {
    return no("Paid mode disabled: AGENT_PRIVATE_KEY (pays settlement gas) is not configured.");
  }

  try {
    const transport = http(process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org", {
      timeout: 8_000,
    });
    const account = privateKeyToAccount(`0x${key}`);
    const client = createPublicClient({ chain: base, transport });
    // Simulating first means gas is only spent on payments that would succeed.
    const { request } = await client.simulateContract({
      account,
      address: BASE_MAINNET_USDC,
      abi: USDC_ABI,
      functionName: "transferWithAuthorization",
      args: [auth.from, auth.to, auth.value, auth.validAfter, auth.validBefore, auth.nonce, auth.signature],
      dataSuffix: encodeBuilderCodeSuffix(getConfiguredBuilderCode()),
    });
    const hash = await createWalletClient({ account, chain: base, transport }).writeContract(request);
    // shortcut: if confirmation outlasts this timeout the buyer must reconcile by tx hash;
    // add a payment ledger before charging more than cents.
    const receipt = await client
      .waitForTransactionReceipt({ hash, timeout: 25_000 })
      .catch(() => null);
    if (receipt?.status !== "success") {
      return no(`Settlement not confirmed; check https://basescan.org/tx/${hash}`);
    }
    return { verified: true, txHash: hash };
  } catch (err) {
    const detail = err instanceof BaseError ? new Error(err.shortMessage.replace(/\s+/g, " ")) : err;
    return no(errorMessage(detail, "Payment settlement failed."));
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
    const check = await settleX402Payment(paymentHeader, minUnits, payTo);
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
      proof: "Standard x402 v1 exact scheme: sign an EIP-3009 USDC transferWithAuthorization to payTo and retry with the base64 X-PAYMENT header. The server settles it on Base; each nonce works once.",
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
