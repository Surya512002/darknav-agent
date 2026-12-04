import { NextRequest, NextResponse } from "next/server";
import { buildX402Manifest } from "@/lib/x402";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return NextResponse.json(buildX402Manifest(req.nextUrl.origin));
}
