import type { NextApiRequest, NextApiResponse } from 'next';
import { normalizeKurierStatus } from '../../zk/escrow/kurier';

type KurierStatusResponse = {
  status?: string;
  state?: string;
  jobStatus?: string;
  updatedAt?: string;
  [key: string]: unknown;
  data?: {
    status?: string;
    state?: string;
    jobStatus?: string;
    updatedAt?: string;
    [key: string]: unknown;
  };
};

type AggregationFields = {
  domainId: string;
  aggregationId: string;
  leafCount: string;
  index: string;
  merklePath: `0x${string}`[];
  leaf: `0x${string}` | null;
};

const getKurierConfig = () => {
  const apiKey = process.env.KURIER_API_KEY;
  const apiUrl = process.env.KURIER_API_URL || 'https://api-testnet.kurier.xyz/api/v1';
  return { apiKey, apiUrl };
};

const normalizeNumber = (v: unknown): string | null => {
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v;
  return null;
};

const normalizeBytes32 = (v: unknown): `0x${string}` | null => {
  if (typeof v === 'string') {
    if (v.startsWith('0x')) {
      const hex = v.slice(2);
      return (`0x${hex.padStart(64, '0')}`) as `0x${string}`;
    }
    try {
      const hex = BigInt(v).toString(16).padStart(64, '0');
      return (`0x${hex}`) as `0x${string}`;
    } catch {
      return null;
    }
  }
  if (typeof v === 'number' || typeof v === 'bigint') {
    const hex = BigInt(v).toString(16).padStart(64, '0');
    return (`0x${hex}`) as `0x${string}`;
  }
  return null;
};

