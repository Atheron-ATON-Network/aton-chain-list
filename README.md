# ATON Chain List

The EVM networks ATON Wallet can add. One file per network in `chains/`, named by its chain id.

## Rules

- The list only adds networks. It never replaces or reorders the RPCs ATON Wallet pins for ATON (28667), Base (8453) or Ethereum (1).
- Every entry passes `npm run check` (the rules in `schema.json`): https only, no shared chain id or name.
- A network starts as `submitted`. An automated RPC probe checks it; a human maintainer approves every promotion to `supported`. CI never merges.
- Icons are PNG or WebP, re-encoded on intake.
- The published list is signed with a key held off CI. This repository holds no secrets.

## Add a network

Open a pull request that adds `chains/<chainId>.json` with `"status": "submitted"`. Run `npm test` and `npm run check` first.
