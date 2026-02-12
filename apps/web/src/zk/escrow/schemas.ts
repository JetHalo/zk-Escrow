export type ProofStatus = 'pending' | 'verified' | 'aggregated';

export type ProofSubmitRequest = {
  proofId: string;
  proof: string;
  publicInputs: string[]; // length=7
  appId: string;
  domain: string;
  userAddr: string;
  chainId: number;
  timestamp: number;
  antiReplay: {
    nullifier: string;
  };
};

export type ProofStatusResponse = {
  proofId: string;
  status: ProofStatus;
  updatedAt: string;
};

export type AuthorizeFinalizeRequest = {
  proofId: string;
  publicInputs: string[];
  userAddr: string;
};

export type AuthorizeFinalizeResponse = {
  signature: string;
  expiresAt: number;
};

export type CircuitPublicInputs = {
  merkleRoot: string;
  nullifierHash: string;
  commitment: string;
  domain: string;
  appId: string;
  chainId: number;
  timestamp: number;
};

export type CircuitPrivateInputs = {
  nullifier: string;
  secret: string;
  merklePath: string[];
  merkleIndex: number[];
};

export type ChainActionArgs = {
  proof: string;
  publicInputs: string[];
  commitment: string;
};
