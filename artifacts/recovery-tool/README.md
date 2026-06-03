# Liquid Escrow Recovery Tool

A static, open-sourceable web app that lets the **buyer and seller** of a
Tetrapolar Liquid (L-USDT) 2-of-3 escrow self-recover funds when Tetrapolar is
unavailable. It uses only the primary 2-of-2 buyer+seller path — no third
(service) key and no timelock.

Everything runs in the browser. There is no backend, no database, and nothing is
persisted: state lives in memory and a **Clear everything** button drops it. The
only network calls are reading the wallet balance and broadcasting the final
transaction, both via a Liquid Esplora endpoint (default: Blockstream).

## The flow

1. **Load the escrow wallet** — paste the wallet descriptor or the wallet backup
   `.json`. The tool merges the external/internal chains into a single multipath
   descriptor and scans the Liquid network for funds, showing balance, UTXOs,
   and transaction history. It also shows the wallet's own deposit address: if
   the wallet holds an asset like USDt but has no L-BTC, every Liquid transaction
   pays its fee in L-BTC, so a small amount must be sent to this address (and
   confirmed) before a sweep can be built. The tool warns prominently in that
   case.
2. **Build the sweep transaction** — enter the destination Liquid address. The
   tool builds an unsigned, blinded PSET that sweeps the entire wallet (every
   asset) to that address.
3. **Sign offline (buyer & seller)** — download the offline signer (a single
   self-contained HTML file). The buyer and seller each open it on their own
   machine, paste their seed phrase + the PSET, and get back a signed PSET.
4. **Combine & broadcast** — paste both signed PSETs. The tool verifies each one
   is a signed copy of the exact sweep built in step 2 (matching its BIP-370
   unique id), merges the two signatures onto that transaction, finalizes, and
   broadcasts. It refuses to broadcast a PSET that does not match the sweep, so a
   stale or substituted transaction cannot be sent by mistake.

## Run

```bash
pnpm --filter @workspace/recovery-tool run dev        # dev server
pnpm --filter @workspace/recovery-tool run typecheck  # typecheck
pnpm --filter @workspace/recovery-tool run build      # static build → dist/public
```

The offline signer shipped in `public/offline-signer.html` is the built output of
`tools/liquid-pset-signer`. To refresh it after changing the signer:

```bash
pnpm --filter @workspace/liquid-pset-signer run bundle
cp tools/liquid-pset-signer/dist/index.html artifacts/recovery-tool/public/offline-signer.html
```

## How it works

- Signing engine is `lwk_wasm` (Liquid Wallet Kit). The wasm is loaded in the
  browser from the Vite-emitted asset via `?url` + manual
  `WebAssembly.instantiate` (see `src/lib/lwk.ts`), wired into the wasm-bindgen
  `_bg.js` glue. Vite's `base` is honored, so the build is safe to host under a
  subpath (e.g. GitHub Pages). `lwk_wasm` is excluded from Vite dep
  pre-bundling.
- All escrow logic lives in `src/lib/recovery.ts`: descriptor normalization
  (raw or JSON backup → multipath), live scan, full-sweep PSET construction,
  and combine→finalize→broadcast. It keeps a single in-memory session and never
  holds wasm objects in React state.

## Scope

In scope: the primary recovery path (TP gone, 2-of-2 buyer+seller, no timelock).
Out of scope: the 2-of-3 dispute branch and the timelock recovery branch
(`after(...)`).
