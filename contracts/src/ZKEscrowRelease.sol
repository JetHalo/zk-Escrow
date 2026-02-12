// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./MerkleTreeWithHistory.sol";

interface IZKVerifyAggregation {
    function verifyProofAggregation(
        uint256 domainId,
        uint256 aggregationId,
        bytes32 leaf,
        bytes32[] calldata merklePath,
        uint256 leafCount,
        uint256 index
    ) external view returns (bool);
}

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
    event ZkVerifyUpdated(address indexed verifier);
    event VkHashUpdated(bytes32 vkHash);

    IZKVerifyAggregation public zkVerify;
    address public owner;
    bytes32 public vkHash;
    // zkVerify statement format includes verifier version hash; for Groth16 direct flow this is sha256("")
    bytes32 public constant VERIFIER_VERSION_HASH =
        0xe3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855;
    uint256 public expectedDomain;
    uint256 public expectedAppId;
    uint256 public expectedChainId;

    mapping(bytes32 => DepositRecord) public deposits;
    mapping(bytes32 => bool) public nullifierUsed;

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    constructor(
        address zkVerifyAddr,
        bytes32 vkHash_,
        uint256 domain,
        uint256 appId,
        uint256 chainId,
        IHasher hasher
    ) MerkleTreeWithHistory(20, hasher) {
        require(zkVerifyAddr != address(0), "zkverify required");
        require(vkHash_ != bytes32(0), "vk hash required");
        zkVerify = IZKVerifyAggregation(zkVerifyAddr);
        owner = msg.sender;
        vkHash = vkHash_;
        expectedDomain = domain;
        expectedAppId = appId;
        expectedChainId = chainId;
    }

    function setZkVerify(address zkVerifyAddr) external onlyOwner {
        require(zkVerifyAddr != address(0), "zkverify required");
        zkVerify = IZKVerifyAggregation(zkVerifyAddr);
        emit ZkVerifyUpdated(zkVerifyAddr);
    }

    function setVkHash(bytes32 newVkHash) external onlyOwner {
        require(newVkHash != bytes32(0), "vk hash required");
        vkHash = newVkHash;
        emit VkHashUpdated(newVkHash);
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

    function finalize(
        uint256 domainId,
        uint256 aggregationId,
        bytes32[] calldata merklePath,
        uint256 leafCount,
        uint256 index,
        uint256[] calldata publicInputs
    ) external {
        require(publicInputs.length == 7, "bad inputs length");

        bytes32 merkleRoot = bytes32(publicInputs[0]);
        bytes32 nullifierHash = bytes32(publicInputs[1]);
        bytes32 commitment = bytes32(publicInputs[2]);
        uint256 domain = publicInputs[3];
        uint256 appId = publicInputs[4];
        uint256 chainId = publicInputs[5];
        uint256 timestamp = publicInputs[6];

        require(isKnownRoot(merkleRoot), "root not known");
        // domainId is zkVerify aggregation domain; circuit domain is business/app domain.
        require(domainId > 0, "domainId required");
        require(domain == expectedDomain, "domain mismatch");
        require(appId == expectedAppId, "appId mismatch");
        require(chainId == expectedChainId && chainId == block.chainid, "chainId mismatch");
        require(timestamp > 0, "timestamp required");

        bytes32 leaf = _statementHash(publicInputs);
        bool verified = zkVerify.verifyProofAggregation(
            domainId,
            aggregationId,
            leaf,
            merklePath,
            leafCount,
            index
        );
        require(verified, "zkverify invalid");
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

    function _statementHash(uint256[] calldata publicInputs) internal view returns (bytes32) {
        bytes memory pubs = new bytes(publicInputs.length * 32);
        for (uint256 i = 0; i < publicInputs.length; i++) {
            bytes32 le = _toLittleEndian(publicInputs[i]);
            for (uint256 j = 0; j < 32; j++) {
                pubs[i * 32 + j] = le[j];
            }
        }
        bytes32 pubsHash = keccak256(pubs);
        bytes32 ctxHash = keccak256(bytes("groth16"));
        return keccak256(abi.encodePacked(ctxHash, vkHash, VERIFIER_VERSION_HASH, pubsHash));
    }

    function _toLittleEndian(uint256 value) internal pure returns (bytes32 out) {
        bytes32 be = bytes32(value);
        bytes memory le = new bytes(32);
        for (uint256 i = 0; i < 32; i++) {
            le[i] = be[31 - i];
        }
        assembly {
            out := mload(add(le, 32))
        }
    }
}
