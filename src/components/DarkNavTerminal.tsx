"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Layers,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import type {
  BasketQuotePlan,
  EnrichedB20Stock,
  OrderGuardrailCheck,
  ResearchDossier,
  SectorBenchmark,
  StockCategory,
  SwapCalldataResult,
} from "@/lib/types";
import type { SpreadReport } from "@/lib/spread-scanner";
import { currentCampaignDay, type DailyXPost } from "@/lib/x-content";
import { createPublicClient, createWalletClient, custom, parseAbi } from "viem";
import { base, baseSepolia } from "viem/chains";
import { evaluateOrderGuardrail } from "@/lib/dex-liquidity";
import { DARKNAV_ORACLE_LOG_ABI, VERDICT_INDEX } from "@/lib/oracle-abi";

const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const ERC20_APPROVE_ABI = parseAbi([
  "function approve(address spender, uint256 value) returns (bool)",
]);

interface Stats {
  totalTokens: number;
  preIpoCount: number;
  navAnchoredCount: number;
  darkNavCount: number;
  nonOneMultiplierCount: number;
  chainlinkFeedCount: number;
  dexActiveCount: number;
  updatedAt: string;
}

interface Props {
  initialItems: EnrichedB20Stock[];
  initialStats: Stats;
  initialOracleAddress?: string;
  initialOracleNetwork?: "base" | "base-sepolia";
  initialBuilderCode: string;
}

type ActiveTab = "radar" | "dossier" | "basket" | "xpost";

function fmtUsd(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return `$${val.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function fmtCompact(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val === 0) return "$0";
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${Math.round(val)}`;
}

function verdictStyle(verdict: ResearchDossier["verdict"]) {
  switch (verdict) {
    case "DISCOUNT_OPPORTUNITY":
      return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
    case "FAIR_VALUE":
      return "bg-blue-500/15 text-blue-300 border-blue-500/40";
    case "PREMIUM_CAUTION":
      return "bg-amber-500/15 text-amber-300 border-amber-500/40";
    case "ILLIQUID_ABSTAIN":
      return "bg-rose-500/15 text-rose-300 border-rose-500/40";
    default:
      return "bg-violet-500/15 text-violet-300 border-violet-500/40";
  }
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => null);
  if (!res.ok || json === null) {
    throw new Error(json?.error || `Request failed (HTTP ${res.status})`);
  }
  return json as T;
}

const postJson = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const errText = (err: unknown) =>
  err instanceof Error ? err.message.split("\n")[0] : "Something went wrong";

function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 break-all text-blue-300 underline hover:text-white"
    >
      {children}
      <ExternalLink className="h-3 w-3 shrink-0" />
    </a>
  );
}

/** Status text with any URL (Basescan etc.) made clickable. */
function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https:\/\/[^\s"]+)/g).map((part, i) =>
        part.startsWith("https://") ? (
          <ExtLink key={i} href={part}>
            {part}
          </ExtLink>
        ) : (
          part
        )
      )}
    </>
  );
}

