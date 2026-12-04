import { createPublicClient, http, stringToHex } from "viem";
import { base, baseSepolia } from "viem/chains";

const ERC8021_MARKER = "80218021802180218021802180218021";

export function getConfiguredBuilderCode(override?: string): string {
  const clean = override?.trim();
  if (clean && /^[A-Za-z0-9_-]{1,64}$/.test(clean)) return clean;
  return (process.env.NEXT_PUBLIC_BUILDER_CODE || "bc_darknav").trim();
}

/**
 * Encodes one or more Builder Codes into an ERC-8021 calldata suffix (Schema 0).
 * Format: <ascii_codes_csv><1-byte code_len><0x00 schema><16-byte 0x8021...8021 marker>
 */
export function encodeBuilderCodeSuffix(code: string | string[]): `0x${string}` {
  const joined = (Array.isArray(code) ? code.join(",") : code).trim() || "bc_darknav";
  const codesHex = stringToHex(joined).slice(2);
  const byteLen = Math.floor(codesHex.length / 2);
  if (byteLen > 255) {
    throw new Error("Builder code exceeds ERC-8021 255-byte limit");
  }
  const lenHex = byteLen.toString(16).padStart(2, "0");
  const schemaHex = "00";
  return `0x${codesHex}${lenHex}${schemaHex}${ERC8021_MARKER}`;
}

export function decodeBuilderCodeSuffix(
  calldataHex: string
): { valid: boolean; codes: string[]; schemaId: number | null } {
  const clean = calldataHex.toLowerCase().replace(/^0x/, "");
  if (!clean.endsWith(ERC8021_MARKER) || clean.length < ERC8021_MARKER.length + 4) {
    return { valid: false, codes: [], schemaId: null };
  }
  const withoutMarker = clean.slice(0, clean.length - ERC8021_MARKER.length);
  const schemaId = parseInt(withoutMarker.slice(-2), 16);
  const lenByte = parseInt(withoutMarker.slice(-4, -2), 16);
  const codesHex = withoutMarker.slice(-(4 + lenByte * 2), -4);
  if (codesHex.length !== lenByte * 2) {
    return { valid: false, codes: [], schemaId };
  }
  const text = Buffer.from(codesHex, "hex").toString("utf8");
  return {
    valid: true,
    codes: text.split(",").filter(Boolean),
    schemaId,
  };
}

export async function registerAgentBuilderCode(walletAddress: string): Promise<{
  builderCode: string;
  walletAddress: string;
  dataSuffix: `0x${string}`;
}> {
  const res = await fetch("https://api.base.dev/v1/agents/builder-codes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ walletAddress }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText);
    throw new Error(`Base Builder Code API error (${res.status}): ${msg}`);
  }
  const json = (await res.json()) as { builderCode: string; walletAddress: string };
  if (!json.builderCode) throw new Error("Base Builder Code API returned no builderCode");
  return {
    builderCode: json.builderCode,
    walletAddress: json.walletAddress,
    dataSuffix: encodeBuilderCodeSuffix(json.builderCode),
  };
}

export async function verifyBuilderCodeInTx(
  txHash: `0x${string}`,
  network: "base" | "base-sepolia" = "base"
): Promise<{
  txHash: string;
  network: string;
  from: string;
  to: string | null;
  blockNumber: string | null;
  valid: boolean;
  codes: string[];
  schemaId: number | null;
  trailingMarkerFound: boolean;
}> {
  const chain = network === "base-sepolia" ? baseSepolia : base;
  const rpc =
    network === "base-sepolia"
      ? process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org"
      : process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org";

  const client = createPublicClient({
    chain,
    transport: http(rpc, { timeout: 8_000 }),
  });

  const tx = await client.getTransaction({ hash: txHash });
  const decoded = decodeBuilderCodeSuffix(tx.input);

  return {
    txHash: tx.hash,
    network: chain.name,
    from: tx.from,
    to: tx.to,
    blockNumber: tx.blockNumber ? tx.blockNumber.toString() : null,
    valid: decoded.valid,
    codes: decoded.codes,
    schemaId: decoded.schemaId,
    trailingMarkerFound: tx.input.toLowerCase().endsWith(ERC8021_MARKER),
  };
}
