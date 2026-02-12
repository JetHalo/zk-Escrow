import type { NextApiRequest, NextApiResponse } from 'next';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createPublicClient, http, parseAbiItem } from 'viem';
import { baseSepolia } from 'viem/chains';

type SyncStateRow = {
  deploy_block: number;
  last_scanned_block: number;
  updated_at: number;
};

type CommitmentRow = {
  commitment: string;
};

type SyncEventRow = {
  started_at: number;
  finished_at: number;
  duration_ms: number;
  status: string;
  error_message: string | null;
};

export type SyncEvent = {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  status: 'ok' | 'error';
  error: string | null;
};

export type SyncResult = {
  commitments: string[];
  commitmentCount: number;
  releasedCount: number;
  deployBlock: string;
  lastScannedBlock: string;
  latestBlock: string;
  lag: number;
  synced: boolean;
  updatedAt: string;
};

export type RunCommitmentSyncResult = {
  result: SyncResult;
  lastSync: SyncEvent | null;
  recentErrors: SyncEvent[];
};

export type IndexerStrategy = 'sqlite' | 'thegraph' | 'hybrid';

type DbLike = {
  exec: (sql: string) => void;
  prepare: (sql: string) => {
    run: (...args: unknown[]) => void;
    get: (...args: unknown[]) => unknown;
    all: (...args: unknown[]) => unknown[];
  };
};

const DEPOSIT_EVENT = parseAbiItem(
  'event Deposited(bytes32 indexed commitment, address indexed recipient, uint256 amount)',
);
const FINALIZED_EVENT = parseAbiItem(
  'event Finalized(bytes32 indexed nullifierHash, address indexed recipient, uint256 amount)',
);

let dbSingleton: DbLike | null = null;
const syncInFlight = new Map<string, Promise<RunCommitmentSyncResult>>();

export const getRpcUrl = () =>
  process.env.INDEXER_RPC_URL ||
  process.env.RPC_URL ||
  process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL ||
  'https://sepolia.base.org';

export const getEscrowAddress = () =>
  (process.env.NEXT_PUBLIC_ESCROW_ADDRESS || '').toLowerCase() as `0x${string}`;

export const getDeployBlock = () => BigInt(process.env.NEXT_PUBLIC_DEPLOY_BLOCK || '0');

export const getIndexerStrategy = (): IndexerStrategy => {
  const raw = (process.env.INDEXER_STRATEGY || 'sqlite').toLowerCase();
  if (raw === 'thegraph') return 'thegraph';
  if (raw === 'hybrid') return 'hybrid';
  return 'sqlite';
};

export const getTheGraphSubgraphUrl = () =>
  process.env.THEGRAPH_SUBGRAPH_URL || process.env.NEXT_PUBLIC_THEGRAPH_SUBGRAPH_URL || '';

export const getChunkSize = () => {
  const raw = Number(process.env.INDEXER_LOG_CHUNK_SIZE || '10');
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 10;
};

export const getTheGraphPageSize = () => {
  const raw = Number(process.env.INDEXER_THEGRAPH_PAGE_SIZE || '1000');
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 1000;
};

export const getDbFilePath = () =>
  path.join(process.cwd(), '.cache', 'commitments', 'indexer.sqlite');

