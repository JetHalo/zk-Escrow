# Escrow Subgraph (Base Sepolia)

This subgraph indexes `Deposited` and `Finalized` events from `ZKEscrowRelease`.

## 1) Install

```bash
cd /Users/jethalo/projects/examples/.worktrees/escrow/indexer/subgraph
npm install
```

## 2) Configure

Uses values from:

- `/Users/jethalo/projects/examples/.worktrees/escrow/contracts/.env`
- `/Users/jethalo/projects/examples/.worktrees/escrow/apps/web/.env.local`
- shell env (highest priority)

Required values:

- `NEXT_PUBLIC_ESCROW_ADDRESS` (or `SUBGRAPH_ESCROW_ADDRESS`)
- `NEXT_PUBLIC_DEPLOY_BLOCK` (or `SUBGRAPH_START_BLOCK`)

Optional:

- `SUBGRAPH_NETWORK` (default: `base-sepolia`)

Generate subgraph.yaml:

```bash
npm run render
```

## 3) Build

```bash
npm run codegen
npm run build
```

## 4) Deploy to The Graph Studio

Set env:

```bash
export GRAPH_DEPLOY_KEY=<your_studio_deploy_key>
export SUBGRAPH_SLUG=<your_studio_subgraph_slug>
```

Run:

```bash
npm run auth
npm run deploy
```

If you run commands manually, use:

```bash
graph auth "$GRAPH_DEPLOY_KEY"
graph deploy "$SUBGRAPH_SLUG" subgraph.yaml \
  --node https://api.studio.thegraph.com/deploy/ \
  --deploy-key "$GRAPH_DEPLOY_KEY"
```

Then copy the Studio Query URL and set in:

`/Users/jethalo/projects/examples/.worktrees/escrow/apps/web/.env.local`

```env
INDEXER_STRATEGY=thegraph
THEGRAPH_SUBGRAPH_URL=<studio_query_url>
```

Use `INDEXER_STRATEGY=hybrid` if you want automatic SQLite fallback.
