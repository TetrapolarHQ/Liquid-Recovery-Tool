# Tetrapolar Tools

Tooling for Tetrapolar's Liquid (L-USDT) 2-of-3 multisig escrow:
- A generic offline single-file HTML PSET signer (signs with ANY cosigner's seed — TP, buyer, or seller).
- An online buyer/seller recovery web app (`artifacts/recovery-tool`) for self-recovering escrow funds via the 2-of-2 buyer+seller path when TP is unavailable.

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
  - Now party-neutral: copy/labels say "your key/seed"; logic keys off the signer's own fingerprint (`hasMine`).
- `artifacts/recovery-tool/` — online buyer/seller recovery web app (react-vite artifact, served at `/`)
  - `src/lib/recovery.ts` — all escrow logic: descriptor normalization (raw or JSON backup → multipath), live scan, full-sweep PSET build, combine→finalize→broadcast. Single in-memory session.
  - `src/lib/lwk.ts` — browser `lwk_wasm` loader: Vite `?url` asset + manual `WebAssembly.instantiate` into the `_bg.js` glue (base-path/GitHub-Pages safe).
  - `src/App.tsx` — 4-step wizard UI; `public/offline-signer.html` is the copied signer build.

## Architecture decisions

- The PSET signer is a standalone single-file HTML deliverable (opens by double-click, air-gapped). It is intentionally NOT a Replit artifact/workflow — there is no server and no preview.
- Signing engine is `lwk_wasm` (Liquid Wallet Kit). The WASM (~9.3 MiB) is base64-inlined and instantiated from in-memory bytes via the wasm-bindgen bundler glue, so the bundle makes zero runtime network calls. A strict CSP (`connect-src 'none'`) enforces this.
- `lwk_wasm` 0.17.2's `Signer(mnemonic, network)` does NOT apply a BIP39 passphrase, and `psetDetails()` needs the full multisig descriptor. So signed-input counting + zero-match detection are done by a small in-house PSET binary parser that needs only the mnemonic; the optional descriptor enables an extra LWK-native cross-check.

## Product

Two tools for Tetrapolar's Liquid (L-USDT) 2-of-3 escrow:

1. **Offline signer** (`tools/liquid-pset-signer`) — a pure "PSET in → signed PSET out" tool for ANY cosigner (TP, buyer, or seller). Paste a BIP39 mnemonic and a Liquid PSET, click Sign, copy back the PSET with your partial SIGHASH_ALL signature(s). Reports your fingerprint and the signed-input count, and errors loudly if no input carries your key-origin. Never finalizes, combines, broadcasts, blinds, or touches the network.

2. **Recovery tool** (`artifacts/recovery-tool`) — an online, static, normie-friendly web app for the buyer+seller to self-recover escrow funds when TP is unavailable, using only the primary 2-of-2 path (no third key, no timelock). Steps: import descriptor/backup → scan (balance/UTXOs) → enter receiving address → build sweep PSET → (download offline signer, both parties sign) → combine 2 signed PSETs → broadcast. In-memory only, "Clear everything" button, overridable Esplora endpoint, loud errors. The only network calls are scan + broadcast.

**Out of scope** for the recovery tool: the 2-of-3 dispute branch and the timelock recovery branch (`after(3913324)`).

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
