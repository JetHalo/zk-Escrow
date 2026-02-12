import type { NextApiRequest, NextApiResponse } from 'next';
import { normalizeKurierStatus } from '../../zk/escrow/kurier';

type KurierStatusResponse = {
  status?: string;
  state?: string;
  jobStatus?: string;
  updatedAt?: string;
  statement?: string;
  aggregationDetails?: Record<string, unknown>;
  data?: {
    status?: string;
    state?: string;
    jobStatus?: string;
    updatedAt?: string;
    statement?: string;
    aggregationDetails?: Record<string, unknown>;
  };
};

const getKurierConfig = () => {
  const apiKey = process.env.KURIER_API_KEY;
  const apiUrl =
    process.env.KURIER_API_URL || 'https://testnet.kurier.xyz';
  return { apiKey, apiUrl };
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
    const fetchStatus = async (url: string) => {
      const response = await fetch(url, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await response.json().catch(() => ({}))) as KurierStatusResponse;
      return { response, data };
    };

    let result = await fetchStatus(`${apiUrl}/job-status/${apiKey}/${proofId}`);
    if (!result.response.ok && result.response.status === 404) {
      result = await fetchStatus(`${apiUrl}/job-status/${proofId}`);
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
      result.data.data?.status ||
      result.data.data?.state ||
      result.data.data?.jobStatus;

    const updatedAt =
      result.data.updatedAt || result.data.data?.updatedAt || new Date().toISOString();
    const statement =
      result.data.statement || result.data.data?.statement || undefined;
    const aggregationDetails =
      result.data.aggregationDetails || result.data.data?.aggregationDetails || undefined;

    res.status(200).json({
      proofId,
      status: normalizeKurierStatus(statusRaw),
      rawStatus: statusRaw ?? 'unknown',
      updatedAt,
      statement,
      aggregationDetails,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Kurier status failed';
    res.status(500).json({ error: message });
  }
}
