# Tetrapolar Tools

Offline tooling for Tetrapolar's Liquid (L-USDT) 2-of-3 multisig escrow. Currently: a single-file HTML PSET signer for Tetrapolar's service key.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `tools/liquid-pset-signer/` — offline single-file HTML PSET signer (not an artifact; build-only static output)
  - `src/main.js` — UI logic and signing/verification flow
  - `src/lwk-loader.js` — instantiates `lwk_wasm` from the base64-inlined binary
  - `src/pset-inspect.js` — descriptor-free PSET parser (counts partial sigs, detects key-origin)
  - `scripts/gen-wasm-inline.mjs` — emits `src/wasm-inline.js` (base64 of `lwk_wasm_bg.wasm`)
  - Build: `pnpm --filter @workspace/liquid-pset-signer run bundle` → `dist/index.html`

## Architecture decisions

- The PSET signer is a standalone single-file HTML deliverable (opens by double-click, air-gapped). It is intentionally NOT a Replit artifact/workflow — there is no server and no preview.
- Signing engine is `lwk_wasm` (Liquid Wallet Kit). The WASM (~9.3 MiB) is base64-inlined and instantiated from in-memory bytes via the wasm-bindgen bundler glue, so the bundle makes zero runtime network calls. A strict CSP (`connect-src 'none'`) enforces this.
- `lwk_wasm` 0.17.2's `Signer(mnemonic, network)` does NOT apply a BIP39 passphrase, and `psetDetails()` needs the full multisig descriptor. So signed-input counting + zero-match detection are done by a small in-house PSET binary parser that needs only the mnemonic; the optional descriptor enables an extra LWK-native cross-check.

## Product

A pure "PSET in → signed PSET out" tool for Tetrapolar's escrow service key: paste a BIP39 mnemonic and a Liquid PSET, click Sign, copy back the PSET with TP's partial SIGHASH_ALL signature(s). It reports TP's fingerprint and the signed-input count, and errors loudly if no input carries TP's key-origin. It never finalizes, combines, broadcasts, blinds, or touches the network.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
