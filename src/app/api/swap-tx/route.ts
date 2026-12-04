import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";
import { errorMessage, readJsonObject } from "@/lib/api";
import { buildGuardedKyberSwap } from "@/lib/kyberswap";
import { getEnrichedUniverse } from "@/lib/universe";

export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  try {
    const body = await readJsonObject(req);
    if (!body) return fail("Body must be a JSON object", 400);
    const symbol = typeof body.symbol === "string" ? body.symbol.trim() : "";
    if (!symbol) return fail("Missing symbol", 400);
    const amountUsdc = Number(body.amountUsdc ?? 25);
    if (!Number.isFinite(amountUsdc) || amountUsdc < 1 || amountUsdc > 250_000) {
      return fail("amountUsdc must be a number between 1 and 250000", 400);
    }
    const sender = body.senderAddress ?? undefined;
    if (sender !== undefined && (typeof sender !== "string" || !isAddress(sender))) {
      return fail("senderAddress must be a valid 0x address", 400);
    }
    // A sender means signable calldata: enforce the eligibility gate here, not only in the UI.
    if (sender) {
      if (req.headers.get("x-vercel-ip-country") === "US") {
        return fail("Coinbase tokenized stocks are not available to U.S. persons.", 451);
      }
      if (body.nonUsAttested !== true) {
        return fail(
          "Executable calldata requires nonUsAttested: true (eligible non-US user). Omit senderAddress for a read-only quote.",
          403
        );
      }
    }

    const { items } = await getEnrichedUniverse();
    const stock = items.find((i) => i.symbol.toLowerCase() === symbol.toLowerCase());
    if (!stock) return fail(`Stock '${symbol}' not found`, 404);

    const swap = await buildGuardedKyberSwap({
      stock,
      amountUsdc,
      senderAddress: sender as string | undefined,
      customBuilderCode: typeof body.builderCode === "string" ? body.builderCode : undefined,
    });

    return NextResponse.json({
      ...swap,
      disclosure:
        "Economic exposure certificate only; no shareholder or voting rights; eligible non-US users only; not financial advice.",
    });
  } catch (err) {
    return fail(errorMessage(err, "Failed to build Base swap route"), 400);
  }
}