export const ensureDb = async (): Promise<DbLike> => {
  if (dbSingleton) return dbSingleton;

  const file = getDbFilePath();
  const baseDir = path.dirname(file);
  await mkdir(baseDir, { recursive: true });

  const sqlite = await import('node:sqlite');
  const db = new sqlite.DatabaseSync(file);

  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_state (
      escrow_address TEXT PRIMARY KEY,
      deploy_block INTEGER NOT NULL,
      last_scanned_block INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS commitments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      escrow_address TEXT NOT NULL,
      commitment TEXT NOT NULL,
      block_number INTEGER NOT NULL,
      tx_hash TEXT NOT NULL,
      log_index INTEGER NOT NULL,
      recipient TEXT,
      amount_wei TEXT,
      created_at INTEGER NOT NULL,
      UNIQUE(escrow_address, tx_hash, log_index)
    );
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_commitments_lookup
    ON commitments(escrow_address, block_number, log_index);
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS finalized_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      escrow_address TEXT NOT NULL,
      nullifier_hash TEXT NOT NULL,
      recipient TEXT NOT NULL,
      amount_wei TEXT NOT NULL,
      block_number INTEGER NOT NULL,
      tx_hash TEXT NOT NULL,
      log_index INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(escrow_address, tx_hash, log_index)
    );
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_finalized_events_lookup
    ON finalized_events(escrow_address, block_number, log_index);
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      escrow_address TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      finished_at INTEGER NOT NULL,
      duration_ms INTEGER NOT NULL,
      status TEXT NOT NULL,
      error_message TEXT
    );
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sync_events_lookup
    ON sync_events(escrow_address, id DESC);
  `);

  dbSingleton = db as unknown as DbLike;
  return dbSingleton;
};

const formatSyncEvent = (row: SyncEventRow): SyncEvent => ({
  startedAt: new Date(row.started_at).toISOString(),
  finishedAt: new Date(row.finished_at).toISOString(),
  durationMs: row.duration_ms,
  status: row.status === 'error' ? 'error' : 'ok',
  error: row.error_message ?? null,
});

export const recordSyncEvent = ({
  db,
  escrowAddress,
  startedAt,
  finishedAt,
  status,
  errorMessage,
}: {
  db: DbLike;
  escrowAddress: `0x${string}`;
  startedAt: number;
  finishedAt: number;
  status: 'ok' | 'error';
  errorMessage: string | null;
}) => {
  db.prepare(
    `INSERT INTO sync_events
    (escrow_address, started_at, finished_at, duration_ms, status, error_message)
    VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    escrowAddress,
    startedAt,
    finishedAt,
    finishedAt - startedAt,
    status,
    errorMessage,
  );
};

export const getLatestSyncEvent = ({
  db,
  escrowAddress,
}: {
  db: DbLike;
  escrowAddress: `0x${string}`;
}): SyncEvent | null => {
  const row = db
    .prepare(
      `SELECT started_at, finished_at, duration_ms, status, error_message
       FROM sync_events
       WHERE escrow_address = ?
       ORDER BY id DESC
       LIMIT 1`,
    )
    .get(escrowAddress) as SyncEventRow | undefined;
  return row ? formatSyncEvent(row) : null;
};

export const getRecentSyncErrors = ({
  db,
  escrowAddress,
  limit = 5,
}: {
  db: DbLike;
  escrowAddress: `0x${string}`;
  limit?: number;
}): SyncEvent[] => {
  const rows = db
    .prepare(
      `SELECT started_at, finished_at, duration_ms, status, error_message
       FROM sync_events
       WHERE escrow_address = ? AND status = 'error'
       ORDER BY id DESC
       LIMIT ?`,
    )
    .all(escrowAddress, limit) as SyncEventRow[];
  return rows.map(formatSyncEvent);
};

