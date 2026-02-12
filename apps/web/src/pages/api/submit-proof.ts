import type { NextApiRequest, NextApiResponse } from 'next';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { rememberSubmittedProof } from '../../zk/escrow/submissions';

const API_VERSION = 'submit-proof-v7-direct';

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
  submissionMode: 'direct';
  chainId: number;
  vkRegistered: false;
  proofOptions: {
    curve: 'bn254';
    library: 'snarkjs';
  };
  proofData: {
    proof: Record<string, unknown>;
    publicSignals: string[];
    vk: Record<string, unknown>;
  };
};

let cachedVkForSubmit: Record<string, unknown> | null = null;

const getKurierConfig = () => {
  const apiKey = process.env.KURIER_API_KEY;
  const apiUrl = process.env.KURIER_API_URL || 'https://api-testnet.kurier.xyz/api/v1';
  const vkeyPath =
    process.env.KURIER_VKEY_PATH ||
    path.join(process.cwd(), 'public', 'zk', 'escrow', 'vkey.json');
  return { apiKey, apiUrl, vkeyPath };
};

const normalizeApiBase = (raw: string) => {
  const trimmed = raw.replace(/\/+$/, '');
  return trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`;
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

const parseJsonObject = (raw: string, label: string): Record<string, unknown> => {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`${label} must be a JSON object`);
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON';
    throw new Error(`Invalid ${label}: ${message}`);
  }
};

const normalizeProofObject = (proof: unknown): Record<string, unknown> => {
  if (proof && typeof proof === 'object' && !Array.isArray(proof)) {
    return proof as Record<string, unknown>;
  }
  if (typeof proof === 'string') {
    return parseJsonObject(proof, 'proof');
  }
  throw new Error('proof must be a groth16 proof object or JSON string object');
};

const getVkForSubmit = async () => {
  if (cachedVkForSubmit) return cachedVkForSubmit;

  const fromEnv = process.env.KURIER_VKEY_JSON;
  if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) {
    const parsed = parseJsonObject(fromEnv.trim(), 'KURIER_VKEY_JSON');
    cachedVkForSubmit = parsed;
    return parsed;
  }

  const { vkeyPath } = getKurierConfig();
  const raw = await readFile(vkeyPath, 'utf-8');
  const parsed = parseJsonObject(raw, `vkey file (${vkeyPath})`);
  cachedVkForSubmit = parsed;
  return parsed;
};

export const buildKurierSubmitPayload = ({
  proof,
  publicInputs,
  vk,
  chainId,
}: {
  proof: Record<string, unknown>;
  publicInputs: string[];
  vk: Record<string, unknown>;
  chainId: number;
}): KurierSubmitPayload => {
  return {
    proofType: 'groth16',
    submissionMode: 'direct',
    chainId: Number(chainId),
    vkRegistered: false,
    proofOptions: {
      curve: 'bn254',
      library: 'snarkjs',
    },
    proofData: {
      proof,
      publicSignals: publicInputs,
      vk,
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
  let proofObject: Record<string, unknown>;
  try {
    proofObject = normalizeProofObject(proof);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid proof';
    res.status(400).json({ error: message, apiVersion: API_VERSION });
    return;
  }

  let debugPayloadShape:
    | {
        submissionMode: 'direct';
        vkRegistered: false;
        hasVk: boolean;
        hasProofOptions: boolean;
        publicSignalsCount: number;
      }
    | undefined;
  try {
    const submissionMode = 'direct' as const;
    const apiBase = normalizeApiBase(apiUrl);
    const vk = await getVkForSubmit();
    const submitUrl = `${apiBase}/submit-proof/${apiKey}`;
    const submitPayload = buildKurierSubmitPayload({
      proof: proofObject,
      publicInputs,
      vk,
      chainId,
    });
    console.log('[submit-proof] payload-shape', {
      submissionMode,
      vkRegistered: submitPayload.vkRegistered,
      hasVk: Object.keys(submitPayload.proofData.vk).length > 0,
      hasProofOptions: true,
      publicSignalsCount: publicInputs.length,
    });
    debugPayloadShape = {
      submissionMode,
      vkRegistered: submitPayload.vkRegistered,
      hasVk: Object.keys(submitPayload.proofData.vk).length > 0,
      hasProofOptions: true,
      publicSignalsCount: publicInputs.length,
    };
    const submitRes = await kurierFetch(submitUrl, submitPayload);

    const jobId =
      submitRes.jobId ||
      submitRes.data?.jobId ||
      submitRes.proofId ||
      submitRes.data?.proofId ||
      proofId;
    rememberSubmittedProof(String(jobId), publicInputs as string[]);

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
