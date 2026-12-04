import { errorMessage } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { getEnrichedUniverse } from "@/lib/universe";
import { currentCampaignDay, generateDailyXPost } from "@/lib/x-content";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const day = Number(req.nextUrl.searchParams.get("day") || currentCampaignDay());
    const { items, stats } = await getEnrichedUniverse();
    const post = generateDailyXPost(day, items, stats);
    return NextResponse.json(post);
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Failed to generate X post") },
      { status: 500 }
    );
  }
}