export const syncCommitments = async ({
  db,
  rpcUrl,
  escrowAddress,
  deployBlock,
  shouldReset,
}: {
  db: DbLike;
  rpcUrl: string;
  escrowAddress: `0x${string}`;
  deployBlock: bigint;
  shouldReset: boolean;
}) => {
  const client = createPublicClient({
    chain: baseSepolia,
    transport: http(rpcUrl),
  });
  const latestBlock = await client.getBlockNumber();

  if (shouldReset) {
    db.prepare('DELETE FROM commitments WHERE escrow_address = ?').run(escrowAddress);
    db.prepare('DELETE FROM finalized_events WHERE escrow_address = ?').run(escrowAddress);
    db.prepare('DELETE FROM sync_state WHERE escrow_address = ?').run(escrowAddress);
  }

  const state = db
    .prepare(
      'SELECT deploy_block, last_scanned_block, updated_at FROM sync_state WHERE escrow_address = ?',
    )
    .get(escrowAddress) as SyncStateRow | undefined;

  const zero = BigInt(0);
  const one = BigInt(1);
  const initialLast = deployBlock > zero ? deployBlock - one : zero;
  const lastScanned =
    state && BigInt(state.deploy_block) === deployBlock
      ? BigInt(state.last_scanned_block)
      : initialLast;

  if (!state || BigInt(state.deploy_block) !== deployBlock) {
    db.prepare(
      `INSERT OR REPLACE INTO sync_state
      (escrow_address, deploy_block, last_scanned_block, updated_at)
      VALUES (?, ?, ?, ?)`,
    ).run(
      escrowAddress,
      Number(deployBlock),
      Number(initialLast),
      Date.now(),
    );
  }

  let fromBlock = lastScanned + one;
  if (fromBlock < deployBlock) fromBlock = deployBlock;
  const chunk = BigInt(getChunkSize());

  const insert = db.prepare(
    `INSERT OR IGNORE INTO commitments
    (escrow_address, commitment, block_number, tx_hash, log_index, recipient, amount_wei, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertFinalized = db.prepare(
    `INSERT OR IGNORE INTO finalized_events
    (escrow_address, nullifier_hash, recipient, amount_wei, block_number, tx_hash, log_index, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  while (fromBlock <= latestBlock) {
    const toBlock =
      fromBlock + chunk - one > latestBlock ? latestBlock : fromBlock + chunk - one;

    const logs = await client.getLogs({
      address: escrowAddress,
      event: DEPOSIT_EVENT,
      fromBlock,
      toBlock,
    });

    for (const log of logs) {
      const commitmentArg = log.args.commitment;
      const recipientArg = log.args.recipient;
      const amountArg = log.args.amount;
      if (!commitmentArg || !recipientArg || amountArg === undefined) {
        continue;
      }
      insert.run(
        escrowAddress,
        BigInt(commitmentArg).toString(),
        Number(BigInt(log.blockNumber)),
        log.transactionHash.toLowerCase(),
        Number(log.logIndex),
        String(recipientArg).toLowerCase(),
        BigInt(amountArg).toString(),
        Date.now(),
      );
    }

    const finalizedLogs = await client.getLogs({
      address: escrowAddress,
      event: FINALIZED_EVENT,
      fromBlock,
      toBlock,
    });

    for (const log of finalizedLogs) {
      const nullifierArg = log.args.nullifierHash;
      const recipientArg = log.args.recipient;
      const amountArg = log.args.amount;
      if (!nullifierArg || !recipientArg || amountArg === undefined) {
        continue;
      }
      insertFinalized.run(
        escrowAddress,
        String(nullifierArg).toLowerCase(),
        String(recipientArg).toLowerCase(),
        BigInt(amountArg).toString(),
        Number(BigInt(log.blockNumber)),
        log.transactionHash.toLowerCase(),
        Number(log.logIndex),
        Date.now(),
      );
    }

    db.prepare(
      `UPDATE sync_state
       SET last_scanned_block = ?, updated_at = ?
       WHERE escrow_address = ?`,
    ).run(Number(toBlock), Date.now(), escrowAddress);
    fromBlock = toBlock + one;
  }

  const stateAfter = db
    .prepare(
      'SELECT deploy_block, last_scanned_block, updated_at FROM sync_state WHERE escrow_address = ?',
    )
    .get(escrowAddress) as SyncStateRow | undefined;
  const finalLast = stateAfter
    ? BigInt(stateAfter.last_scanned_block)
    : initialLast;
  const updatedAt = stateAfter?.updated_at
    ? new Date(stateAfter.updated_at).toISOString()
    : new Date().toISOString();

  const rows = db
    .prepare(
      `SELECT commitment
       FROM commitments
       WHERE escrow_address = ?
       ORDER BY block_number ASC, log_index ASC`,
    )
    .all(escrowAddress) as CommitmentRow[];
  const releasedCountRow = db
    .prepare('SELECT COUNT(1) as count FROM finalized_events WHERE escrow_address = ?')
    .get(escrowAddress) as { count?: number } | undefined;
  const commitments = rows.map((row) => row.commitment);
  const lag = latestBlock > finalLast ? Number(latestBlock - finalLast) : 0;

  return {
    commitments,
    commitmentCount: commitments.length,
    releasedCount: Number(releasedCountRow?.count ?? 0),
    deployBlock: deployBlock.toString(),
    lastScannedBlock: finalLast.toString(),
    latestBlock: latestBlock.toString(),
    lag,
    synced: lag === 0,
    updatedAt,
  };
};

export const runCommitmentSync = async ({
  rpcUrl,
  escrowAddress,
  deployBlock,
  shouldReset,
}: {
  rpcUrl: string;
  escrowAddress: `0x${string}`;
  deployBlock: bigint;
  shouldReset: boolean;
}): Promise<RunCommitmentSyncResult> => {
  const key = `${escrowAddress}:${deployBlock.toString()}`;
  if (!shouldReset) {
    const inFlight = syncInFlight.get(key);
    if (inFlight) return inFlight;
  }
  const run = (async () => {
  const db = await ensureDb();
  const startedAt = Date.now();
  try {
    const result = await syncCommitments({
      db,
      rpcUrl,
      escrowAddress,
      deployBlock,
      shouldReset,
    });
    const finishedAt = Date.now();
    recordSyncEvent({
      db,
      escrowAddress,
      startedAt,
      finishedAt,
      status: 'ok',
      errorMessage: null,
    });
    return {
      result,
      lastSync: getLatestSyncEvent({ db, escrowAddress }),
      recentErrors: getRecentSyncErrors({ db, escrowAddress, limit: 5 }),
    };
  } catch (err) {
    const finishedAt = Date.now();
    const message = err instanceof Error ? err.message : 'Commitment sync failed';
    recordSyncEvent({
      db,
      escrowAddress,
      startedAt,
      finishedAt,
      status: 'error',
      errorMessage: message,
    });
    throw err;
  }
  })();
  syncInFlight.set(key, run);
  try {
    return await run;
  } finally {
    if (syncInFlight.get(key) === run) {
      syncInFlight.delete(key);
    }
  }
};

const getCachedSnapshot = async ({
  escrowAddress,
  deployBlock,
  includeCommitments,
}: {
  escrowAddress: `0x${string}`;
  deployBlock: bigint;
  includeCommitments: boolean;
}) => {
  const db = await ensureDb();
  const state = db
    .prepare(
      'SELECT deploy_block, last_scanned_block, updated_at FROM sync_state WHERE escrow_address = ?',
    )
    .get(escrowAddress) as SyncStateRow | undefined;
  const commitmentCountRow = db
    .prepare(
      'SELECT COUNT(1) as count FROM commitments WHERE escrow_address = ?',
    )
    .get(escrowAddress) as { count?: number } | undefined;
  const releasedCountRow = db
    .prepare(
      'SELECT COUNT(1) as count FROM finalized_events WHERE escrow_address = ?',
    )
    .get(escrowAddress) as { count?: number } | undefined;
  const commitmentsRows = includeCommitments
    ? (db
        .prepare(
          `SELECT commitment
           FROM commitments
           WHERE escrow_address = ?
           ORDER BY block_number ASC, log_index ASC`,
        )
        .all(escrowAddress) as CommitmentRow[])
    : [];
  const latestError = getLatestSyncEvent({ db, escrowAddress });
  const recentErrors = getRecentSyncErrors({ db, escrowAddress, limit: 5 });

  const lastScannedBlock = state?.last_scanned_block
    ? BigInt(state.last_scanned_block)
    : deployBlock > 0n
      ? deployBlock - 1n
      : 0n;

  return {
    deployBlock: deployBlock.toString(),
    lastScannedBlock: lastScannedBlock.toString(),
    latestBlock: lastScannedBlock.toString(),
    lag: 0,
    synced: false,
    updatedAt: state?.updated_at
      ? new Date(state.updated_at).toISOString()
      : new Date(0).toISOString(),
    commitmentCount: Number(commitmentCountRow?.count ?? 0),
    releasedCount: Number(releasedCountRow?.count ?? 0),
    commitments: commitmentsRows.map((row) => row.commitment),
    lastSync: latestError,
    recentErrors,
  };
};

type TheGraphDepositRow = {
  commitment: string;
  blockNumber?: string;
  logIndex?: string;
};

type TheGraphCommitmentsResponse = {
  message?: string;
  data?: {
    _meta?: {
      block?: {
        number?: number;
      };
    };
    deposits?: TheGraphDepositRow[];
  };
  errors?: Array<{ message?: string }>;
};

const fetchTheGraphJson = async (
  subgraphUrl: string,
  query: string,
  variables: Record<string, unknown>,
) => {
  const response = await fetch(subgraphUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });
  const payload = (await response.json()) as TheGraphCommitmentsResponse;
  if (!response.ok) {
    throw new Error(`The Graph request failed: ${response.status}`);
  }
  if (!payload.data) {
    throw new Error(payload.message || 'The Graph returned empty data');
  }
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    throw new Error(payload.errors[0]?.message || 'The Graph query failed');
  }
  return payload;
};

