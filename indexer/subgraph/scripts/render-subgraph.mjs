import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const subgraphDir = path.resolve(here, '..');
const rootDir = path.resolve(subgraphDir, '..', '..');

const envPaths = [
  path.join(rootDir, 'contracts', '.env'),
  path.join(rootDir, 'apps', 'web', '.env.local'),
];

const readEnv = (file) => {
  if (!fs.existsSync(file)) return {};
  const out = {};
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx <= 0) continue;
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    out[key] = value;
  }
  return out;
};

const merged = Object.assign({}, ...envPaths.map(readEnv), process.env);

const network = merged.SUBGRAPH_NETWORK || 'base-sepolia';
const escrowAddress =
  merged.SUBGRAPH_ESCROW_ADDRESS || merged.NEXT_PUBLIC_ESCROW_ADDRESS || '';
const startBlock =
  merged.SUBGRAPH_START_BLOCK || merged.NEXT_PUBLIC_DEPLOY_BLOCK || '0';

if (!escrowAddress || !/^0x[0-9a-fA-F]{40}$/.test(escrowAddress)) {
  console.error(
    'Missing escrow address. Set SUBGRAPH_ESCROW_ADDRESS or NEXT_PUBLIC_ESCROW_ADDRESS.',
  );
  process.exit(1);
}
if (!/^\d+$/.test(String(startBlock))) {
  console.error('Invalid start block. Set SUBGRAPH_START_BLOCK as an integer.');
  process.exit(1);
}

const templatePath = path.join(subgraphDir, 'subgraph.template.yaml');
const outPath = path.join(subgraphDir, 'subgraph.yaml');
let yaml = fs.readFileSync(templatePath, 'utf8');
yaml = yaml
  .replaceAll('__NETWORK__', network)
  .replaceAll('__ESCROW_ADDRESS__', escrowAddress)
  .replaceAll('__START_BLOCK__', String(startBlock));

fs.writeFileSync(outPath, yaml);
console.log(`Wrote ${outPath}`);
console.log(`network=${network}`);
console.log(`escrow=${escrowAddress}`);
console.log(`startBlock=${startBlock}`);
