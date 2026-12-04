import { errorMessage, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { planBasketFromPrompt } from "@/lib/basket-planner";
import { getEnrichedUniverse } from "@/lib/universe";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await readJsonObject(req);
    if (!body) return NextResponse.json({ error: "Body must be a JSON object" }, { status: 400 });
    const { items } = await getEnrichedUniverse();
    const plan = planBasketFromPrompt(
      (typeof body.prompt === "string" && body.prompt.slice(0, 500)) || "Pre-IPO Frontier Basket",
      Number(body.budgetUsd || 100),
      items,
      Array.isArray(body.symbols)
        ? body.symbols.filter((s): s is string => typeof s === "string").slice(0, 10)
        : undefined,
      typeof body.builderCode === "string" ? body.builderCode : undefined
    );
    return NextResponse.json(plan);
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Failed to compute basket quote") },
      { status: 500 }
    );
  }
}
