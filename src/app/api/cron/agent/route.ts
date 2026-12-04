import { errorMessage } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import { executeAutonomousCycle, isAuthorizedCronRequest } from "@/lib/autonomous-runner";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (
    !isAuthorizedCronRequest(
      req.headers.get("authorization"),
      process.env.CRON_SECRET,
      Boolean(process.env.AGENT_PRIVATE_KEY?.trim())
    )
  ) {
    return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
  }

  try {
    const summary = await executeAutonomousCycle();
    return NextResponse.json(summary);
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Autonomous cron failed") },
      { status: 500 }
    );
  }
}
