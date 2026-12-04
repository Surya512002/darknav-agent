// Compiles DarkNavOracleLog.sol and (with --broadcast) deploys it to Base.
//   npm run deploy:oracle                 -> compile + cost estimate, sends nothing
//   npm run deploy:oracle -- --broadcast  -> deploys with DEPLOYER_PRIVATE_KEY (or AGENT_PRIVATE_KEY)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  createPublicClient,
  createWalletClient,
  encodeDeployData,
  formatEther,
  http,
  isAddress,
  type Abi,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base, baseSepolia } from "viem/chains";
import { encodeBuilderCodeSuffix, getConfiguredBuilderCode } from "../src/lib/builder-code";

const solc = createRequire(import.meta.url)("solc");
const SOURCE = "contracts/DarkNavOracleLog.sol";

async function main() {
  const input = {
    language: "Solidity",
    sources: { [SOURCE]: { content: readFileSync(SOURCE, "utf8") } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors ?? []).filter((e: { severity: string }) => e.severity === "error");
  if (errors.length) throw new Error(errors.map((e: { formattedMessage: string }) => e.formattedMessage).join("\n"));
  const contract = output.contracts[SOURCE].DarkNavOracleLog;
  const abi = contract.abi as Abi;
  const bytecode = `0x${contract.evm.bytecode.object}` as const;

  mkdirSync("artifacts", { recursive: true });
  writeFileSync("artifacts/DarkNavOracleLog.standard-input.json", JSON.stringify(input, null, 2));
  console.log(`Compiled with solc ${solc.version()} (optimizer 200, cancun).`);
  console.log("Basescan verification input: artifacts/DarkNavOracleLog.standard-input.json");

  const agent = process.env.AGENT_WALLET_ADDRESS?.trim() ?? "";
  if (!isAddress(agent)) throw new Error("Set AGENT_WALLET_ADDRESS (becomes initialAgent).");

  const useSepolia = process.env.BASE_NETWORK === "base-sepolia";
  const chain = useSepolia ? baseSepolia : base;
  const rpc = useSepolia
    ? process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org"
    : process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org";
  const client = createPublicClient({ chain, transport: http(rpc) });
  const data = encodeDeployData({ abi, bytecode, args: [agent] });

  const [gas, gasPrice] = await Promise.all([
    client.estimateGas({ account: agent, data }),
    client.getGasPrice(),
  ]);
  console.log(`${chain.name}: ~${gas} gas, ~${formatEther(gas * gasPrice)} ETH (plus L1 data fee).`);

  if (!process.argv.includes("--broadcast")) {
    console.log("Dry run only. Re-run with -- --broadcast to deploy.");
    return;
  }

  const key = (process.env.DEPLOYER_PRIVATE_KEY || process.env.AGENT_PRIVATE_KEY || "").trim();
  if (!/^(0x)?[a-fA-F0-9]{64}$/.test(key)) {
    throw new Error("Set DEPLOYER_PRIVATE_KEY or AGENT_PRIVATE_KEY in .env.local (burner wallet only).");
  }
  const account = privateKeyToAccount(`0x${key.replace(/^0x/, "")}`);
  const wallet = createWalletClient({ account, chain, transport: http(rpc) });
  const hash = await wallet.deployContract({
    abi,
    bytecode,
    args: [agent],
    dataSuffix: encodeBuilderCodeSuffix(getConfiguredBuilderCode()),
  });
  console.log(`Deploy tx: ${chain.blockExplorers.default.url}/tx/${hash}`);
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" || !receipt.contractAddress) throw new Error("Deployment reverted.");
  console.log(`DARKNAV_ORACLE_LOG_ADDRESS=${receipt.contractAddress}`);
  console.log(`Owner: ${account.address} | initialAgent: ${agent}`);
}

main().catch((err) => {
  // First line only: library errors can echo request details.
  console.error("[deploy-oracle]", err instanceof Error ? err.message.split("\n")[0] : err);
  process.exit(1);
});
