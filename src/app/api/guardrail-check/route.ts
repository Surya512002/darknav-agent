import { errorMessage, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { evaluateOrderGuardrail } from "@/lib/dex-liquidity";
import { getEnrichedUniverse } from "@/lib/universe";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await readJsonObject(req);
    const symbol = typeof body?.symbol === "string" ? body.symbol.trim() : "";
    if (!symbol) {
      return NextResponse.json({ error: "Missing symbol" }, { status: 400 });
    }

    const desiredUsd = Number(body?.desiredUsd ?? 100);
    if (!Number.isFinite(desiredUsd) || desiredUsd <= 0) {
      return NextResponse.json({ error: "desiredUsd must be a positive number" }, { status: 400 });
    }

    const { items } = await getEnrichedUniverse();
    const stock = items.find((i) => i.symbol.toLowerCase() === symbol.toLowerCase());
    if (!stock) {
      return NextResponse.json({ error: `Stock '${symbol}' not found` }, { status: 404 });
    }

    const check = evaluateOrderGuardrail(stock, desiredUsd);
    return NextResponse.json(check);
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Guardrail check failed") },
      { status: 500 }
    );
  }
}
