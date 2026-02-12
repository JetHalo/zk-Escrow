type CredentialParts = {
  credential: string;
  nullifierHex: string;
  secretHex: string;
  nullifier: bigint;
  secret: bigint;
};

type MerkleProof = {
  root: bigint;
  pathElements: bigint[];
  pathIndices: number[];
};

type ProofBundle = {
  proof: unknown;
  publicSignals: string[];
  proofBytes: `0x${string}`;
  publicInputs: string[];
  commitment: bigint;
  nullifierHash: bigint;
};

const LEVELS = 20;
const ZEROES: bigint[] = [
  0x2fe54c60d3acabf3343a35b6eba15db4821b340f76e741e2249685ed4899af6cn,
  0x256a6135777eee2fd26f54b8b7037a25439d5235caee224154186d2b8a52e31dn,
  0x1151949895e82ab19924de92c40a3d6f7bcb60d92b00504b8199613683f0c200n,
  0x20121ee811489ff8d61f09fb89e313f14959a0f28bb428a20dba6b0b068b3bdbn,
  0x0a89ca6ffa14cc462cfedb842c30ed221a50a3d6bf022a6a57dc82ab24c157c9n,
  0x24ca05c2b5cd42e890d6be94c68d0689f4f21c9cec9c0f13fe41d566dfb54959n,
  0x1ccb97c932565a92c60156bdba2d08f3bf1377464e025cee765679e604a7315cn,
  0x19156fbd7d1a8bf5cba8909367de1b624534ebab4f0f79e003bccdd1b182bdb4n,
  0x261af8c1f0912e465744641409f622d466c3920ac6e5ff37e36604cb11dfff80n,
  0x0058459724ff6ca5a1652fcbc3e82b93895cf08e975b19beab3f54c217d1c007n,
  0x1f04ef20dee48d39984d8eabe768a70eafa6310ad20849d4573c3c40c2ad1e30n,
  0x1bea3dec5dab51567ce7e200a30f7ba6d4276aeaa53e2686f962a46c66d511e5n,
  0x0ee0f941e2da4b9e31c3ca97a40d8fa9ce68d97c084177071b3cb46cd3372f0fn,
  0x1ca9503e8935884501bbaf20be14eb4c46b89772c97b96e3b2ebf3a36a948bbdn,
  0x133a80e30697cd55d8f7d4b0965b7be24057ba5dc3da898ee2187232446cb108n,
  0x13e6d8fc88839ed76e182c2a779af5b2c0da9dd18c90427a644f7e148a6253b6n,
  0x1eb16b057a477f4bc8f572ea6bee39561098f78f15bfb3699dcbb7bd8db61854n,
  0x0da2cb16a1ceaabf1c16b838f7a9e3f2a3a3088d9e0a6debaa748114620696ean,
  0x24a3b3d822420b14b5d8cb6c28a574f01e98ea9e940551d2ebd75cee12649f9dn,
  0x198622acbd783d1b0d9064105b1fc8e4d8889de95c4c519b3f635809fe6afc05n,
];

let pedersenCache: Awaited<ReturnType<typeof import('circomlibjs')['buildPedersenHash']>> | null =
  null;
let babyJubCache: Awaited<ReturnType<typeof import('circomlibjs')['buildBabyjub']>> | null = null;
let mimcCache: Awaited<ReturnType<typeof import('circomlibjs')['buildMimcSponge']>> | null = null;

const loadPedersen = async () => {
  if (pedersenCache && babyJubCache) {
    return { pedersen: pedersenCache, babyJub: babyJubCache };
  }
  const circomlib = await import('circomlibjs');
  pedersenCache = await circomlib.buildPedersenHash();
  babyJubCache = await circomlib.buildBabyjub();
  return { pedersen: pedersenCache, babyJub: babyJubCache };
};

const loadMimc = async () => {
  if (mimcCache) return mimcCache;
  const circomlib = await import('circomlibjs');
  mimcCache = await circomlib.buildMimcSponge();
  return mimcCache;
};

const bytesToHex = (bytes: Uint8Array) =>
  Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const hexToBytes = (hex: string) => {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
};

const leBytesToBigint = (bytes: Uint8Array) => {
  let result = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) {
    result = (result << 8n) + BigInt(bytes[i]);
  }
  return result;
};

const bigintToLeBytes = (value: bigint, length: number) => {
  const bytes = new Uint8Array(length);
  let temp = value;
  for (let i = 0; i < length; i++) {
    bytes[i] = Number(temp & 0xffn);
    temp >>= 8n;
  }
  return bytes;
};

export const createCredential = (): CredentialParts => {
  const nullifierBytes = new Uint8Array(31);
  const secretBytes = new Uint8Array(31);
  crypto.getRandomValues(nullifierBytes);
  crypto.getRandomValues(secretBytes);
  const nullifierHex = bytesToHex(nullifierBytes);
  const secretHex = bytesToHex(secretBytes);
  const credential = `zkescrow:${nullifierHex}:${secretHex}`;
  return {
    credential,
    nullifierHex,
    secretHex,
    nullifier: leBytesToBigint(nullifierBytes),
    secret: leBytesToBigint(secretBytes),
  };
};

export const parseCredential = (credential: string): CredentialParts => {
  const trimmed = credential.trim();
  const withoutPrefix = trimmed.startsWith('zkescrow:')
    ? trimmed.slice('zkescrow:'.length)
    : trimmed;
  const parts = withoutPrefix.split(':');
  if (parts.length !== 2) {
    throw new Error('Invalid credential format');
  }
  const nullifierHex = parts[0];
  const secretHex = parts[1];
  const nullifierBytes = hexToBytes(nullifierHex);
  const secretBytes = hexToBytes(secretHex);
  return {
    credential: trimmed,
    nullifierHex,
    secretHex,
    nullifier: leBytesToBigint(nullifierBytes),
    secret: leBytesToBigint(secretBytes),
  };
};

