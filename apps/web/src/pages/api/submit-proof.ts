import type { NextApiRequest, NextApiResponse } from 'next';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const API_VERSION = 'submit-proof-v6-aggregation-with-vkhash';

type KurierSubmitResponse = {
  jobId?: string;
  proofId?: string;
  status?: string;
  data?: {
    jobId?: string;
    proofId?: string;
    status?: string;
  };
  vkHash?: string;
  meta?: {
    vkHash?: string;
  };
};

class KurierHttpError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(`Kurier error ${status}: ${JSON.stringify(body)}`);
    this.status = status;
    this.body = body;
  }
}

type KurierSubmitPayload = {
  proofType: 'groth16';
  chainId: number;
  vkRegistered: true;
  proofOptions: {
    library: 'snarkjs';
    curve: 'bn254' | 'bn128';
  };
  proofData: {
    proof: string;
    publicSignals: string[];
    vk: `0x${string}`;
  };
};

let cachedVkHashForSubmit: `0x${string}` | null = null;

const getKurierConfig = () => {
  const apiKey = process.env.KURIER_API_KEY;
  const apiUrl =
    process.env.KURIER_API_URL || 'https://testnet.kurier.xyz';
  const vkeyPath =
    process.env.KURIER_VKEY_PATH ||
    path.join(process.cwd(), 'public', 'zk', 'escrow', 'vkey.json');
  return { apiKey, apiUrl, vkeyPath };
};

const normalizeHex32 = (value: unknown): `0x${string}` | null => {
  if (typeof value !== 'string' || !value.startsWith('0x')) return null;
  const hex = value.slice(2).toLowerCase();
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  if (hex.length > 64) return null;
  return (`0x${hex.padStart(64, '0')}`) as `0x${string}`;
};

const getProofOptions = (): { library: 'snarkjs'; curve: 'bn254' | 'bn128' } => {
  const curveRaw = (process.env.KURIER_PROOF_CURVE || 'bn254').trim().toLowerCase();
  const curve = curveRaw === 'bn128' ? 'bn128' : 'bn254';
  return { library: 'snarkjs', curve };
};

const kurierFetch = async (url: string, payload?: unknown) => {
  const response = await fetch(url, {
    method: payload ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });

  const data = (await response.json().catch(() => ({}))) as KurierSubmitResponse;
  if (!response.ok) {
    throw new KurierHttpError(response.status, data);
  }
  return data;
};

const getVkHashForSubmit = async () => {
  if (cachedVkHashForSubmit) return cachedVkHashForSubmit;

  const fromEnv =
    normalizeHex32(process.env.KURIER_VK_HASH) ||
    normalizeHex32(process.env.VK_HASH);
  if (fromEnv) {
    cachedVkHashForSubmit = fromEnv;
    return fromEnv;
  }

  const { vkeyPath } = getKurierConfig();
  const raw = await readFile(vkeyPath, 'utf-8');
  const parsed = JSON.parse(raw) as { vkHash?: string; meta?: { vkHash?: string } };
  const fromFile = normalizeHex32(parsed.vkHash) || normalizeHex32(parsed.meta?.vkHash);
  if (!fromFile) {
    throw new Error(
      'Missing VK hash. Set KURIER_VK_HASH (or VK_HASH) to the registered vk hash.',
    );
  }
  cachedVkHashForSubmit = fromFile;
  return fromFile;
};

