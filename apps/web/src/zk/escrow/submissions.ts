import { encodeAbiParameters, keccak256 } from 'viem';

const submittedProofInputs = new Map<string, `0x${string}`>();

const toPublicInputsTuple = (publicInputs: string[]) => {
  if (!Array.isArray(publicInputs) || publicInputs.length !== 7) {
    throw new Error('publicInputs must be length=7');
  }
  return publicInputs.map((value) => BigInt(value)) as [
    bigint,
    bigint,
    bigint,
    bigint,
    bigint,
    bigint,
    bigint,
  ];
};

export const hashPublicInputs = (publicInputs: string[]) => {
  const tuple = toPublicInputsTuple(publicInputs);
  return keccak256(
    encodeAbiParameters(
      [{ name: 'publicInputs', type: 'uint256[7]' }],
      [tuple],
    ),
  );
};

export const rememberSubmittedProof = (proofId: string, publicInputs: string[]) => {
  submittedProofInputs.set(proofId, hashPublicInputs(publicInputs));
};

export const getSubmittedProofHash = (proofId: string) => {
  return submittedProofInputs.get(proofId);
};
