import type { NextRequest } from "next/server";

/** Parses a JSON object body; null for malformed or non-object input. */
export async function readJsonObject(req: NextRequest): Promise<Record<string, unknown> | null> {
  const body: unknown = await req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

/** First line of an error with URLs and 32-byte hex redacted (RPC URLs can embed API keys). */
export function errorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  return (err.message.split("\n")[0] || fallback)
    .replace(/https?:\/\/\S+/g, "[url]")
    .replace(/(0x)?[a-fA-F0-9]{64}/g, "[redacted]");
}
