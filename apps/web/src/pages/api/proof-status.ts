import type { NextApiRequest, NextApiResponse } from 'next';
import { normalizeKurierStatus } from '../../zk/escrow/kurier';

type KurierStatusResponse = {
  status?: string;
  state?: string;
  jobStatus?: string;
  proofStatus?: string;
  updatedAt?: string;
  txHash?: string;
  blockHash?: string;
  data?: {
    status?: string;
    state?: string;
    jobStatus?: string;
    proofStatus?: string;
    updatedAt?: string;
    txHash?: string;
    blockHash?: string;
  };
};

const getKurierConfig = () => {
  const apiKey = process.env.KURIER_API_KEY;
  const apiUrl = process.env.KURIER_API_URL || 'https://api-testnet.kurier.xyz/api/v1';
  return { apiKey, apiUrl };
};

const normalizeApiBase = (raw: string) => {
  const trimmed = raw.replace(/\/+$/, '');
  return trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`;
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const proofId = req.query.proofId as string | undefined;
  if (!proofId) {
    res.status(400).json({ error: 'Missing proofId' });
    return;
  }

  const { apiKey, apiUrl } = getKurierConfig();
  if (!apiKey) {
    res.status(500).json({ error: 'Server missing KURIER_API_KEY' });
    return;
  }

  try {
    const apiBase = normalizeApiBase(apiUrl);
    const fetchStatus = async (url: string) => {
      const response = await fetch(url, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await response.json().catch(() => ({}))) as KurierStatusResponse;
      return { response, data };
    };

    let result = await fetchStatus(`${apiBase}/job-status/${apiKey}/${proofId}`);
    if (!result.response.ok && result.response.status === 404) {
      result = await fetchStatus(`${apiBase}/job-status/${proofId}`);
    }
    if (!result.response.ok) {
      res
        .status(500)
        .json({ error: `Kurier error ${result.response.status}: ${JSON.stringify(result.data)}` });
      return;
    }

    const statusRaw =
      result.data.status ||
      result.data.state ||
      result.data.jobStatus ||
      result.data.proofStatus ||
      result.data.data?.status ||
      result.data.data?.state ||
      result.data.data?.jobStatus ||
      result.data.data?.proofStatus;

    const updatedAt =
      result.data.updatedAt || result.data.data?.updatedAt || new Date().toISOString();
    const txHash = result.data.txHash || result.data.data?.txHash || undefined;
    const blockHash = result.data.blockHash || result.data.data?.blockHash || undefined;

    res.status(200).json({
      proofId,
      status: normalizeKurierStatus(statusRaw),
      rawStatus: statusRaw ?? 'unknown',
      updatedAt,
      txHash,
      blockHash,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Kurier status failed';
    res.status(500).json({ error: message });
  }
}
