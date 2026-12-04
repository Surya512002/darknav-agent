import { errorMessage, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";
import {
  encodeBuilderCodeSuffix,
  getConfiguredBuilderCode,
  registerAgentBuilderCode,
} from "@/lib/builder-code";

export const dynamic = "force-dynamic";

export async function GET() {
  const code = getConfiguredBuilderCode();
  return NextResponse.json({
    builderCode: code,
    erc8021DataSuffix: encodeBuilderCodeSuffix(code),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await readJsonObject(req);
    const addr = typeof body?.walletAddress === "string" ? body.walletAddress.trim() : "";
    if (!isAddress(addr)) {
      return NextResponse.json(
        { error: "Provide a valid EVM walletAddress (0x...)." },
        { status: 400 }
      );
    }
    const result = await registerAgentBuilderCode(addr);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Builder code registration failed") },
      { status: 500 }
    );
  }
}
