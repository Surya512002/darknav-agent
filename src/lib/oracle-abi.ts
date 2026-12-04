import { parseAbi } from "viem";

export const DARKNAV_ORACLE_LOG_ABI = parseAbi([
  "function commitThesis(address b20Token, string symbol, int256 spreadVsNavBps, uint256 dexPriceUsd6, uint256 liquidityUsd, uint8 verdict, bytes32 thesisHash) returns (uint256)",
  "function signalCount() view returns (uint256)",
  "function signals(uint256 index) view returns (address agent, address b20Token, string symbol, int256 spreadVsNavBps, uint256 dexPriceUsd6, uint256 liquidityUsd, uint8 verdict, bytes32 thesisHash, uint64 timestamp)",
]);

export const VERDICT_INDEX: Record<string, number> = {
  DISCOUNT_OPPORTUNITY: 0,
  FAIR_VALUE: 1,
  PREMIUM_CAUTION: 2,
  ILLIQUID_ABSTAIN: 3,
  DARK_NAV_WATCH: 4,
};

export const INDEX_TO_VERDICT: Record<number, string> = {
  0: "DISCOUNT_OPPORTUNITY",
  1: "FAIR_VALUE",
  2: "PREMIUM_CAUTION",
  3: "ILLIQUID_ABSTAIN",
  4: "DARK_NAV_WATCH",
};
