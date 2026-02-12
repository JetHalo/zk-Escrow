// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ZKEscrowRelease} from "../src/ZKEscrowRelease.sol";
import {IHasher} from "../src/MerkleTreeWithHistory.sol";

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
    MockHasher hasher;
    address recipient = address(0xBEEF);
    address finalizeAuthority = address(0xA11CE);

    uint256 constant DOMAIN = 111;
    uint256 constant APP_ID = 222;
    uint256 constant CHAIN_ID = 31337;
    function setUp() public {
        hasher = new MockHasher();
        escrow = new ZKEscrowRelease(
            finalizeAuthority,
            DOMAIN,
            APP_ID,
            CHAIN_ID,
            IHasher(address(hasher))
        );
    }

    function _publicInputs(bytes32 merkleRoot, bytes32 nullifierHash, bytes32 commitment) internal pure returns (uint256[7] memory) {
        uint256[7] memory inputs;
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
        bytes32 commitment = bytes32(uint256(101));
        escrow.deposit{value: 1 ether}(commitment, recipient);

        (address storedRecipient, uint256 amount, bool spent) = escrow.deposits(commitment);
        require(storedRecipient == recipient, "recipient not locked");
        require(amount == 1 ether, "amount mismatch");
        require(spent == false, "should not be spent");
    }

    function testFinalizeReleasesAndMarksNullifier() public {
        bytes32 commitment = bytes32(uint256(102));
        bytes32 nullifierHash = bytes32(uint256(202));
        uint256 beforeBal = recipient.balance;

        escrow.deposit{value: 1 ether}(commitment, recipient);
        bytes32 merkleRoot = escrow.getLastRoot();
        uint256[7] memory publicInputs = _publicInputs(merkleRoot, nullifierHash, commitment);
        escrow.finalize(publicInputs, block.timestamp + 1 hours, hex"");

        require(escrow.nullifierUsed(nullifierHash) == true, "nullifier not marked");
        require(recipient.balance == beforeBal + 1 ether, "recipient not paid");
    }

    function testReplayReverts() public {
        bytes32 commitment = bytes32(uint256(103));
        bytes32 nullifierHash = bytes32(uint256(203));
        escrow.deposit{value: 1 ether}(commitment, recipient);
        bytes32 merkleRoot = escrow.getLastRoot();
        uint256[7] memory publicInputs = _publicInputs(merkleRoot, nullifierHash, commitment);
        escrow.finalize(publicInputs, block.timestamp + 1 hours, hex"");

        bool reverted = false;
        try escrow.finalize(publicInputs, block.timestamp + 1 hours, hex"") {
            reverted = false;
        } catch {
            reverted = true;
        }
        require(reverted, "replay should revert");
    }

    function testFinalizeRevertsOnExpiredAuthorization() public {
        bytes32 commitment = bytes32(uint256(104));
        bytes32 nullifierHash = bytes32(uint256(204));
        escrow.deposit{value: 1 ether}(commitment, recipient);
        bytes32 merkleRoot = escrow.getLastRoot();
        uint256[7] memory publicInputs = _publicInputs(merkleRoot, nullifierHash, commitment);

        bool reverted = false;
        try escrow.finalize(publicInputs, 0, hex"") {
            reverted = false;
        } catch {
            reverted = true;
        }
        require(reverted, "expected revert when authorization expires");
    }

    function testFinalizeRevertsOnInputMismatch() public {
        bytes32 commitment = bytes32(uint256(105));
        bytes32 nullifierHash = bytes32(uint256(205));
        escrow.deposit{value: 1 ether}(commitment, recipient);
        bytes32 merkleRoot = escrow.getLastRoot();

        uint256[7] memory publicInputs = _publicInputs(merkleRoot, nullifierHash, commitment);
        publicInputs[2] = uint256(bytes32(uint256(999))); // commitment mismatch

        bool reverted = false;
        try escrow.finalize(publicInputs, block.timestamp + 1 hours, hex"") {
            reverted = false;
        } catch {
            reverted = true;
        }
        require(reverted, "expected revert on mismatch");
    }

    receive() external payable {}
}
