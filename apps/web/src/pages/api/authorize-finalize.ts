import type { NextApiRequest, NextApiResponse } from 'next';
import {
  encodeAbiParameters,
  isAddress,
  keccak256,
  stringToHex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { normalizeKurierStatus } from '../../zk/escrow/kurier';
import {
  getSubmittedProofHash,
  hashPublicInputs,
} from '../../zk/escrow/submissions';

type KurierStatusResponse = {
  status?: string;
  state?: string;
  jobStatus?: string;
  proofStatus?: string;
  data?: {
    status?: string;
    state?: string;
    jobStatus?: string;
    proofStatus?: string;
  };
};

const AUTH_DOMAIN = keccak256(stringToHex('ZKESCROW_FINALIZE_AUTH'));

const getKurierConfig = () => {
  const apiKey = process.env.KURIER_API_KEY;
  const apiUrl = process.env.KURIER_API_URL || 'https://api-testnet.kurier.xyz/api/v1';
  return { apiKey, apiUrl };
};

const normalizeApiBase = (raw: string) => {
  const trimmed = raw.replace(/\/+$/, '');
  return trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`;
};

const normalizePrivateKey = (value: string) => {
  return value.startsWith('0x') ? (value as `0x${string}`) : (`0x${value}` as `0x${string}`);
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { proofId, publicInputs, userAddr } = req.body || {};
  if (!proofId || !Array.isArray(publicInputs) || !userAddr) {
    res.status(400).json({ error: 'Missing required fields' });
    return;
  }
  if (!isAddress(userAddr)) {
    res.status(400).json({ error: 'Invalid userAddr' });
    return;
  }
  if (publicInputs.length !== 7) {
    res.status(400).json({ error: 'publicInputs must be length=7' });
    return;
  }

  const expectedHash = getSubmittedProofHash(String(proofId));
  if (!expectedHash) {
    res.status(409).json({
      error: 'Unknown proofId on server. Please resubmit proof and retry finalize.',
    });
    return;
  }
  const submittedHash = hashPublicInputs(publicInputs as string[]);
  if (submittedHash !== expectedHash) {
    res.status(409).json({ error: 'publicInputs mismatch for proofId' });
    return;
  }

  const authPk = (process.env.FINALIZE_AUTH_PRIVATE_KEY || process.env.PRIVATE_KEY || '').trim();
  const escrowAddress = process.env.NEXT_PUBLIC_ESCROW_ADDRESS as `0x${string}` | undefined;
  if (!authPk) {
    res.status(500).json({ error: 'Missing FINALIZE_AUTH_PRIVATE_KEY' });
    return;
  }
  if (!escrowAddress || !isAddress(escrowAddress)) {
    res.status(500).json({ error: 'Missing NEXT_PUBLIC_ESCROW_ADDRESS' });
    return;
  }

  const { apiKey, apiUrl } = getKurierConfig();
  if (!apiKey) {
    res.status(500).json({ error: 'Server missing KURIER_API_KEY' });
    return;
  }

  try {
    const apiBase = normalizeApiBase(apiUrl);
    const response = await fetch(`${apiBase}/job-status/${apiKey}/${proofId}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });
    let data = (await response.json().catch(() => ({}))) as KurierStatusResponse;
    if (!response.ok && response.status === 404) {
      const fallback = await fetch(`${apiBase}/job-status/${proofId}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      data = (await fallback.json().catch(() => ({}))) as KurierStatusResponse;
      if (!fallback.ok) {
        res.status(500).json({ error: `Kurier error ${fallback.status}` });
        return;
      }
    } else if (!response.ok) {
      res.status(500).json({ error: `Kurier error ${response.status}` });
      return;
    }

    const statusRaw =
      data.status ||
      data.state ||
      data.jobStatus ||
      data.proofStatus ||
      data.data?.status ||
      data.data?.state ||
      data.data?.jobStatus ||
      data.data?.proofStatus;
    const normalized = normalizeKurierStatus(statusRaw);
    if (normalized !== 'finalized') {
      res.status(409).json({ error: `Proof not finalized yet: ${statusRaw ?? 'unknown'}` });
      return;
    }

    const tuple = publicInputs.map((value) => BigInt(value)) as [
      bigint,
      bigint,
      bigint,
      bigint,
      bigint,
      bigint,
      bigint,
    ];
    const chainId = tuple[5];
    const deadline = Math.floor(Date.now() / 1000) + 15 * 60;
    const authHash = keccak256(
      encodeAbiParameters(
        [
          { name: 'domainTag', type: 'bytes32' },
          { name: 'escrow', type: 'address' },
          { name: 'chainId', type: 'uint256' },
          { name: 'caller', type: 'address' },
          { name: 'publicInputsHash', type: 'bytes32' },
          { name: 'deadline', type: 'uint256' },
        ],
        [
          AUTH_DOMAIN,
          escrowAddress,
          chainId,
          userAddr as `0x${string}`,
          submittedHash,
          BigInt(deadline),
        ],
      ),
    );

    const account = privateKeyToAccount(normalizePrivateKey(authPk));
    const signature = await account.signMessage({
      message: { raw: authHash },
    });

    res.status(200).json({
      proofId,
      status: normalized,
      signature,
      deadline,
      authHash,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'authorize-finalize failed';
    res.status(500).json({ error: message });
  }
}
