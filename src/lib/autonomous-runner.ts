import { createPublicClient, createWalletClient, formatEther, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base, baseSepolia } from "viem/chains";
import { encodeBuilderCodeSuffix, getConfiguredBuilderCode } from "./builder-code";
import { DARKNAV_ORACLE_LOG_ABI, VERDICT_INDEX } from "./oracle-abi";
import { generateResearchDossier } from "./research-agent";
import { getEnrichedUniverse } from "./universe";

export interface AutonomousRunSummary {
  timestamp: string;
  network: string;
  builderCode: string;
  erc8021Suffix: string;
  indexedTokens: number;
  preIpoCount: number;
  darkNavCount: number;
  evaluated: Array<{
    symbol: string;
    verdict: string;
    dexPriceUsd: number | null;
    navPrice: number | null;
    spreadVsNavPct: number | null;
    maxSafeOrderUsd: number;
    thesisHash: string;
  }>;
  committedTxs: Array<{
    symbol: string;
    txHash: string;
    explorerUrl: string;
  }>;
  mode: "onchain-committed" | "dry-run";
  note: string;
}

export async function executeAutonomousCycle(): Promise<AutonomousRunSummary> {
  const { items, stats } = await getEnrichedUniverse({ forceRefresh: true });
  const prioritySymbols = ["ANTc", "SPCXc", "CBRSc", "CRCLc", "NVDAc"];
  const dossiers = await Promise.all(
    prioritySymbols
      .flatMap((sym) => items.find((i) => i.symbol === sym) ?? [])
      .map((stock) => generateResearchDossier(stock, items))
  );

  const evaluated = dossiers.map((d) => ({
    symbol: d.symbol,
    verdict: d.verdict,
    dexPriceUsd: d.stock.dexPriceUsd,
    navPrice: d.stock.navPrice,
    spreadVsNavPct: d.stock.spreadVsNavPct,
    maxSafeOrderUsd: d.guardrails.maxSafeOrderUsd,
    thesisHash: d.thesisHash,
  }));

  const pk = process.env.AGENT_PRIVATE_KEY?.trim();
  const oracleAddr = process.env.DARKNAV_ORACLE_LOG_ADDRESS?.trim();
  const builderCode = getConfiguredBuilderCode();
  const dataSuffix = encodeBuilderCodeSuffix(builderCode);
  const useSepolia = process.env.BASE_NETWORK === "base-sepolia";
  const chain = useSepolia ? baseSepolia : base;
  const rpc = useSepolia
    ? process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org"
    : process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org";
  const explorerBase = useSepolia
    ? "https://sepolia.basescan.org/tx/"
    : "https://basescan.org/tx/";

  const committedTxs: AutonomousRunSummary["committedTxs"] = [];

  if (!pk || !oracleAddr) {
    return {
      timestamp: new Date().toISOString(),
      network: chain.name,
      builderCode,
      erc8021Suffix: dataSuffix,
      indexedTokens: stats.totalTokens,
      preIpoCount: stats.preIpoCount,
      darkNavCount: stats.darkNavCount,
      evaluated,
      committedTxs,
      mode: "dry-run",
      note: "Set AGENT_PRIVATE_KEY and DARKNAV_ORACLE_LOG_ADDRESS to commit theses onchain automatically.",
    };
  }

  // Never commit "everything is illiquid" just because DexScreener was unreachable.
  if (stats.dexActiveCount === 0) {
    throw new Error("DEX telemetry unavailable; skipping onchain commits.");
  }

  const hexKey = pk.startsWith("0x") ? pk : `0x${pk}`;
  if (!/^0x[a-fA-F0-9]{64}$/.test(hexKey)) {
    throw new Error("AGENT_PRIVATE_KEY must be a 32-byte hex string.");
  }
  const account = privateKeyToAccount(hexKey as `0x${string}`);
  const publicClient = createPublicClient({ chain, transport: http(rpc, { timeout: 10_000 }) });
  const balance = await publicClient.getBalance({ address: account.address });

  if (balance < BigInt(10_000_000_000_000)) {
    return {
      timestamp: new Date().toISOString(),
      network: chain.name,
      builderCode,
      erc8021Suffix: dataSuffix,
      indexedTokens: stats.totalTokens,
      preIpoCount: stats.preIpoCount,
      darkNavCount: stats.darkNavCount,
      evaluated,
      committedTxs,
      mode: "dry-run",
      note: `Agent wallet ${account.address} has ${formatEther(balance)} ETH on ${chain.name}; fund with ~$0.50 ETH for automated commits.`,
    };
  }

  const walletClient = createWalletClient({
    account,
    chain,
    transport: http(rpc, { timeout: 10_000 }),
    dataSuffix,
  });

  const commitTickers = (process.env.COMMIT_TICKERS || "ANTc,SPCXc")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const targets = dossiers.filter((d) => commitTickers.includes(d.symbol.toLowerCase()));
  const toCommit = targets.length > 0 ? targets : dossiers.slice(0, 1);

  for (const lead of toCommit) {
    const spreadBps = BigInt(Math.round((lead.stock.spreadVsNavPct ?? 0) * 100));
    const dexUsd6 = BigInt(Math.round((lead.stock.dexPriceUsd ?? 0) * 1e6));
    const liqUsd = BigInt(Math.round(lead.stock.dexLiquidityUsd));
    const verdictIdx = VERDICT_INDEX[lead.verdict] ?? 4;

    const hash = await walletClient.writeContract({
      address: oracleAddr as `0x${string}`,
      abi: DARKNAV_ORACLE_LOG_ABI,
      functionName: "commitThesis",
      args: [
        lead.stock.contractAddress as `0x${string}`,
        lead.symbol,
        spreadBps,
        dexUsd6,
        liqUsd,
        verdictIdx,
        lead.thesisHash as `0x${string}`,
      ],
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 25_000 });
    if (receipt.status !== "success") {
      throw new Error(`commitThesis for ${lead.symbol} reverted: ${explorerBase}${hash}`);
    }
    committedTxs.push({
      symbol: lead.symbol,
      txHash: hash,
      explorerUrl: `${explorerBase}${hash}`,
    });
  }

  return {
    timestamp: new Date().toISOString(),
    network: chain.name,
    builderCode,
    erc8021Suffix: dataSuffix,
    indexedTokens: stats.totalTokens,
    preIpoCount: stats.preIpoCount,
    darkNavCount: stats.darkNavCount,
    evaluated,
    committedTxs,
    mode: "onchain-committed",
    note: `Committed ${committedTxs.length} thesis attestation(s) on ${chain.name}.`,
  };
}

export function isAuthorizedCronRequest(
  authHeader: string | null,
  secret: string | undefined,
  hasSigningKey = false
): boolean {
  const trimmed = secret?.trim();
  // Without a secret only dry runs are public; anyone could otherwise drain the gas wallet.
  if (!trimmed) return !hasSigningKey;
  return authHeader === `Bearer ${trimmed}`;
}
