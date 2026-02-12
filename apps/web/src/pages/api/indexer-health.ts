import type { NextApiRequest, NextApiResponse } from 'next';
import {
  getDeployBlock,
  getEscrowAddress,
  getTheGraphSubgraphUrl,
  runTheGraphSync,
} from './commitments';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const escrowAddress = getEscrowAddress();
  const deployBlock = getDeployBlock();
  const subgraphUrl = getTheGraphSubgraphUrl();

  if (!escrowAddress || !escrowAddress.startsWith('0x')) {
    res.status(500).json({ error: 'Missing NEXT_PUBLIC_ESCROW_ADDRESS' });
    return;
  }
  if (!subgraphUrl) {
    res.status(500).json({
      ok: false,
      error:
        'Missing THEGRAPH_SUBGRAPH_URL (or NEXT_PUBLIC_THEGRAPH_SUBGRAPH_URL) for The Graph indexer.',
      storage: 'thegraph',
    });
    return;
  }

  try {
    const graphResult = await runTheGraphSync({
      subgraphUrl,
      escrowAddress,
      deployBlock,
    });

    res.status(200).json({
      ok: true,
      storage: 'thegraph',
      endpoint: subgraphUrl,
      escrowAddress,
      deployBlock: graphResult.result.deployBlock,
      indexer: {
        commitmentCount: graphResult.result.commitmentCount,
        releasedCount: graphResult.result.releasedCount,
        lastScannedBlock: graphResult.result.lastScannedBlock,
        latestBlock: graphResult.result.latestBlock,
        lag: graphResult.result.lag,
        synced: graphResult.result.synced,
        updatedAt: graphResult.result.updatedAt,
      },
      lastSync: graphResult.lastSync,
      recentErrors: graphResult.recentErrors,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Indexer health failed';
    res.status(500).json({
      ok: false,
      error: message,
      storage: 'thegraph',
      endpoint: subgraphUrl,
      escrowAddress,
    });
  }
}