export const extractAggregationFields = (
  data: KurierStatusResponse,
  fallbackDomainId?: string,
): AggregationFields | null => {
  const primary = (data.data ?? data) as Record<string, unknown>;
  const aggregationDetails =
    (primary.aggregationDetails as Record<string, unknown>) ||
    (primary.aggregation_details as Record<string, unknown>) ||
    (primary.aggregation as Record<string, unknown>) ||
    (primary.aggregationProof as Record<string, unknown>) ||
    (primary.proofAggregation as Record<string, unknown>) ||
    (primary.zkVerify as Record<string, unknown>) ||
    (primary.result as Record<string, unknown>) ||
    {};

  // Parse aggregation tuple from aggregationDetails FIRST.
  // Outer payload often has unrelated `index`/`count` fields that can cause false tuples.
  const domainId =
    normalizeNumber(primary.domainId ?? primary.domain_id ?? primary.domain ?? primary.zkVerifyDomainId) ||
    normalizeNumber(aggregationDetails.domainId ?? aggregationDetails.domain_id) ||
    (fallbackDomainId ? String(fallbackDomainId) : null);

  const aggregationId = normalizeNumber(
    primary.aggregationId ?? primary.aggregation_id ?? primary.aggregationID ?? primary.aggId,
  );
  const leafCount = normalizeNumber(
    primary.numberOfLeaves ??
      primary.leafCount ??
      primary.leaf_count ??
      primary.numLeaves ??
      primary.leaves ??
      primary.leafs ??
      aggregationDetails.numberOfLeaves ??
      aggregationDetails.leafCount ??
      aggregationDetails.leaf_count ??
      aggregationDetails.numLeaves ??
      aggregationDetails.leaves ??
      aggregationDetails.leafs,
  );
  const index = normalizeNumber(
    primary.leafIndex ??
      primary.leaf_index ??
      primary.index ??
      aggregationDetails.leafIndex ??
      aggregationDetails.leaf_index ??
      aggregationDetails.index,
  );
  const rawPath =
    primary.merkleProof ??
    primary.merkle_proof ??
    primary.merklePath ??
    primary.merkle_path ??
    primary.pathElements ??
    primary.path_elements ??
    primary.path ??
    aggregationDetails.merkleProof ??
    aggregationDetails.merkle_proof ??
    aggregationDetails.merklePath ??
    aggregationDetails.merkle_path ??
    aggregationDetails.pathElements ??
    aggregationDetails.path_elements ??
    aggregationDetails.path;
  const leaf = normalizeBytes32(
    primary.leaf ??
      aggregationDetails.leaf ??
      aggregationDetails.statement ??
      aggregationDetails.statementHash ??
      aggregationDetails.statement_hash ??
      primary.statement ??
      primary.statementHash ??
      primary.statement_hash,
  );

  if (!domainId || !aggregationId || !leafCount || !index) {
    return null;
  }

  let merklePath: `0x${string}`[] = [];
  if (Array.isArray(rawPath)) {
    merklePath = (rawPath as unknown[]).map((item) => {
      const normalized = normalizeBytes32(item);
      if (!normalized) {
        throw new Error('Invalid merklePath element');
      }
      return normalized;
    });
  } else if (leafCount !== '1') {
    // For non-singleton trees, proof path must be present.
    return null;
  }

  return {
    domainId,
    aggregationId,
    leafCount,
    index,
    merklePath,
    leaf,
  };
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { proofId } = req.body || {};
  if (!proofId) {
    res.status(400).json({ error: 'Missing required fields' });
    return;
  }

  const { apiKey, apiUrl } = getKurierConfig();
  if (!apiKey) {
    res.status(500).json({ error: 'Server missing KURIER_API_KEY' });
    return;
  }

  try {
    const apiBase = apiUrl.replace(/\/+$/, '').endsWith('/api/v1')
      ? apiUrl.replace(/\/+$/, '')
      : `${apiUrl.replace(/\/+$/, '')}/api/v1`;
    const fetchStatus = async (url: string) => {
      const response = await fetch(url, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await response.json().catch(() => ({}))) as KurierStatusResponse;
      return { response, data };
    };

    const byKey = await fetchStatus(`${apiBase}/job-status/${apiKey}/${proofId}`);
    let byPublic: { response: Response; data: KurierStatusResponse } | null = null;

    if (byKey.response.status === 404) {
      byPublic = await fetchStatus(`${apiBase}/job-status/${proofId}`);
    } else {
      // Some Kurier deployments return a reduced schema on the keyed route.
      // Query public route as secondary source and prefer whichever contains
      // aggregation tuple fields.
      const pubTry = await fetchStatus(`${apiBase}/job-status/${proofId}`);
      if (pubTry.response.ok) byPublic = pubTry;
    }

    if (!byKey.response.ok && (!byPublic || !byPublic.response.ok)) {
      res
        .status(500)
        .json({
          error: `Kurier error keyed=${byKey.response.status} public=${byPublic?.response.status ?? 'n/a'}`,
          keyedBody: byKey.data,
          publicBody: byPublic?.data,
        });
      return;
    }

    const pickStatusRaw = (data: KurierStatusResponse) =>
      data.status ||
      data.state ||
      data.jobStatus ||
      data.data?.status ||
      data.data?.state ||
      data.data?.jobStatus;

    const statusRaw = pickStatusRaw(byKey.data);
    const statusText = typeof statusRaw === 'string' ? statusRaw.toLowerCase() : '';
    if (!statusText.includes('aggregat') && !statusText.includes('final')) {
      const normalized = normalizeKurierStatus(statusRaw);
      res.status(409).json({ error: `Kurier not aggregated: ${normalized}` });
      return;
    }

    // zkVerify domainId (aggregation domain) is NOT the same semantic field as
    // circuit public input domain/app domain. Never fallback to DOMAIN=1 here.
    const fallbackDomainId =
      process.env.KURIER_ZKVERIFY_DOMAIN_ID ||
      process.env.NEXT_PUBLIC_KURIER_ZKVERIFY_DOMAIN_ID;
    const keyedFields = byKey.response.ok
      ? extractAggregationFields(byKey.data, fallbackDomainId)
      : null;
    const publicFields =
      byPublic && byPublic.response.ok
        ? extractAggregationFields(byPublic.data, fallbackDomainId)
        : null;
    const fields = keyedFields || publicFields;
    if (!fields) {
      const keyedPrimary = (byKey.data.data ?? byKey.data) as Record<string, unknown>;
      const publicPrimary = byPublic
        ? ((byPublic.data.data ?? byPublic.data) as Record<string, unknown>)
        : null;
      const keyedStatusRaw = pickStatusRaw(byKey.data);
      const maybeDirectFinalized =
        typeof keyedStatusRaw === 'string' &&
        keyedStatusRaw.toLowerCase().includes('final') &&
        typeof keyedPrimary.txHash === 'string';
      if (maybeDirectFinalized) {
        res.status(409).json({
          error:
            'Kurier direct finalized response has no aggregation tuple. Skip /api/proof-aggregation in direct mode.',
          keyedStatusRaw,
          txHash: keyedPrimary.txHash,
          blockHash: keyedPrimary.blockHash ?? null,
          keyedBody: byKey.data,
        });
        return;
      }
      res.status(422).json({
        error: 'Aggregation proof fields missing from Kurier response',
        keyedAvailableKeys: Object.keys(keyedPrimary ?? {}),
        publicAvailableKeys: publicPrimary ? Object.keys(publicPrimary) : [],
        keyedStatusRaw: keyedStatusRaw ?? null,
        publicStatusRaw: byPublic ? pickStatusRaw(byPublic.data) ?? null : null,
        keyedBody: byKey.data,
        publicBody: byPublic?.data ?? null,
      });
      return;
    }

    res.status(200).json(fields);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'proof-aggregation failed';
    res.status(500).json({ error: message });
  }
}
