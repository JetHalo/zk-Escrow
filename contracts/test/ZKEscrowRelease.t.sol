// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ZKEscrowRelease} from "../src/ZKEscrowRelease.sol";
import {IHasher} from "../src/MerkleTreeWithHistory.sol";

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

contract MockZKVerify is IZKVerifyAggregation {
    bool public result = true;
    function setResult(bool v) external { result = v; }
    function verifyProofAggregation(
        uint256,
        uint256,
        bytes32,
        bytes32[] calldata,
        uint256,
        uint256
    ) external view returns (bool) {
        return result;
    }
}

contract MockHasher {
    uint256 public constant FIELD_SIZE =
        21888242871839275222246405745257275088548364400416034343698204186575808495617;

    function MiMCSponge(uint256 in_xL, uint256 in_xR, uint256)
        external
        pure
        returns (uint256 xL, uint256 xR)
    {
        return (addmod(in_xL, in_xR, FIELD_SIZE), 0);
    }
}

contract ZKEscrowReleaseTest {
    ZKEscrowRelease escrow;
    MockZKVerify zkVerify;
    MockHasher hasher;
    address recipient = address(0xBEEF);

    uint256 constant DOMAIN = 111;
    uint256 constant APP_ID = 222;
    uint256 constant CHAIN_ID = 31337;
    bytes32 constant VK_HASH = bytes32(uint256(123));

    function setUp() public {
        zkVerify = new MockZKVerify();
        hasher = new MockHasher();
        escrow = new ZKEscrowRelease(
            address(zkVerify),
            VK_HASH,
            DOMAIN,
            APP_ID,
            CHAIN_ID,
            IHasher(address(hasher))
        );
    }

    function _publicInputs(bytes32 merkleRoot, bytes32 nullifierHash, bytes32 commitment) internal pure returns (uint256[] memory) {
        uint256[] memory inputs = new uint256[](7);
        inputs[0] = uint256(merkleRoot);
        inputs[1] = uint256(nullifierHash);
        inputs[2] = uint256(commitment);
        inputs[3] = DOMAIN;
        inputs[4] = APP_ID;
        inputs[5] = CHAIN_ID;
        inputs[6] = 123456; // timestamp
        return inputs;
    }

    function testDepositLocksRecipient() public {
        bytes32 commitment = keccak256("c1");
        escrow.deposit{value: 1 ether}(commitment, recipient);

        (address storedRecipient, uint256 amount, bool spent) = escrow.deposits(commitment);
        require(storedRecipient == recipient, "recipient not locked");
        require(amount == 1 ether, "amount mismatch");
        require(spent == false, "should not be spent");
    }

    function testFinalizeReleasesAndMarksNullifier() public {
        bytes32 commitment = keccak256("c2");
        bytes32 nullifierHash = keccak256("n2");
        uint256 beforeBal = recipient.balance;

        escrow.deposit{value: 1 ether}(commitment, recipient);
        bytes32 merkleRoot = escrow.getLastRoot();
        uint256[] memory publicInputs = _publicInputs(merkleRoot, nullifierHash, commitment);
        bytes32[] memory path = new bytes32[](0);
        escrow.finalize(DOMAIN, 1, path, 1, 0, publicInputs);

        require(escrow.nullifierUsed(nullifierHash) == true, "nullifier not marked");
        require(recipient.balance == beforeBal + 1 ether, "recipient not paid");
    }

    function testReplayReverts() public {
        bytes32 commitment = keccak256("c3");
        bytes32 nullifierHash = keccak256("n3");
        escrow.deposit{value: 1 ether}(commitment, recipient);
        bytes32 merkleRoot = escrow.getLastRoot();
        uint256[] memory publicInputs = _publicInputs(merkleRoot, nullifierHash, commitment);
        bytes32[] memory path = new bytes32[](0);
        escrow.finalize(DOMAIN, 1, path, 1, 0, publicInputs);

        bool reverted = false;
        try escrow.finalize(DOMAIN, 1, path, 1, 0, publicInputs) {
            reverted = false;
        } catch {
            reverted = true;
        }
        require(reverted, "replay should revert");
    }

    function testFinalizeRevertsIfVerifierFails() public {
        bytes32 commitment = keccak256("c4");
        bytes32 nullifierHash = keccak256("n4");
        escrow.deposit{value: 1 ether}(commitment, recipient);
        bytes32 merkleRoot = escrow.getLastRoot();
        zkVerify.setResult(false);
        uint256[] memory publicInputs = _publicInputs(merkleRoot, nullifierHash, commitment);
        bytes32[] memory path = new bytes32[](0);

        bool reverted = false;
        try escrow.finalize(DOMAIN, 1, path, 1, 0, publicInputs) {
            reverted = false;
        } catch {
            reverted = true;
        }
        require(reverted, "expected revert when verifier fails");
    }

    function testFinalizeRevertsOnInputMismatch() public {
        bytes32 commitment = keccak256("c5");
        bytes32 nullifierHash = keccak256("n5");
        escrow.deposit{value: 1 ether}(commitment, recipient);
        bytes32 merkleRoot = escrow.getLastRoot();

        uint256[] memory publicInputs = _publicInputs(merkleRoot, nullifierHash, commitment);
        publicInputs[2] = uint256(keccak256("other")); // commitment mismatch
        bytes32[] memory path = new bytes32[](0);

        bool reverted = false;
        try escrow.finalize(DOMAIN, 1, path, 1, 0, publicInputs) {
            reverted = false;
        } catch {
            reverted = true;
        }
        require(reverted, "expected revert on mismatch");
    }

    receive() external payable {}
}
