// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./MerkleTreeWithHistory.sol";

/// @notice Escrow release contract: recipient locked at deposit, proof authorizes release only.
contract ZKEscrowRelease is MerkleTreeWithHistory {
    struct DepositRecord {
        address recipient;
        uint256 amount;
        bool spent;
    }

    event Deposited(bytes32 indexed commitment, address indexed recipient, uint256 amount);
    event Finalized(bytes32 indexed nullifierHash, address indexed recipient, uint256 amount);
    event MerkleRootUpdated(bytes32 indexed root, uint32 leafIndex);
    event FinalizeAuthorityUpdated(address indexed finalizeAuthority);

    address public owner;
    address public finalizeAuthority;
    uint256 public expectedDomain;
    uint256 public expectedAppId;
    uint256 public expectedChainId;
    bytes32 public constant FINALIZE_AUTH_DOMAIN = keccak256("ZKESCROW_FINALIZE_AUTH");

    mapping(bytes32 => DepositRecord) public deposits;
    mapping(bytes32 => bool) public nullifierUsed;

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    constructor(
        address finalizeAuthority_,
        uint256 domain,
        uint256 appId,
        uint256 chainId,
        IHasher hasher
    ) MerkleTreeWithHistory(20, hasher) {
        require(finalizeAuthority_ != address(0), "finalize authority required");
        owner = msg.sender;
        finalizeAuthority = finalizeAuthority_;
        expectedDomain = domain;
        expectedAppId = appId;
        expectedChainId = chainId;
    }

    function setFinalizeAuthority(address finalizeAuthority_) external onlyOwner {
        require(finalizeAuthority_ != address(0), "finalize authority required");
        finalizeAuthority = finalizeAuthority_;
        emit FinalizeAuthorityUpdated(finalizeAuthority_);
    }

    function deposit(bytes32 commitment, address recipient) external payable {
        require(msg.value > 0, "amount required");
        require(recipient != address(0), "recipient required");
        require(deposits[commitment].recipient == address(0), "commitment exists");

        deposits[commitment] = DepositRecord({
            recipient: recipient,
            amount: msg.value,
            spent: false
        });

        uint32 leafIndex = _insert(commitment);
        emit MerkleRootUpdated(getLastRoot(), leafIndex);
        emit Deposited(commitment, recipient, msg.value);
    }

    function finalize(uint256[7] calldata publicInputs, uint256 deadline, bytes calldata authorization) external {
        require(deadline >= block.timestamp, "authorization expired");
        if (msg.sender != owner) {
            bytes32 authHash = _finalizeAuthHash(msg.sender, publicInputs, deadline);
            bytes32 ethSignedAuthHash = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", authHash));
            require(_recoverSigner(ethSignedAuthHash, authorization) == finalizeAuthority, "bad authorization");
        }

        bytes32 merkleRoot = bytes32(publicInputs[0]);
        bytes32 nullifierHash = bytes32(publicInputs[1]);
        bytes32 commitment = bytes32(publicInputs[2]);
        uint256 domain = publicInputs[3];
        uint256 appId = publicInputs[4];
        uint256 chainId = publicInputs[5];
        uint256 timestamp = publicInputs[6];

        require(isKnownRoot(merkleRoot), "root not known");
        require(domain == expectedDomain, "domain mismatch");
        require(appId == expectedAppId, "appId mismatch");
        require(chainId == expectedChainId && chainId == block.chainid, "chainId mismatch");
        require(timestamp > 0, "timestamp required");
        require(!nullifierUsed[nullifierHash], "nullifier used");

        DepositRecord storage dep = deposits[commitment];
        require(dep.recipient != address(0), "deposit missing");
        require(!dep.spent, "already spent");

        nullifierUsed[nullifierHash] = true;
        dep.spent = true;

        (bool ok, ) = dep.recipient.call{value: dep.amount}('');
        require(ok, "transfer failed");

        emit Finalized(nullifierHash, dep.recipient, dep.amount);
    }

    function _finalizeAuthHash(
        address caller,
        uint256[7] calldata publicInputs,
        uint256 deadline
    ) internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                FINALIZE_AUTH_DOMAIN,
                address(this),
                block.chainid,
                caller,
                keccak256(abi.encode(publicInputs)),
                deadline
            )
        );
    }

    function _recoverSigner(bytes32 digest, bytes calldata sig) internal pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 32))
            v := byte(0, calldataload(add(sig.offset, 64)))
        }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        return ecrecover(digest, v, r, s);
    }
}
