import { errorMessage } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { getConfiguredBuilderCode } from "@/lib/builder-code";
import { generateResearchDossier } from "@/lib/research-agent";
import { getEnrichedUniverse } from "@/lib/universe";
import { evaluateX402Gate } from "@/lib/x402";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ symbol: string }> }
) {
  try {
    const { symbol } = await context.params;
    const { items } = await getEnrichedUniverse();
    const target = items.find(
      (i) => i.symbol.toLowerCase() === symbol.trim().toLowerCase()
    );
    if (!target) {
      return NextResponse.json(
        { error: `Token '${symbol}' not found` },
        { status: 404 }
      );
    }

    const priceUsdc = process.env.X402_PRICE_USDC || "0.01";
    const gate = await evaluateX402Gate(req, {
      description: `DarkNAV Pre-IPO & B20 Research Dossier for ${symbol.toUpperCase()}`,
      priceUsdc,
    });
    if (!gate.allowed && gate.challengeResponse) {
      return gate.challengeResponse;
    }

    const dossier = await generateResearchDossier(target, items);
    return NextResponse.json(
      {
        protocol: "x402",
        mode: gate.mode,
        paymentTx: gate.paymentTx ?? null,
        priceUsdc,
        builderCode: getConfiguredBuilderCode(),
        dossier,
      },
      {
        headers: {
          "X-402-Price-USDC": priceUsdc,
          "X-402-Mode": gate.mode,
          "X-Builder-Code": getConfiguredBuilderCode(),
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "x402 research error") },
      { status: 500 }
    );
  }
}