export default function DarkNavTerminal({
  initialItems,
  initialStats,
  initialOracleAddress = "",
  initialOracleNetwork = "base",
  initialBuilderCode,
}: Props) {
  const [items, setItems] = useState<EnrichedB20Stock[]>(initialItems);
  const [stats, setStats] = useState<Stats>(initialStats);
  const [activeTab, setActiveTab] = useState<ActiveTab>("radar");
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | "NEW_MINTS" | StockCategory>("ALL");
  const [search, setSearch] = useState("");
  const [nonUsConfirmed, setNonUsConfirmed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Dossier state
  const [selectedSymbol, setSelectedSymbol] = useState<string>("ANTc");
  const [dossier, setDossier] = useState<ResearchDossier | null>(null);
  const [loadingDossier, setLoadingDossier] = useState(false);
  const [x402Preview, setX402Preview] = useState<string | null>(null);
  const [dossierError, setDossierError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAllRows, setShowAllRows] = useState(false);
  const dossierRequest = useRef(0);

  // Basket planner state
  const [basketPrompt, setBasketPrompt] = useState("Build a $150 Pre-IPO AI basket with safety guardrails");
  const [budgetUsd, setBudgetUsd] = useState(150);
  const [basketPlan, setBasketPlan] = useState<BasketQuotePlan | null>(null);
  const [planningBasket, setPlanningBasket] = useState(false);
  const [walletForCode, setWalletForCode] = useState("");
  const [activeBuilderCode, setActiveBuilderCode] = useState<string>(initialBuilderCode);
  const [builderResult, setBuilderResult] = useState<string | null>(null);
  const [verifyInput, setVerifyInput] = useState("");
  const [verifyNetwork, setVerifyNetwork] = useState<"base" | "base-sepolia">("base");
  const [verifyResult, setVerifyResult] = useState<string | null>(null);

  // X Post state
  const [xDay, setXDay] = useState(() => currentCampaignDay());
  const [xPost, setXPost] = useState<DailyXPost | null>(null);
  const [copiedX, setCopiedX] = useState(false);

  // Spread scanner, sector benchmarks, wallet, guardrail simulator & execution state
  const [spreads, setSpreads] = useState<SpreadReport | null>(null);
  const [sectors, setSectors] = useState<SectorBenchmark[]>([]);
  const [walletAddress, setWalletAddress] = useState<`0x${string}` | null>(null);
  const [oracleNetwork, setOracleNetwork] = useState<"base" | "base-sepolia">(
    initialOracleNetwork
  );
  const [oracleContract, setOracleContract] = useState<string>(initialOracleAddress);
  const [commitStatus, setCommitStatus] = useState<string | null>(null);
  const [portfolio, setPortfolio] = useState<{
    usdcBalance: number;
    holdings: Array<{
      symbol: string;
      shareEquivalentBalance: number;
      estimatedValueUsd: number;
    }>;
  } | null>(null);
  const [attestations, setAttestations] = useState<
    Array<{ signalId: number; symbol: string; verdict: string; spreadVsNavBps: number; thesisHash: string }>
  >([]);
  const [swapQuote, setSwapQuote] = useState<SwapCalldataResult | null>(null);
  const [batchQuotes, setBatchQuotes] = useState<SwapCalldataResult[]>([]);
  const [swapStatus, setSwapStatus] = useState<string | null>(null);
  const [simOrderUsd, setSimOrderUsd] = useState<number>(5000);

  const loadDossier = useCallback(async (symbol: string, switchTab = true) => {
    const requestId = ++dossierRequest.current;
    setSelectedSymbol(symbol);
    if (switchTab) setActiveTab("dossier");
    setLoadingDossier(true);
    setDossierError(null);
    setX402Preview(null);
    setCommitStatus(null);
    try {
      const data = await apiJson<ResearchDossier>(`/api/research/${encodeURIComponent(symbol)}`);
      if (requestId === dossierRequest.current) setDossier(data);
    } catch (err) {
      if (requestId === dossierRequest.current) {
        setDossier(null);
        setDossierError(errText(err));
      }
    } finally {
      if (requestId === dossierRequest.current) setLoadingDossier(false);
    }
  }, []);

  const loadSpreads = useCallback(async () => {
    try {
      setSpreads(await apiJson<SpreadReport>("/api/spreads"));
    } catch (err) {
      setNotice(`Spread scanner unavailable: ${errText(err)}. Press "Sync Live Base B20" to retry.`);
    }
  }, []);

  const loadSectors = useCallback(async () => {
    try {
      const json = await apiJson<{ sectors?: SectorBenchmark[] }>("/api/sectors");
      setSectors(json.sectors ?? []);
    } catch (err) {
      setNotice(`Sector benchmarks unavailable: ${errText(err)}. Press "Sync Live Base B20" to retry.`);
    }
  }, []);

  const refreshUniverse = async () => {
    setRefreshing(true);
    setNotice(null);
    try {
      const data = await apiJson<{ items: EnrichedB20Stock[]; stats: Stats }>(
        "/api/universe?limit=2000&refresh=1"
      );
      setItems(data.items);
      setStats(data.stats);
      await Promise.all([loadSpreads(), loadSectors()]);
    } catch (err) {
      setNotice(`Live sync failed: ${errText(err)}. Showing the previous snapshot.`);
    } finally {
      setRefreshing(false);
    }
  };

  const runBasketPlan = useCallback(
    async (promptText: string, budget: number, codeOverride?: string) => {
      setPlanningBasket(true);
      setSwapQuote(null);
      setBatchQuotes([]);
      setSwapStatus(null);
      try {
        setBasketPlan(
          await apiJson<BasketQuotePlan>(
            "/api/quote",
            postJson({
              prompt: promptText,
              budgetUsd: budget,
              builderCode: codeOverride ?? activeBuilderCode,
            })
          )
        );
      } catch (err) {
        setBasketPlan(null);
        setNotice(`Basket planner failed: ${errText(err)}`);
      } finally {
        setPlanningBasket(false);
      }
    },
    [activeBuilderCode]
  );

  const loadXPost = useCallback(async (day: number) => {
    setXDay(day);
    try {
      setXPost(await apiJson<DailyXPost>(`/api/x-post?day=${day}`));
    } catch (err) {
      setXPost(null);
      setNotice(`X post generator failed: ${errText(err)}`);
    }
  }, []);

  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) return;
    mounted.current = true;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem("darknav_builder_code");
    } catch {}
    if (saved) setActiveBuilderCode(saved);
    void loadDossier("ANTc", false);
    void runBasketPlan(
      "Build a $150 Pre-IPO AI basket with safety guardrails",
      150,
      saved || undefined
    );
    void loadXPost(currentCampaignDay());
    void loadSpreads();
    void loadSectors();
    if (initialOracleAddress && /^0x[a-fA-F0-9]{40}$/.test(initialOracleAddress)) {
      void fetch(
        `/api/attestations?address=${encodeURIComponent(initialOracleAddress)}&network=${initialOracleNetwork}`
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (j?.latest) setAttestations(j.latest);
        })
        .catch(() => {});
    }
  }, [
    loadDossier,
    runBasketPlan,
    loadXPost,
    loadSpreads,
    loadSectors,
    initialOracleAddress,
    initialOracleNetwork,
  ]);

  const simGuardrail: OrderGuardrailCheck | null = useMemo(() => {
    if (!dossier) return null;
    return evaluateOrderGuardrail(dossier.stock, simOrderUsd);
  }, [dossier, simOrderUsd]);

  const injected = () =>
    (window as unknown as { ethereum?: Parameters<typeof custom>[0] }).ethereum;

  const connectBrowserWallet = async () => {
    const eth = injected();
    if (!eth) {
      setNotice("No injected wallet detected. Install Coinbase Wallet or MetaMask; research tabs work without one.");
      return;
    }
    try {
      const [addr] = await createWalletClient({ chain: base, transport: custom(eth) }).requestAddresses();
      setWalletAddress(addr);
      setWalletForCode(addr);
      setNotice(null);
      setPortfolio(await apiJson(`/api/portfolio?address=${encodeURIComponent(addr)}`));
    } catch (err) {
      setNotice(`Wallet: ${errText(err)}`);
    }
  };

  const loadAttestations = async () => {
    if (!/^0x[a-fA-F0-9]{40}$/.test(oracleContract.trim())) {
      setCommitStatus("Enter your deployed DarkNavOracleLog contract address (0x...).");
      return;
    }
    setCommitStatus(`Reading ${oracleNetwork} attestations...`);
    try {
      const json = await apiJson<{ totalSignals?: number; latest?: typeof attestations }>(
        `/api/attestations?address=${encodeURIComponent(oracleContract.trim())}&network=${oracleNetwork}`
      );
      setAttestations(json.latest ?? []);
      setCommitStatus(`Loaded ${json.totalSignals ?? 0} total onchain signals from ${oracleNetwork}.`);
    } catch (err) {
      setAttestations([]);
      setCommitStatus(errText(err));
    }
  };

  const commitThesisOnchain = async () => {
    if (!dossier) return;
    if (!walletAddress) {
      await connectBrowserWallet();
      return;
    }
    if (!/^0x[a-fA-F0-9]{40}$/.test(oracleContract.trim())) {
      setCommitStatus("Enter your deployed DarkNavOracleLog contract address (0x...).");
      return;
    }
    const eth = injected();
    if (!eth) return;
    const targetChain = oracleNetwork === "base-sepolia" ? baseSepolia : base;
    const explorer = `${targetChain.blockExplorers.default.url}/tx/`;
    try {
      setCommitStatus(`Requesting signature on ${targetChain.name} (ERC-8021 attached)...`);
      const client = createWalletClient({
        account: walletAddress,
        chain: targetChain,
        transport: custom(eth),
        dataSuffix: basketPlan?.builderCodeSuffixHex as `0x${string}` | undefined,
      });
      await client.switchChain({ id: targetChain.id });
      const hash = await client.writeContract({
        address: oracleContract.trim() as `0x${string}`,
        abi: DARKNAV_ORACLE_LOG_ABI,
        functionName: "commitThesis",
        args: [
          dossier.stock.contractAddress as `0x${string}`,
          dossier.symbol,
          BigInt(Math.round((dossier.stock.spreadVsNavPct ?? 0) * 100)),
          BigInt(Math.round((dossier.stock.dexPriceUsd ?? 0) * 1e6)),
          BigInt(Math.round(dossier.stock.dexLiquidityUsd)),
          VERDICT_INDEX[dossier.verdict] ?? 4,
          dossier.thesisHash as `0x${string}`,
        ],
      });
      setCommitStatus(`Submitted on ${targetChain.name}: ${explorer}${hash}`);
    } catch (err) {
      setCommitStatus(errText(err));
    }
  };

  // Executable calldata is only requested once the user has a wallet AND attested non-US.
  const fetchSwapQuote = (symbol: string, amountUsdc: number) =>
    apiJson<SwapCalldataResult>(
      "/api/swap-tx",
      postJson({
        symbol,
        amountUsdc,
        builderCode: activeBuilderCode,
        ...(walletAddress && nonUsConfirmed
          ? { senderAddress: walletAddress, nonUsAttested: true }
          : {}),
      })
    );

  const previewLegSwap = async (symbol: string, amountUsd: number) => {
    setSwapStatus(`Fetching live Base route for ${symbol}...`);
    setSwapQuote(null);
    try {
      setSwapQuote(await fetchSwapQuote(symbol, amountUsd));
      setSwapStatus(null);
    } catch (err) {
      setSwapStatus(`${symbol}: ${errText(err)}`);
    }
  };

  const quoteAllSafeLegs = async () => {
    if (!basketPlan || basketPlan.legs.length === 0) return;
    setSwapStatus(`Batch-quoting ${basketPlan.legs.length} safe legs via KyberSwap...`);
    const results = await Promise.allSettled(
      basketPlan.legs.map((leg) => fetchSwapQuote(leg.symbol, leg.amountUsd))
    );
    const valid = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const failures = results.flatMap((r, i) =>
      r.status === "rejected" ? [`${basketPlan.legs[i].symbol}: ${errText(r.reason)}`] : []
    );
    setBatchQuotes(valid);
    setSwapQuote(valid[0] ?? null);
    setSwapStatus(
      [
        `Quoted ${valid.length}/${basketPlan.legs.length} safe legs with ERC-8021 (${activeBuilderCode}).`,
        ...failures,
      ].join(" ")
    );
  };

  const approveAndSwapOnBase = async (mode: "approve" | "swap") => {
    if (!swapQuote) return;
    if (!nonUsConfirmed) {
      setSwapStatus("Confirm non-US eligibility in the top banner before live Base execution.");
      return;
    }
    if (!walletAddress) {
      await connectBrowserWallet();
      return;
    }
    const eth = injected();
    if (!eth) return;
    if (!swapQuote.executable) {
      await previewLegSwap(swapQuote.symbol, swapQuote.amountInUsdc);
      setSwapStatus("Quote refreshed with executable calldata. Review it, then click again.");
      return;
    }
    try {
      const client = createWalletClient({
        account: walletAddress,
        chain: base,
        transport: custom(eth),
      });
      await client.switchChain({ id: base.id });
      let hash: `0x${string}`;
      if (mode === "approve") {
        setSwapStatus("Signing USDC approval for KyberSwap router on Base...");
        hash = await client.writeContract({
          address: BASE_USDC,
          abi: ERC20_APPROVE_ABI,
          functionName: "approve",
          args: [
            swapQuote.routerAddress as `0x${string}`,
            BigInt(Math.round(swapQuote.amountInUsdc * 1e6)),
          ],
          dataSuffix: swapQuote.erc8021Suffix,
        });
      } else {
        setSwapStatus(
          `Signing Base swap (${swapQuote.amountInUsdc} USDC → ${swapQuote.symbol}) with ERC-8021 Builder Code...`
        );
        hash = await client.sendTransaction({
          to: swapQuote.routerAddress as `0x${string}`,
          data: swapQuote.calldataWithBuilderCode,
          value: BigInt(0),
        });
      }
      const url = `https://basescan.org/tx/${hash}`;
      const label = mode === "approve" ? "USDC approval" : "Swap";
      setSwapStatus(`${label} submitted, waiting for confirmation: ${url}`);
      const receipt = await createPublicClient({
        chain: base,
        transport: custom(eth),
      }).waitForTransactionReceipt({ hash });
      setSwapStatus(
        `${label} ${receipt.status === "success" ? "confirmed" : "REVERTED"} on Base: ${url}`
      );
      setVerifyInput(hash);
      setVerifyNetwork("base");
    } catch (err) {
      setSwapStatus(errText(err));
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const baseList =
      categoryFilter === "NEW_MINTS"
        ? [...items]
            .filter((it) => it.firstMintDate)
            .sort((a, b) => (b.firstMintDate || "").localeCompare(a.firstMintDate || ""))
        : items.filter((it) => categoryFilter === "ALL" || it.category === categoryFilter);

    return baseList.filter(
      (it) =>
        !q ||
        it.symbol.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q) ||
        it.sectorTag.toLowerCase().includes(q)
    );
  }, [items, categoryFilter, search]);
  const visibleItems = showAllRows ? filteredItems : filteredItems.slice(0, 120);

  const testX402 = async (mode: "preview" | "strict" | "catalog" = "preview") => {
    const url =
      mode === "catalog"
        ? "/api/x402/catalog"
        : mode === "strict"
        ? `/api/x402/research/${encodeURIComponent(selectedSymbol)}?strict=1`
        : `/api/x402/research/${encodeURIComponent(selectedSymbol)}`;
    try {
      const res = await fetch(url);
      const json = await res.json();
      setX402Preview(`HTTP ${res.status}\n` + JSON.stringify(json, null, 2).slice(0, 1600));
    } catch (err) {
      setX402Preview(errText(err));
    }
  };

  const registerBuilderCode = async () => {
    setBuilderResult("Registering with api.base.dev...");
    try {
      const json = await apiJson<{ builderCode: string }>(
        "/api/builder-code",
        postJson({ walletAddress: walletForCode.trim() })
      );
      setActiveBuilderCode(json.builderCode);
      try {
        window.localStorage.setItem("darknav_builder_code", json.builderCode);
      } catch {}
      void runBasketPlan(basketPrompt, budgetUsd, json.builderCode);
      setBuilderResult(JSON.stringify(json, null, 2));
    } catch (err) {
      setBuilderResult(errText(err));
    }
  };

  const verifyAttribution = async (overrideInput?: string) => {
    const target = (overrideInput ?? verifyInput).trim();
    if (!target) {
      setVerifyResult("Paste a Base tx hash or calldata hex first.");
      return;
    }
    setVerifyResult("Verifying ERC-8021 attribution...");
    try {
      const json = await apiJson<Record<string, unknown>>(
        "/api/builder-code/verify",
        postJson({ input: target, network: verifyNetwork })
      );
      const explorer = verifyNetwork === "base-sepolia" ? "sepolia.basescan.org" : "basescan.org";
      const link = json.mode === "onchain-tx" ? `https://${explorer}/tx/${target}\n` : "";
      setVerifyResult(link + JSON.stringify(json, null, 2));
    } catch (err) {
      setVerifyResult(errText(err));
    }
  };

  const copyXText = async () => {
    if (!xPost) return;
    try {
      await navigator.clipboard.writeText(xPost.postText);
      setCopiedX(true);
      setTimeout(() => setCopiedX(false), 1800);
    } catch {
      setNotice("Clipboard blocked by the browser; select the post text and copy manually.");
    }
  };

  return (
    <div className="min-h-screen bg-[#060913] text-slate-100">
      {/* Top Compliance Banner */}
      <div className="border-b border-amber-500/20 bg-amber-950/25 px-4 py-2 text-xs text-amber-200/90">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              <strong>Non-US Jurisdictions Only:</strong> Coinbase B20 tokenized stocks are
              economic exposure certificates (no shareholder/voting rights) and are not
              available to U.S. persons. Research and non-custodial tooling; not financial advice.
            </span>
          </div>
          <button
            onClick={() => setNonUsConfirmed((v) => !v)}
            className={`rounded-full px-3 py-0.5 text-[11px] font-medium transition ${
              nonUsConfirmed
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : "bg-amber-500/20 text-amber-200 border border-amber-400/40 hover:bg-amber-500/30"
            }`}
          >
            {nonUsConfirmed ? "✓ Non-US Eligibility Confirmed" : "Confirm Non-US User"}
          </button>
        </div>
      </div>

      {/* Header */}
      <header className="border-b border-slate-800/80 bg-[#080d1b]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0052FF] text-white shadow-lg shadow-blue-600/25">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold tracking-tight text-white">
                  DarkNAV Agent
                </h1>
                <span className="rounded-full border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-blue-300">
                  Base Stocks Maxxing
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Pre-IPO &amp; Dark-NAV Research, Liquidity Guardrails, x402 API &amp; ERC-8021
                Attribution
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={connectBrowserWallet}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/15 px-3 py-1.5 text-xs font-medium text-blue-200 hover:bg-blue-500/25"
            >
              <Wallet className="h-3.5 w-3.5" />
              {walletAddress
                ? `${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}`
                : "Connect Wallet"}
            </button>
            <button
              onClick={refreshUniverse}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Sync Live Base B20
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 space-y-6">
        {notice && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200"
          >
            <span>{notice}</span>
            <button onClick={() => setNotice(null)} className="font-semibold hover:text-white">
              Dismiss
            </button>
          </div>
        )}
        {items.length === 0 && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            The Coinbase B20 feed did not respond during page load. Press &quot;Sync Live Base B20&quot; to retry.
          </div>
        )}

        {/* KPI Strip */}
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-4">
            <div className="text-xs text-slate-400">Total Live B20 Stocks</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-white">
              {stats.totalTokens}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {stats.dexActiveCount} active DEX pools indexed
            </div>
          </div>

          <div className="rounded-xl border border-blue-500/30 bg-[#0c1324] p-4">
            <div className="text-xs text-blue-300">Pre-IPO Flagships</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-white">
              {stats.preIpoCount}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              ANTc (Anthropic), SPCXc (SpaceX), CBRSc
            </div>
          </div>

          <div className="rounded-xl border border-violet-500/30 bg-[#0c1324] p-4">
            <div className="text-xs text-violet-300">Dark-NAV Equities</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-white">
              {stats.darkNavCount}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Only {stats.chainlinkFeedCount} have Chainlink feeds
            </div>
          </div>

          <div className="rounded-xl border border-emerald-500/30 bg-[#0c1324] p-4">
            <div className="text-xs text-emerald-300">Active B20 Multipliers</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-white">
              {stats.nonOneMultiplierCount}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              ERC-8056 share-adjusted (`balanceOfUI`)
            </div>
          </div>
        </section>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          {[
            { id: "radar", label: "1. Pre-IPO & Dark-NAV Radar", icon: Activity },
            { id: "dossier", label: `2. Agent Dossier (${selectedSymbol})`, icon: FileText },
            { id: "basket", label: "3. Guarded Basket & ERC-8021", icon: Layers },
            { id: "xpost", label: "4. Daily X Content (Build in Public)", icon: Send },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as ActiveTab)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-[#0052FF] text-white shadow-md shadow-blue-600/20"
                    : "border border-slate-800 bg-[#0c1324] text-slate-300 hover:border-slate-700 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: RADAR */}
        {activeTab === "radar" && (
          <section className="space-y-4">
            {spreads && (
              <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-emerald-500/25 bg-[#0c1324] p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                    Top DEX Discounts vs NAV
                  </div>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {spreads.topDiscounts.slice(0, 3).map((d) => (
                      <button
                        key={d.symbol}
                        onClick={() => void loadDossier(d.symbol, true)}
                        className="flex w-full items-center justify-between rounded bg-[#070b16] px-2.5 py-1.5 hover:bg-slate-800/70"
                      >
                        <span className="font-semibold text-white">{d.symbol}</span>
                        <span className="tabular-nums text-emerald-400">
                          {d.spreadVsNavPct}% ({fmtUsd(d.dexPriceUsd)})
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-amber-500/25 bg-[#0c1324] p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                    Top DEX Premiums vs NAV
                  </div>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {spreads.topPremiums.length === 0 ? (
                      <div className="text-[11px] text-slate-500">No active premiums right now.</div>
                    ) : (
                      spreads.topPremiums.slice(0, 3).map((p) => (
                        <button
                          key={p.symbol}
                          onClick={() => void loadDossier(p.symbol, true)}
                          className="flex w-full items-center justify-between rounded bg-[#070b16] px-2.5 py-1.5 hover:bg-slate-800/70"
                        >
                          <span className="font-semibold text-white">{p.symbol}</span>
                          <span className="tabular-nums text-amber-300">
                            +{p.spreadVsNavPct}% ({fmtUsd(p.dexPriceUsd)})
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-violet-500/25 bg-[#0c1324] p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">
                    Most Active Dark-NAV (No Feed)
                  </div>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {spreads.topDarkNavActive.slice(0, 3).map((d) => (
                      <button
                        key={d.symbol}
                        onClick={() => void loadDossier(d.symbol, true)}
                        className="flex w-full items-center justify-between rounded bg-[#070b16] px-2.5 py-1.5 hover:bg-slate-800/70"
                      >
                        <span className="font-semibold text-white">{d.symbol}</span>
                        <span className="tabular-nums text-violet-300">
                          {fmtUsd(d.dexPriceUsd)} • {fmtCompact(d.dexVolume24hUsd)} vol
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {sectors.length > 0 && (
              <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-4">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-300">
                    Onchain Sector Comp Benchmarks (Liquidity-Weighted 24h)
                  </div>
                  <span className="text-[11px] text-slate-400">
                    Used to anchor {stats.darkNavCount} Dark-NAV stocks
                  </span>
                </div>
                <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {sectors.slice(0, 4).map((sec) => (
                    <div
                      key={sec.sector}
                      className="rounded-lg border border-slate-800 bg-[#070b16] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-semibold text-white">{sec.sector}</span>
                        {sec.weightedChange24hPct !== null && (
                          <span
                            className={`tabular-nums text-[11px] font-semibold ${
                              sec.weightedChange24hPct >= 0
                                ? "text-emerald-400"
                                : "text-rose-400"
                            }`}
                          >
                            {sec.weightedChange24hPct >= 0 ? "+" : ""}
                            {sec.weightedChange24hPct}%
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        {sec.tokenCount} stocks • {fmtCompact(sec.totalVolume24hUsd)} 24h vol
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {sec.topTickers.slice(0, 3).map((sym) => (
                          <button
                            key={sym}
                            onClick={() => void loadDossier(sym, true)}
                            className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-blue-300 hover:bg-[#0052FF] hover:text-white"
                          >
                            {sym}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["ALL", "All B20"],
                    ["PRE_IPO", "Pre-IPO"],
                    ["NEW_MINTS", "Recent Mints"],
                    ["DARK_NAV", "Dark-NAV (No Feed)"],
                    ["NAV_ANCHORED", "Chainlink NAV"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setCategoryFilter(key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      categoryFilter === key
                        ? "bg-slate-100 text-slate-900"
                        : "border border-slate-800 bg-[#0c1324] text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ticker, company, sector..."
                  className="w-full rounded-lg border border-slate-800 bg-[#0c1324] py-2 pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-[#0052FF] focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0c1324]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-900/60 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Asset</th>
                    <th className="px-4 py-3">Class</th>
                    <th className="px-4 py-3 text-right">DEX Spot</th>
                    <th className="px-4 py-3 text-right">ADGM NAV</th>
                    <th className="px-4 py-3 text-right">Spread</th>
                    <th className="px-4 py-3 text-right">Pool Depth / Safe Max</th>
                    <th className="px-4 py-3 text-right">24h Vol</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {visibleItems.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        No stocks match this filter.
                      </td>
                    </tr>
                  )}
                  {visibleItems.map((s) => (
                    <tr
                      key={s.contractAddress}
                      className="transition hover:bg-slate-800/35"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-white">{s.symbol}</span>
                          {s.firstMintDate && categoryFilter === "NEW_MINTS" && (
                            <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[9px] text-blue-300">
                              {s.firstMintDate.slice(0, 10)}
                            </span>
                          )}
                        </div>
                        <div className="max-w-[200px] truncate text-[11px] text-slate-400">
                          {s.name}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            s.category === "PRE_IPO"
                              ? "bg-blue-500/20 text-blue-300 border border-blue-500/40"
                              : s.category === "NAV_ANCHORED"
                              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                              : "bg-violet-500/15 text-violet-300 border border-violet-500/30"
                          }`}
                        >
                          {s.category === "PRE_IPO"
                            ? "PRE-IPO"
                            : s.category === "NAV_ANCHORED"
                            ? "NAV FEED"
                            : "DARK-NAV"}
                        </span>
                        {Math.abs(s.multiplier - 1) > 1e-6 && (
                          <span className="ml-1.5 text-[10px] text-amber-300">
                            {s.multiplier.toFixed(2)}x
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-white">
                        {fmtUsd(s.dexPriceUsd)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                        {fmtUsd(s.navPrice)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {s.spreadVsNavPct === null ? (
                          <span className="text-slate-500">—</span>
                        ) : (
                          <span
                            className={
                              s.spreadVsNavPct < 0 ? "text-emerald-400" : "text-amber-300"
                            }
                          >
                            {s.spreadVsNavPct >= 0 ? "+" : ""}
                            {s.spreadVsNavPct}%
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <div className="text-slate-200">{fmtCompact(s.dexLiquidityUsd)}</div>
                        <div className="text-[10px] text-slate-400">
                          {s.liquidityTier === "ILLIQUID"
                            ? "ABSTAIN"
                            : `Safe ≤ ${fmtCompact(s.maxSafeTradeUsd)}`}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                        {fmtCompact(s.dexVolume24hUsd)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => void loadDossier(s.symbol, true)}
                          className="rounded-md bg-[#0052FF]/20 px-2.5 py-1 text-[11px] font-medium text-blue-300 hover:bg-[#0052FF] hover:text-white transition"
                        >
                          Research
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>
                Showing {visibleItems.length} of {filteredItems.length} stocks
              </span>
              {filteredItems.length > 120 && (
                <button onClick={() => setShowAllRows((v) => !v)} className="text-blue-300 hover:underline">
                  {showAllRows ? "Show top 120" : "Show all"}
                </button>
              )}
            </div>
          </section>
        )}

        {/* TAB 2: RESEARCH DOSSIER */}
        {activeTab === "dossier" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {["ANTc", "SPCXc", "CBRSc", "NVDAc", "CRCLc", "MSTRc", "SNDKc"].map((sym) => (
                <button
                  key={sym}
                  onClick={() => void loadDossier(sym, true)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    selectedSymbol === sym
                      ? "bg-[#0052FF] text-white"
                      : "border border-slate-800 bg-[#0c1324] text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {sym}
                </button>
              ))}
            </div>

            {dossierError && !loadingDossier ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-8 text-center text-sm text-rose-200">
                Could not load {selectedSymbol}: {dossierError}
                <button
                  onClick={() => void loadDossier(selectedSymbol)}
                  className="ml-3 rounded border border-rose-400/50 px-3 py-1 text-xs hover:bg-rose-500/20"
                >
                  Retry
                </button>
              </div>
            ) : loadingDossier || !dossier ? (
              <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-8 text-center text-sm text-slate-400">
                Running autonomous research &amp; SEC EDGAR / Base RPC verification for{" "}
                {selectedSymbol}...
              </div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-3">
                <div className="space-y-4 lg:col-span-2">
                  <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-xl font-bold text-white">
                            {dossier.stock.symbol} — {dossier.stock.name}
                          </h2>
                        </div>
                        <p className="mt-1 text-sm text-slate-300">{dossier.headline}</p>
                        <p className="mt-1 text-[11px]">
                          <ExtLink href={`https://basescan.org/token/${dossier.stock.contractAddress}`}>
                            Token on Basescan
                          </ExtLink>
                          {dossier.stock.dexPairUrl && (
                            <span className="ml-3">
                              <ExtLink href={dossier.stock.dexPairUrl}>DEX pool</ExtLink>
                            </span>
                          )}
                        </p>
                      </div>
                      <span
                        className={`rounded-full border px-3 py-1 text-xs font-semibold ${verdictStyle(
                          dossier.verdict
                        )}`}
                      >
                        {dossier.verdict} ({dossier.confidenceScore}%)
                      </span>
                    </div>

                    <div className="mt-4 whitespace-pre-line rounded-lg border border-slate-800/80 bg-[#070b16] p-4 text-xs leading-relaxed text-slate-200">
                      {dossier.agentNarrative}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>
                        Thesis Hash:{" "}
                        <code className="text-blue-300">{dossier.thesisHash.slice(0, 18)}...</code>
                      </span>
                      <span>
                        Synthesis:{" "}
                        {dossier.llmEnhanced ? "LLM + Deterministic" : "100% Deterministic ($0)"}
                      </span>
                    </div>
                  </div>

                  {/* Catalysts */}
                  <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-5">
                    <h3 className="text-sm font-semibold text-white">
                      Verified Catalysts &amp; Official Filings
                    </h3>
                    <div className="mt-3 space-y-2.5">
                      {dossier.catalysts.map((c, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-slate-800/80 bg-[#070b16] p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-blue-300">
                              {c.source}
                              {c.timestamp ? ` • ${c.timestamp.slice(0, 10)}` : ""}
                            </span>
                            {c.url && (
                              <a
                                href={c.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
                              >
                                Verify <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                          <div className="mt-1 text-xs font-medium text-white">{c.title}</div>
                          <p className="mt-1 text-[11px] text-slate-400">{c.summary}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right Rail: Guardrails + Comp Peers + x402 */}
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                      Execution Guardrails
                    </div>
                    <dl className="mt-3 space-y-2 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-slate-400">Max Safe Order (1.5% depth)</dt>
                        <dd className="font-semibold tabular-nums text-white">
                          {fmtUsd(dossier.guardrails.maxSafeOrderUsd, 0)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-400">B20 Multiplier</dt>
                        <dd className="tabular-nums text-slate-200">
                          {dossier.stock.multiplier}x
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-400">NAV Age</dt>
                        <dd className="tabular-nums text-slate-200">
                          {dossier.guardrails.navStaleHours !== null
                            ? `${dossier.guardrails.navStaleHours}h`
                            : "No NAV feed"}
                        </dd>
                      </div>
                    </dl>
                    {dossier.guardrails.warnings.length > 0 && (
                      <div className="mt-3 space-y-1.5">
                        {dossier.guardrails.warnings.map((w, i) => (
                          <div
                            key={i}
                            className="flex items-start gap-1.5 rounded-md bg-amber-500/10 p-2 text-[11px] text-amber-200"
                          >
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {simGuardrail && (
                      <div className="mt-4 space-y-2 border-t border-slate-800 pt-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-200">
                            Order-Size Guardrail Simulator
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                              simGuardrail.decision === "PASS"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : simGuardrail.decision === "CAPPED"
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}
                          >
                            {simGuardrail.decision}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min={100}
                            max={25000}
                            step={100}
                            value={simOrderUsd}
                            onChange={(e) => setSimOrderUsd(Number(e.target.value))}
                            className="w-full accent-[#0052FF]"
                          />
                          <span className="w-16 text-right text-xs tabular-nums text-white">
                            ${simOrderUsd.toLocaleString("en-US")}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 rounded bg-[#070b16] p-2 text-[11px] tabular-nums">
                          <div>
                            <div className="text-slate-400">Unguarded Slippage</div>
                            <div className="font-semibold text-rose-300">
                              ~{simGuardrail.rawImpactPct}%
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">
                              Guarded ({fmtUsd(simGuardrail.approvedUsd, 0)})
                            </div>
                            <div className="font-semibold text-emerald-300">
                              ~{simGuardrail.guardedImpactPct}%
                            </div>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-400">{simGuardrail.reasons[0]}</p>
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white">
                        Comp-Basket Valuation Anchor
                      </h3>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                          dossier.compAnchor.relativeSignal === "LAGGING_PEERS"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : dossier.compAnchor.relativeSignal === "OUTPERFORMING_PEERS"
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {dossier.compAnchor.relativeSignal}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {dossier.compAnchor.impliedFairValueNote}
                    </p>
                    {dossier.compAnchor.impliedFairValueBand && (
                      <div className="mt-2 flex items-center justify-between rounded bg-[#070b16] px-3 py-1.5 text-[11px] tabular-nums">
                        <span className="text-slate-400">Peer-Implied Band</span>
                        <span className="font-semibold text-blue-300">
                          ${dossier.compAnchor.impliedFairValueBand.lowUsd.toFixed(2)} – $
                          {dossier.compAnchor.impliedFairValueBand.highUsd.toFixed(2)}
                        </span>
                      </div>
                    )}
                    <div className="mt-3 space-y-1.5">
                      {dossier.compAnchor.peers.map((p) => (
                        <div
                          key={p.symbol}
                          className="flex items-center justify-between rounded-md bg-[#070b16] px-3 py-1.5 text-xs"
                        >
                          <span className="font-medium text-white">
                            {p.symbol}{" "}
                            {p.weightPct > 0 && (
                              <span className="text-[10px] text-slate-500">
                                ({p.weightPct}% wt)
                              </span>
                            )}
                          </span>
                          <span className="tabular-nums text-slate-300">
                            {fmtUsd(p.priceUsd)}{" "}
                            {p.change24hPct !== null && (
                              <span
                                className={
                                  p.change24hPct >= 0 ? "text-emerald-400" : "text-rose-400"
                                }
                              >
                                ({p.change24hPct >= 0 ? "+" : ""}
                                {p.change24hPct}%)
                              </span>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white">x402 Agent API</h3>
                      <span className="rounded bg-blue-500/15 px-2 py-0.5 text-[10px] font-medium text-blue-300">
                        $0.01 USDC
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Other Base agents pay via HTTP 402 to consume this Pre-IPO/Dark-NAV feed.
                    </p>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        onClick={() => void testX402("strict")}
                        className="rounded-lg border border-amber-500/40 bg-amber-500/15 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
                      >
                        1. Trigger 402
                      </button>
                      <button
                        onClick={() => void testX402("preview")}
                        className="rounded-lg border border-blue-500/40 bg-blue-500/15 py-1.5 text-[11px] font-medium text-blue-200 hover:bg-blue-500/25"
                      >
                        2. Preview Payload
                      </button>
                    </div>
                    <button
                      onClick={() => void testX402("catalog")}
                      className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900/70 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      Inspect /api/x402/catalog
                    </button>
                    {x402Preview && (
                      <pre className="mt-2 max-h-40 overflow-auto rounded bg-[#070b16] p-2 text-[10px] text-slate-300">
                        {x402Preview}
                      </pre>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white">Onchain Thesis Commit</h3>
                      <select
                        value={oracleNetwork}
                        onChange={(e) =>
                          setOracleNetwork(e.target.value as "base" | "base-sepolia")
                        }
                        className="rounded border border-slate-700 bg-[#070b16] px-2 py-0.5 text-[11px] text-white"
                      >
                        <option value="base">Base Mainnet</option>
                        <option value="base-sepolia">Base Sepolia</option>
                      </select>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Commit this research hash onchain via `DarkNavOracleLog.sol` with your
                      ERC-8021 Builder Code attached.
                    </p>
                    <input
                      value={oracleContract}
                      onChange={(e) => setOracleContract(e.target.value)}
                      placeholder={`DarkNavOracleLog 0x... (${oracleNetwork})`}
                      className="w-full rounded-lg border border-slate-800 bg-[#070b16] px-3 py-1.5 text-xs text-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={commitThesisOnchain}
                        className="rounded-lg bg-[#0052FF] py-1.5 text-xs font-medium text-white hover:bg-blue-600"
                      >
                        {walletAddress ? "Commit Thesis" : "Connect Wallet"}
                      </button>
                      <button
                        onClick={loadAttestations}
                        className="rounded-lg border border-slate-700 bg-slate-900 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                      >
                        Load Signals
                      </button>
                    </div>
                    {commitStatus && (
                      <div className="break-all rounded bg-[#070b16] p-2 text-[11px] text-slate-300">
                        <Linkified text={commitStatus} />
                      </div>
                    )}
                    {/^0x[a-fA-F0-9]{40}$/.test(oracleContract.trim()) && (
                      <p className="text-[11px]">
                        <ExtLink
                          href={`https://${oracleNetwork === "base-sepolia" ? "sepolia." : ""}basescan.org/address/${oracleContract.trim()}`}
                        >
                          Oracle contract on Basescan
                        </ExtLink>
                      </p>
                    )}
                    {attestations.length > 0 && (
                      <div className="space-y-1.5">
                        {attestations.slice(0, 4).map((a) => (
                          <div
                            key={a.signalId}
                            className="flex items-center justify-between rounded bg-[#070b16] px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="font-semibold text-white">
                              #{a.signalId} {a.symbol}
                            </span>
                            <span className="text-blue-300">{a.verdict}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 3: GUARDED BASKET & ERC-8021 */}
        {activeTab === "basket" && (
          <section className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0c1324] p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-blue-400" />
                  <h2 className="text-sm font-semibold text-white">
                    Natural-Language Guarded Basket Planner
                  </h2>
                </div>
                {portfolio && (
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] tabular-nums text-emerald-300">
                    Wallet: ${portfolio.usdcBalance.toFixed(2)} USDC • {portfolio.holdings.length} B20 held
                  </span>
                )}
              </div>

              {portfolio && portfolio.holdings.length > 0 && (
                <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-800 bg-[#070b16] p-2.5 text-[11px]">
                  {portfolio.holdings.map((h) => (
                    <span
                      key={h.symbol}
                      className="rounded bg-slate-800 px-2 py-0.5 text-slate-200 tabular-nums"
                    >
                      {h.symbol}: {h.shareEquivalentBalance} sh (~${h.estimatedValueUsd})
                    </span>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                <textarea
                  rows={2}
                  value={basketPrompt}
                  onChange={(e) => setBasketPrompt(e.target.value)}
                  className="w-full rounded-lg border border-slate-800 bg-[#070b16] p-3 text-xs text-white focus:border-[#0052FF] focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-xs text-slate-400">
                    Budget (USDC):
                    <input
                      type="number"
                      min={10}
                      max={100000}
                      value={budgetUsd}
                      onChange={(e) => setBudgetUsd(Number(e.target.value))}
                      className="ml-2 w-24 rounded border border-slate-800 bg-[#070b16] px-2 py-1 text-xs text-white"
                    />
                  </label>
                  <button
                    onClick={() => void runBasketPlan(basketPrompt, budgetUsd)}
                    disabled={planningBasket}
                    className="rounded-lg bg-[#0052FF] px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-600 disabled:opacity-50"
                  >
                    {planningBasket ? "Computing..." : "Plan Guarded Basket"}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    "Build a $150 Pre-IPO AI basket with safety guardrails",
                    "Allocate $200 to ANTc SPCXc and NVDAc",
                    "Build a $100 Dark-NAV momentum basket",
                  ].map((ex) => (
                    <button
                      key={ex}
                      onClick={() => {
                        const budget = Number(/\$(\d+)/.exec(ex)?.[1] ?? budgetUsd);
                        setBasketPrompt(ex);
                        setBudgetUsd(budget);
                        void runBasketPlan(ex, budget);
                      }}
                      className="rounded border border-slate-800 bg-[#070b16] px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-700"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>

              {basketPlan && (
                <div className="space-y-3 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white">{basketPlan.strategyName}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-emerald-300 tabular-nums">
                        Executable: {fmtUsd(basketPlan.totalExecutableUsd)}
                      </span>
                      {basketPlan.legs.length > 0 && (
                        <button
                          onClick={() => void quoteAllSafeLegs()}
                          className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25"
                        >
                          Quote All Safe Legs
                        </button>
                      )}
                    </div>
                  </div>

                  {batchQuotes.length > 0 && (
                    <div className="rounded-lg border border-blue-500/30 bg-blue-950/20 p-2.5 text-[11px] text-blue-200">
                      <div className="font-semibold">
                        Batch Ready ({batchQuotes.length} legs • Est. Total Gas $
                        {batchQuotes.reduce((s, q) => s + q.estimatedGasUsd, 0).toFixed(4)})
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {batchQuotes.map((q) => (
                          <button
                            key={q.symbol}
                            onClick={() => setSwapQuote(q)}
                            className="rounded bg-[#070b16] px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-800"
                          >
                            {q.amountInUsdc} USDC → {q.expectedOutFormatted} {q.symbol}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {basketPlan.legs.map((leg) => (
                    <div
                      key={leg.symbol}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#070b16] px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-white">{leg.symbol}</span>{" "}
                        <span className="text-slate-400">({leg.weightPct}%)</span>
                        <div className="text-[11px] text-slate-400">
                          {leg.primaryDex?.toUpperCase()} • Depth {fmtCompact(leg.liquidityUsd)}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-semibold text-emerald-300">
                          {fmtUsd(leg.amountUsd)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {leg.safeWithinDepth ? "✓ Within 1.5% depth" : "Capped by depth"}
                        </div>
                        <button
                          onClick={() => void previewLegSwap(leg.symbol, leg.amountUsd)}
                          className="mt-1 rounded border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[10px] text-blue-200 hover:bg-blue-500/25"
                        >
                          Quote Swap
                        </button>
                      </div>
                    </div>
                  ))}

                  {swapStatus && (
                    <div className="rounded bg-[#070b16] p-2.5 text-xs text-slate-300">
                      <Linkified text={swapStatus} />
                    </div>
                  )}

                  {swapQuote && (
                    <div className="space-y-1.5 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs">
                      <div className="flex justify-between font-semibold text-emerald-300">
                        <span>
                          Live KyberSwap Quote: {swapQuote.amountInUsdc} USDC →{" "}
                          {swapQuote.expectedOutFormatted} {swapQuote.symbol}
                        </span>
                        <span>Gas ~${swapQuote.estimatedGasUsd}</span>
                      </div>
                      <div className="text-[11px] text-slate-300">
                        Router:{" "}
                        <ExtLink href={`https://basescan.org/address/${swapQuote.routerAddress}`}>
                          {swapQuote.routerAddress}
                        </ExtLink>{" "}
                        • Token:{" "}
                        <ExtLink href={`https://basescan.org/token/${swapQuote.tokenOut}`}>
                          {swapQuote.symbol}
                        </ExtLink>{" "}
                        • Output ~${swapQuote.expectedOutUsd}
                      </div>
                      <div className="break-all text-[10px] text-slate-400">
                        {swapQuote.executable
                          ? `Calldata + ERC-8021 (${swapQuote.builderCode}): ${swapQuote.calldataWithBuilderCode.slice(0, 96)}...`
                          : "Read-only quote. Connect a wallet and confirm non-US eligibility to build executable calldata."}
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          onClick={() => void approveAndSwapOnBase("approve")}
                          className="rounded border border-slate-700 bg-slate-900 px-3 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                        >
                          1. Approve {swapQuote.amountInUsdc} USDC
                        </button>
                        <button
                          onClick={() => void approveAndSwapOnBase("swap")}
                          className="rounded bg-[#0052FF] px-3 py-1 text-[11px] font-medium text-white hover:bg-blue-600"
                        >
                          2. Execute Swap on Base (ERC-8021)
                        </button>
                      </div>
                    </div>
                  )}

                  {basketPlan.blockedLegs.map((blk) => (
                    <div
                      key={blk.symbol}
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
                    >
                      <strong>{blk.symbol} BLOCKED:</strong> {blk.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ERC-8021 Builder Code Panel */}
            <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0c1324] p-5">
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-white">
                  Base Builder Code (ERC-8021 Attribution)
                </h2>
              </div>

              {basketPlan && (
                <div className="space-y-2 rounded-lg border border-slate-800 bg-[#070b16] p-3 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Active Builder Code</span>
                    <code className="text-blue-300">{basketPlan.builderCode}</code>
                  </div>
                  <div className="text-slate-400">ERC-8021 Calldata Suffix:</div>
                  <code className="block break-all rounded bg-slate-900 p-2 text-[11px] text-emerald-300">
                    {basketPlan.builderCodeSuffixHex}
                  </code>
                  <p className="text-[11px] text-slate-400">
                    {basketPlan.calldataPreview.note}
                  </p>
                </div>
              )}

              <div className="space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center gap-2 text-xs font-medium text-white">
                  <Wallet className="h-3.5 w-3.5 text-blue-400" />
                  Register Your Own Agent Wallet on Base.dev (Free)
                </div>
                <div className="flex gap-2">
                  <input
                    value={walletForCode}
                    onChange={(e) => setWalletForCode(e.target.value)}
                    placeholder="0x... your agent wallet address"
                    className="flex-1 rounded-lg border border-slate-800 bg-[#070b16] px-3 py-1.5 text-xs text-white"
                  />
                  <button
                    onClick={registerBuilderCode}
                    className="rounded-lg border border-blue-500/40 bg-blue-500/15 px-3 py-1.5 text-xs font-medium text-blue-200 hover:bg-blue-500/25"
                  >
                    Register
                  </button>
                </div>
                {builderResult && (
                  <pre className="overflow-auto rounded bg-[#070b16] p-2 text-[11px] text-slate-300">
                    {builderResult}
                  </pre>
                )}
              </div>

              <div className="space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between text-xs font-medium text-white">
                  <span>Verify ERC-8021 Tx Hash or Calldata</span>
                  {basketPlan && (
                    <button
                      onClick={() => {
                        const sample = `0xdeadbeef${basketPlan.builderCodeSuffixHex.slice(2)}`;
                        setVerifyInput(sample);
                        void verifyAttribution(sample);
                      }}
                      className="text-[11px] text-blue-300 hover:underline"
                    >
                      Test Active Suffix
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <select
                    value={verifyNetwork}
                    onChange={(e) =>
                      setVerifyNetwork(e.target.value as "base" | "base-sepolia")
                    }
                    className="rounded-lg border border-slate-800 bg-[#070b16] px-2 py-1.5 text-xs text-white"
                  >
                    <option value="base">Base</option>
                    <option value="base-sepolia">Base Sepolia</option>
                  </select>
                  <input
                    value={verifyInput}
                    onChange={(e) => setVerifyInput(e.target.value)}
                    placeholder="0x... tx hash or calldata hex"
                    className="flex-1 rounded-lg border border-slate-800 bg-[#070b16] px-3 py-1.5 text-xs text-white"
                  />
                  <button
                    onClick={() => void verifyAttribution()}
                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
                  >
                    Verify
                  </button>
                </div>
                {verifyResult && (
                  <pre className="max-h-40 overflow-auto rounded bg-[#070b16] p-2 text-[11px] text-slate-300">
                    <Linkified text={verifyResult} />
                  </pre>
                )}
              </div>
            </div>
          </section>
        )}

        {/* TAB 4: X CONTENT GENERATOR */}
        {activeTab === "xpost" && (
          <section className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Daily Build-in-Public X Post Generator (\$6,000 Award)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Auto-fills today&apos;s live Base `ANTc` / `SPCXc` / `CBRSc` metrics and
                    tags `@buildonbase`.
                  </p>
                </div>
                <select
                  value={xDay}
                  onChange={(e) => void loadXPost(Number(e.target.value))}
                  className="rounded-lg border border-slate-700 bg-[#070b16] px-3 py-1.5 text-xs text-white"
                >
                  {Array.from({ length: 14 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      Day {d} / 14
                    </option>
                  ))}
                </select>
              </div>

              {xPost && (
                <div className="mt-4 space-y-3">
                  <div className="text-xs font-medium text-blue-300">{xPost.theme}</div>
                  <pre className="whitespace-pre-wrap rounded-lg border border-slate-800 bg-[#070b16] p-4 font-sans text-xs leading-relaxed text-slate-100">
                    {xPost.postText}
                  </pre>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      {xPost.characterCount} characters
                      {xPost.characterCount > 280 && " (over 280: needs X Premium or a 2-post thread)"}
                    </span>
                    <div className="flex gap-2">
                      <button
                        onClick={copyXText}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                      >
                        {copiedX ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                            Copied!
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy Post
                          </>
                        )}
                      </button>
                      <a
                        href={`https://x.com/intent/tweet?text=${encodeURIComponent(
                          xPost.postText
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0052FF] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-600"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Post on X
                      </a>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-5 text-xs space-y-3">
              <h3 className="font-semibold text-white">Build-in-Public Checklist</h3>
              <ul className="space-y-2 text-slate-300">
                <li>1. Post 1 short update daily on X tagging `@buildonbase`.</li>
                <li>2. Attach a 20-second screen recording or terminal screenshot.</li>
                <li>3. Register your Builder Code and include it in your submission form.</li>
                <li>4. Record a 2-minute Loom demo before Dec 12, 11:59 PM UTC.</li>
              </ul>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
