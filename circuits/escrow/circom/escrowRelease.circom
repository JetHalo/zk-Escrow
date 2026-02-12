pragma circom 2.0.0;

include "../../node_modules/circomlib/circuits/bitify.circom";
include "../../node_modules/circomlib/circuits/pedersen.circom";
include "./merkleTree.circom";

// computes Pedersen(nullifier + secret)
template CommitmentHasher() {
    signal input nullifier;
    signal input secret;
    signal output commitment;
    signal output nullifierHash;

    component commitmentHasher = Pedersen(496);
    component nullifierHasher = Pedersen(248);
    component nullifierBits = Num2Bits(248);
    component secretBits = Num2Bits(248);
    nullifierBits.in <== nullifier;
    secretBits.in <== secret;
    for (var i = 0; i < 248; i++) {
        nullifierHasher.in[i] <== nullifierBits.out[i];
        commitmentHasher.in[i] <== nullifierBits.out[i];
        commitmentHasher.in[i + 248] <== secretBits.out[i];
    }

    commitment <== commitmentHasher.out[0];
    nullifierHash <== nullifierHasher.out[0];
}

// Authorization‑only escrow release (no recipient in circuit)
template EscrowRelease(levels) {
    // Public inputs
    signal input merkleRoot;
    signal input nullifierHash;
    signal input commitment;
    signal input domain;
    signal input appId;
    signal input chainId;
    signal input timestamp;

    // Private inputs (not listed in public signals)
    signal input nullifier;
    signal input secret;
    signal input merklePath[levels];
    signal input merkleIndex[levels];

    component hasher = CommitmentHasher();
    hasher.nullifier <== nullifier;
    hasher.secret <== secret;
    hasher.nullifierHash === nullifierHash;
    hasher.commitment === commitment;

    component tree = MerkleTreeChecker(levels);
    tree.leaf <== hasher.commitment;
    tree.root <== merkleRoot;
    for (var i = 0; i < levels; i++) {
        tree.pathElements[i] <== merklePath[i];
        tree.pathIndices[i] <== merkleIndex[i];
    }

    // Bind public metadata to proof to prevent replay across domains/apps/chains/times
    // Squared constraints to avoid optimizer removing them
    signal d2;
    signal a2;
    signal c2;
    signal t2;
    d2 <== domain * domain;
    a2 <== appId * appId;
    c2 <== chainId * chainId;
    t2 <== timestamp * timestamp;
}

component main {public [merkleRoot, nullifierHash, commitment, domain, appId, chainId, timestamp]} = EscrowRelease(20);
