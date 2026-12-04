// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title DarkNavOracleLog
 * @notice Minimal Base Sepolia / Base Mainnet attestation log for DarkNAV Agent.
 *         Stores verifiable research thesis hashes, spread snapshots, and liquidity verdicts
 *         before any guarded execution, preserving an immutable audit trail onchain.
 */
contract DarkNavOracleLog {
    enum Verdict {
        DISCOUNT_OPPORTUNITY,
        FAIR_VALUE,
        PREMIUM_CAUTION,
        ILLIQUID_ABSTAIN,
        DARK_NAV_WATCH
    }

    struct SignalRecord {
        address agent;
        address b20Token;
        string symbol;
        int256 spreadVsNavBps;
        uint256 dexPriceUsd6;
        uint256 liquidityUsd;
        Verdict verdict;
        bytes32 thesisHash;
        uint64 timestamp;
    }

    address public owner;
    mapping(address => bool) public authorizedAgents;
    SignalRecord[] public signals;

    event AgentAuthorized(address indexed agent, bool allowed);
    event ThesisCommitted(
        uint256 indexed signalId,
        address indexed agent,
        address indexed b20Token,
        string symbol,
        int256 spreadVsNavBps,
        Verdict verdict,
        bytes32 thesisHash
    );

    error NotAuthorized();
    error InvalidToken();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotAuthorized();
        _;
    }

    modifier onlyAuthorized() {
        if (msg.sender != owner && !authorizedAgents[msg.sender]) revert NotAuthorized();
        _;
    }

    constructor(address initialAgent) {
        owner = msg.sender;
        if (initialAgent != address(0)) {
            authorizedAgents[initialAgent] = true;
            emit AgentAuthorized(initialAgent, true);
        }
    }

    function setAgent(address agent, bool allowed) external onlyOwner {
        authorizedAgents[agent] = allowed;
        emit AgentAuthorized(agent, allowed);
    }

    function commitThesis(
        address b20Token,
        string calldata symbol,
        int256 spreadVsNavBps,
        uint256 dexPriceUsd6,
        uint256 liquidityUsd,
        Verdict verdict,
        bytes32 thesisHash
    ) external onlyAuthorized returns (uint256 signalId) {
        if (b20Token == address(0)) revert InvalidToken();

        signalId = signals.length;
        signals.push(
            SignalRecord({
                agent: msg.sender,
                b20Token: b20Token,
                symbol: symbol,
                spreadVsNavBps: spreadVsNavBps,
                dexPriceUsd6: dexPriceUsd6,
                liquidityUsd: liquidityUsd,
                verdict: verdict,
                thesisHash: thesisHash,
                timestamp: uint64(block.timestamp)
            })
        );

        emit ThesisCommitted(
            signalId,
            msg.sender,
            b20Token,
            symbol,
            spreadVsNavBps,
            verdict,
            thesisHash
        );
    }

    function signalCount() external view returns (uint256) {
        return signals.length;
    }
}
