import { errorMessage } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { generateResearchDossier } from "@/lib/research-agent";
import { getEnrichedUniverse } from "@/lib/universe";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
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
        { error: `Tokenized stock '${symbol}' not found in Base B20 registry.` },
        { status: 404 }
      );
    }

    const dossier = await generateResearchDossier(target, items);
    return NextResponse.json(dossier);
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Failed to generate dossier") },
      { status: 500 }
    );
  }
}