export const buildKurierSubmitPayload = ({
  proof,
  publicInputs,
  vkHash,
  chainId,
}: {
  proof: string;
  publicInputs: string[];
  vkHash: `0x${string}`;
  chainId: number;
}): KurierSubmitPayload => {
  return {
    proofType: 'groth16',
    chainId: Number(chainId),
    vkRegistered: true,
    proofOptions: getProofOptions(),
    proofData: {
      proof,
      publicSignals: publicInputs,
      vk: vkHash,
    },
  };
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed', apiVersion: API_VERSION });
    return;
  }

  const {
    proofId,
    proof,
    publicInputs,
    appId,
    domain,
    userAddr,
    chainId,
    timestamp,
    antiReplay,
  } = req.body || {};

  if (!proofId || !proof || !publicInputs || !appId || !domain || !userAddr || !chainId || !timestamp) {
    res.status(400).json({ error: 'Missing required fields', apiVersion: API_VERSION });
    return;
  }
  if (!Array.isArray(publicInputs) || publicInputs.length !== 7) {
    res.status(400).json({ error: 'publicInputs must be length=7', apiVersion: API_VERSION });
    return;
  }
  if (!antiReplay?.nullifier) {
    res.status(400).json({ error: 'Missing antiReplay.nullifier', apiVersion: API_VERSION });
    return;
  }

  const normalize = (v: unknown): string | null => {
    if (typeof v === 'bigint') return v.toString();
    if (typeof v === 'number') return String(v);
    if (typeof v === 'string') {
      if (v.startsWith('0x')) {
        try {
          return BigInt(v).toString();
        } catch {
          return v;
        }
      }
      return v;
    }
    return null;
  };
  const chainFromInputs = normalize(publicInputs[5]);
  if (chainFromInputs && String(chainId) !== chainFromInputs) {
    res.status(400).json({ error: 'chainId mismatch with publicInputs[5]', apiVersion: API_VERSION });
    return;
  }

  const domainFromInputs = normalize(publicInputs[3]);
  if (domainFromInputs && String(domain) !== domainFromInputs) {
    res.status(400).json({ error: 'domain mismatch with publicInputs[3]', apiVersion: API_VERSION });
    return;
  }

  const appIdFromInputs = normalize(publicInputs[4]);
  if (appIdFromInputs && String(appId) !== appIdFromInputs) {
    res.status(400).json({ error: 'appId mismatch with publicInputs[4]', apiVersion: API_VERSION });
    return;
  }

  const nullifierFromInputs = normalize(publicInputs[1]);
  if (nullifierFromInputs && String(antiReplay.nullifier) !== nullifierFromInputs) {
    res.status(400).json({ error: 'nullifier mismatch with publicInputs[1]', apiVersion: API_VERSION });
    return;
  }

  const { apiKey, apiUrl } = getKurierConfig();
  if (!apiKey) {
    res.status(500).json({ error: 'Server missing KURIER_API_KEY', apiVersion: API_VERSION });
    return;
  }

  let debugPayloadShape:
    | {
        submissionMode: 'aggregation';
        vkRegistered: true;
        hasProofOptions: boolean;
        proofCurve?: 'bn254' | 'bn128';
      }
    | undefined;
  try {
    const submissionMode = 'aggregation' as const;
    const vkHash = await getVkHashForSubmit();
    const submitUrl = `${apiUrl}/submit-proof/${apiKey}`;
    const submitPayload = buildKurierSubmitPayload({
      proof,
      publicInputs,
      vkHash,
      chainId,
    });
    console.log('[submit-proof] payload-shape', {
      submissionMode,
      vkRegistered: submitPayload.vkRegistered,
      hasProofOptions: Object.prototype.hasOwnProperty.call(
        submitPayload,
        'proofOptions',
      ),
    });
    debugPayloadShape = {
      submissionMode,
      vkRegistered: submitPayload.vkRegistered,
      hasProofOptions: Object.prototype.hasOwnProperty.call(
        submitPayload,
        'proofOptions',
      ),
      proofCurve: submitPayload.proofOptions?.curve,
    };
    const submitRes = await kurierFetch(submitUrl, submitPayload);

    const jobId =
      submitRes.jobId ||
      submitRes.data?.jobId ||
      submitRes.proofId ||
      submitRes.data?.proofId ||
      proofId;

    res.status(200).json({
      apiVersion: API_VERSION,
      proofId: jobId,
      status: 'pending',
      submissionMode,
      debugPayloadShape,
    });
  } catch (err) {
    const message = err instanceof KurierHttpError
      ? err.message
      : err instanceof Error
        ? err.message
        : 'Kurier submit failed';
    console.error('[submit-proof] failed', {
      apiVersion: API_VERSION,
      message,
      debugPayloadShape,
      kurierBody: err instanceof KurierHttpError ? err.body : undefined,
    });
    res.status(500).json({
      apiVersion: API_VERSION,
      error: message,
      debugPayloadShape,
      kurierBody: err instanceof KurierHttpError ? err.body : undefined,
    });
  }
}