const normalizeCommitment = (raw: string) => {
  if (raw.startsWith('0x') || raw.startsWith('0X')) {
    return BigInt(raw).toString();
  }
  return BigInt(raw).toString();
};

export const runTheGraphSync = async ({
  subgraphUrl,
  escrowAddress,
  deployBlock,
}: {
  subgraphUrl: string;
  escrowAddress: `0x${string}`;
  deployBlock: bigint;
}): Promise<RunCommitmentSyncResult> => {
  const pageSize = getTheGraphPageSize();
  const commitments: string[] = [];
  let releasedCount = 0;
  let skip = 0;
  let indexedBlock = deployBlock > 0n ? deployBlock - 1n : 0n;

  while (true) {
    const page = await fetchTheGraphJson(
      subgraphUrl,
      `
      query Commitments($escrow: String!, $first: Int!, $skip: Int!) {
        _meta {
          block {
            number
          }
        }
        deposits(
          where: { escrow: $escrow }
          first: $first
          skip: $skip
          orderBy: blockNumber
          orderDirection: asc
        ) {
          commitment
          blockNumber
          logIndex
        }
      }
      `,
      {
        escrow: escrowAddress.toLowerCase(),
        first: pageSize,
        skip,
      },
    );

    const metaBlock = page.data?._meta?.block?.number;
    if (typeof metaBlock === 'number' && Number.isFinite(metaBlock)) {
      indexedBlock = BigInt(metaBlock);
    }

    const rows = page.data?.deposits || [];
    for (const row of rows) {
      if (!row.commitment) continue;
      commitments.push(normalizeCommitment(row.commitment));
    }

    if (rows.length < pageSize) break;
    skip += pageSize;
  }

  let finalizedSkip = 0;
  try {
    while (true) {
      const page = await fetchTheGraphJson(
        subgraphUrl,
        `
        query Finalizations($escrow: String!, $first: Int!, $skip: Int!) {
          finalizations(
            where: { escrow: $escrow }
            first: $first
            skip: $skip
            orderBy: blockNumber
            orderDirection: asc
          ) {
            id
          }
        }
        `,
        {
          escrow: escrowAddress.toLowerCase(),
          first: pageSize,
          skip: finalizedSkip,
        },
      );
      const data = page.data as { finalizations?: Array<{ id: string }> } | undefined;
      const rows = data?.finalizations || [];
      releasedCount += rows.length;
      if (rows.length < pageSize) break;
      finalizedSkip += pageSize;
    }
  } catch (err) {
    // Keep deposits available even if finalizations query is not available yet on subgraph.
    console.warn('[commitments] finalizations query unavailable:', err);
  }

  let latestBlock = indexedBlock;
  try {
    const rpcUrl = getRpcUrl();
    const client = createPublicClient({
      chain: baseSepolia,
      transport: http(rpcUrl),
    });
    latestBlock = await client.getBlockNumber();
  } catch {
    latestBlock = indexedBlock;
  }

  if (indexedBlock < deployBlock) {
    indexedBlock = deployBlock > 0n ? deployBlock - 1n : 0n;
  }
  const lag = latestBlock > indexedBlock ? Number(latestBlock - indexedBlock) : 0;

  return {
    result: {
      commitments,
      commitmentCount: commitments.length,
      releasedCount,
      deployBlock: deployBlock.toString(),
      lastScannedBlock: indexedBlock.toString(),
      latestBlock: latestBlock.toString(),
      lag,
      synced: lag === 0,
      updatedAt: new Date().toISOString(),
    },
    lastSync: null,
    recentErrors: [],
  };
};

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
  const statusOnly = req.query.statusOnly === '1';

  if (!escrowAddress || !escrowAddress.startsWith('0x')) {
    res.status(500).json({ error: 'Missing NEXT_PUBLIC_ESCROW_ADDRESS' });
    return;
  }
  if (!subgraphUrl) {
    res.status(500).json({
      error:
        'Missing THEGRAPH_SUBGRAPH_URL (or NEXT_PUBLIC_THEGRAPH_SUBGRAPH_URL) for The Graph indexer.',
    });
    return;
  }

  const sendSuccess = ({ result, lastSync, recentErrors }: RunCommitmentSyncResult) => {
    res.status(200).json({
      escrowAddress,
      deployBlock: result.deployBlock,
      lastScannedBlock: result.lastScannedBlock,
      latestBlock: result.latestBlock,
      lag: result.lag,
      synced: result.synced,
      updatedAt: result.updatedAt,
      commitmentCount: result.commitmentCount,
      releasedCount: result.releasedCount,
      storage: 'thegraph',
      commitments: statusOnly ? [] : result.commitments,
      lastSync,
      recentErrors,
      resetIgnored: req.query.reset === '1' ? true : undefined,
    });
  };

  try {
    const graphResult = await runTheGraphSync({
      subgraphUrl,
      escrowAddress,
      deployBlock,
    });
    sendSuccess(graphResult);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'The Graph sync failed';
    res.status(500).json({
      error: message,
      storage: 'thegraph',
      commitments: [],
      commitmentCount: 0,
      releasedCount: 0,
      lastScannedBlock: '0',
      latestBlock: '0',
      lag: 0,
      synced: false,
      updatedAt: new Date(0).toISOString(),
      deployBlock: deployBlock.toString(),
      escrowAddress,
    });
  }
}
