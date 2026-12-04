import DarkNavTerminal from "@/components/DarkNavTerminal";
import { getConfiguredBuilderCode } from "@/lib/builder-code";
import { getEnrichedUniverse } from "@/lib/universe";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { items, stats } = await getEnrichedUniverse().catch(() => ({
    items: [],
    stats: {
      totalTokens: 0,
      preIpoCount: 0,
      navAnchoredCount: 0,
      darkNavCount: 0,
      nonOneMultiplierCount: 0,
      chainlinkFeedCount: 0,
      dexActiveCount: 0,
      updatedAt: new Date().toISOString(),
    },
  }));

  const initialOracleAddress = process.env.DARKNAV_ORACLE_LOG_ADDRESS?.trim() || "";
  const initialOracleNetwork =
    process.env.NEXT_PUBLIC_ORACLE_NETWORK === "base-sepolia" ? "base-sepolia" : "base";

  return (
    <DarkNavTerminal
      initialItems={items}
      initialStats={stats}
      initialOracleAddress={initialOracleAddress}
      initialOracleNetwork={initialOracleNetwork}
      initialBuilderCode={getConfiguredBuilderCode()}
    />
  );
}
