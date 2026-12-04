import { errorMessage, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { decodeBuilderCodeSuffix, verifyBuilderCodeInTx } from "@/lib/builder-code";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await readJsonObject(req);
    const raw = typeof body?.input === "string" ? body.input.trim() : "";
    if (!/^0x[a-fA-F0-9]+$/.test(raw)) {
      return NextResponse.json(
        { error: "Provide a 0x transaction hash or 0x calldata hex string." },
        { status: 400 }
      );
    }

    // 66 chars (0x + 64 hex) => transaction hash lookup on Base / Base Sepolia RPC
    const hasMarker = raw.toLowerCase().endsWith("80218021802180218021802180218021");
    if (!hasMarker && /^0x[a-fA-F0-9]{64}$/.test(raw)) {
      const result = await verifyBuilderCodeInTx(
        raw as `0x${string}`,
        body?.network === "base-sepolia" ? "base-sepolia" : "base"
      );
      return NextResponse.json({ mode: "onchain-tx", ...result });
    }

    const decoded = decodeBuilderCodeSuffix(raw);
    return NextResponse.json({
      mode: "calldata-hex",
      ...decoded,
      trailingMarkerFound: hasMarker,
    });
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Failed to verify ERC-8021 attribution") },
      { status: 400 }
    );
  }
}
