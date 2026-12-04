import { errorMessage } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { getConfiguredBuilderCode } from "@/lib/builder-code";
import { buildSpreadReport } from "@/lib/spread-scanner";
import { getEnrichedUniverse } from "@/lib/universe";
import { evaluateX402Gate } from "@/lib/x402";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  try {
    const { items } = await getEnrichedUniverse();
    const priceUsdc = "0.02";
    const gate = await evaluateX402Gate(req, {
      description: "DarkNAV Live Base B20 & Pre-IPO DEX-vs-NAV Spread Scanner",
      priceUsdc,
    });
    if (!gate.allowed && gate.challengeResponse) {
      return gate.challengeResponse;
    }

    const report = buildSpreadReport(items);
    return NextResponse.json(
      {
        protocol: "x402",
        mode: gate.mode,
        paymentTx: gate.paymentTx ?? null,
        priceUsdc,
        builderCode: getConfiguredBuilderCode(),
        report,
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
      { error: errorMessage(err, "x402 spreads error") },
      { status: 500 }
    );
  }
}
