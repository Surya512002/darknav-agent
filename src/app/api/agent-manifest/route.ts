import { NextRequest, NextResponse } from "next/server";
import { getConfiguredBuilderCode } from "@/lib/builder-code";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return NextResponse.json({
    name: "DarkNAV Agent",
    version: "1.0.0",
    track: "Base Stocks Maxxing Season — Agentic Stock Finance",
    description:
      "Autonomous Pre-IPO & Dark-NAV research, liquidity guardrail enforcement, x402 M2M intelligence, and ERC-8021 non-custodial basket planner for Coinbase B20 tokenized stocks on Base.",
    builderCode: getConfiguredBuilderCode(),
    baseUrl: req.nextUrl.origin,
    skill: "skills/darknav-b20/SKILL.md",
    compliance: {
      nonUsOnly: true,
      economicExposureOnly: true,
      notFinancialAdvice: true,
    },
    capabilities: {
      universe: "/api/universe",
      research: "/api/research/{symbol}",
      spreads: "/api/spreads",
      sectors: "/api/sectors",
      catalysts: "/api/catalysts",
      guardrailCheck: "/api/guardrail-check",
      basketQuote: "/api/quote",
      swapBuilder: "/api/swap-tx",
      builderCodeRegister: "/api/builder-code",
      builderCodeVerify: "/api/builder-code/verify",
      sepoliaAttestations: "/api/attestations",
      x402Catalog: "/.well-known/x402.json",
    },
  });
}