export const computeCommitment = async (
  nullifier: bigint,
  secret: bigint,
) => {
  const { pedersen, babyJub } = await loadPedersen();
  const nullifierBytes = bigintToLeBytes(nullifier, 31);
  const secretBytes = bigintToLeBytes(secret, 31);
  const commitmentBytes = new Uint8Array(62);
  commitmentBytes.set(nullifierBytes, 0);
  commitmentBytes.set(secretBytes, 31);

  const commitmentPoint = pedersen.hash(commitmentBytes);
  const commitmentUnpacked = babyJub.unpackPoint(commitmentPoint);
  const commitment = babyJub.F.toObject(commitmentUnpacked[0]);

  const nullifierPoint = pedersen.hash(nullifierBytes);
  const nullifierUnpacked = babyJub.unpackPoint(nullifierPoint);
  const nullifierHash = babyJub.F.toObject(nullifierUnpacked[0]);

  return { commitment: BigInt(commitment), nullifierHash: BigInt(nullifierHash) };
};

const hashLeftRight = async (left: bigint, right: bigint) => {
  const mimc = await loadMimc();
  const out = mimc.multiHash([left, right]);
  const value = mimc.F.toObject(out);
  return BigInt(value);
};

export const buildMerkleProof = async (
  leaves: bigint[],
  leafIndex: number,
  levels = LEVELS,
): Promise<MerkleProof> => {
  if (leafIndex < 0 || leafIndex >= leaves.length) {
    throw new Error('Leaf index out of range');
  }

  const zeros = ZEROES.slice(0, levels);
  for (let i = zeros.length; i <= levels; i++) {
    zeros[i] = await hashLeftRight(zeros[i - 1], zeros[i - 1]);
  }

  let currentLevel = leaves.slice();
  let index = leafIndex;
  const pathElements: bigint[] = [];
  const pathIndices: number[] = [];

  for (let level = 0; level < levels; level++) {
    const isRight = index % 2 === 1;
    const pairIndex = isRight ? index - 1 : index + 1;
    const sibling = currentLevel[pairIndex] ?? zeros[level];
    pathElements.push(sibling);
    pathIndices.push(isRight ? 1 : 0);

    const nextLevel: bigint[] = [];
    const length = Math.max(currentLevel.length, 1);
    const pairs = Math.ceil(length / 2);
    for (let i = 0; i < pairs; i++) {
      const left = currentLevel[i * 2] ?? zeros[level];
      const right = currentLevel[i * 2 + 1] ?? zeros[level];
      nextLevel.push(await hashLeftRight(left, right));
    }
    currentLevel = nextLevel;
    index = Math.floor(index / 2);
  }

  const root = currentLevel[0] ?? zeros[levels];
  return { root, pathElements, pathIndices };
};

export const proveEscrow = async (params: {
  credential: string;
  leaves: bigint[];
  leafIndex: number;
  domain: bigint;
  appId: bigint;
  chainId: bigint;
  timestamp: bigint;
}): Promise<ProofBundle> => {
  const { credential, leaves, leafIndex, domain, appId, chainId, timestamp } = params;
  const { nullifier, secret } = parseCredential(credential);
  const { commitment, nullifierHash } = await computeCommitment(nullifier, secret);
  const { root, pathElements, pathIndices } = await buildMerkleProof(
    leaves,
    leafIndex,
  );

  const snarkjs = await import('snarkjs');
  const wasmPath = '/zk/escrow/escrowRelease.wasm';
  const zkeyPath = '/zk/escrow/escrowRelease_final.zkey';

  const input = {
    merkleRoot: root.toString(),
    nullifierHash: nullifierHash.toString(),
    commitment: commitment.toString(),
    domain: domain.toString(),
    appId: appId.toString(),
    chainId: chainId.toString(),
    timestamp: timestamp.toString(),
    nullifier: nullifier.toString(),
    secret: secret.toString(),
    merklePath: pathElements.map((v) => v.toString()),
    merkleIndex: pathIndices,
  };

  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    input,
    wasmPath,
    zkeyPath,
  );

  const callData = await snarkjs.groth16.exportSolidityCallData(
    proof,
    publicSignals,
  );
  const parsed = JSON.parse(`[${callData}]`);
  const a = parsed[0] as [string, string];
  const b = parsed[1] as [[string, string], [string, string]];
  const c = parsed[2] as [string, string];
  const aBig: [bigint, bigint] = [BigInt(a[0]), BigInt(a[1])];
  const bBig: [[bigint, bigint], [bigint, bigint]] = [
    [BigInt(b[0][0]), BigInt(b[0][1])],
    [BigInt(b[1][0]), BigInt(b[1][1])],
  ];
  const cBig: [bigint, bigint] = [BigInt(c[0]), BigInt(c[1])];
  // Use publicSignals as canonical uint values.
  // parsed[3] from exportSolidityCallData can surface little-endian-looking hex in some paths,
  // which breaks downstream domain/appId/chainId decoding and zkVerify statement matching.
  const inputs = (publicSignals as string[]).map((value) =>
    BigInt(value).toString(),
  );

  const { encodeAbiParameters } = await import('viem');
  const proofBytes = encodeAbiParameters(
    [
      { name: 'a', type: 'uint256[2]' },
      { name: 'b', type: 'uint256[2][2]' },
      { name: 'c', type: 'uint256[2]' },
    ],
    [aBig, bBig, cBig],
  );

  return {
    proof,
    publicSignals,
    proofBytes,
    publicInputs: inputs,
    commitment,
    nullifierHash,
  };
};
