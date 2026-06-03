# Tetrapolar Liquid Escrow Tools

Two browser-based, server-free tools for recovering funds from a **Tetrapolar
Liquid (L-USDT) 2-of-3 multisig escrow** using only the **buyer and seller**
keys — no Tetrapolar (service) key and no timelock required.

- **Recovery tool** (`artifacts/recovery-tool`) — an online, static web app that
  walks the buyer and seller through self-recovering escrowed funds via the
  primary 2-of-2 path. It scans the wallet, builds a sweep transaction, combines
  the two signatures, and broadcasts.
- **Offline signer** (`tools/liquid-pset-signer`) — a single, self-contained
  HTML file that any cosigner opens (by double-click, fully air-gapped) to sign a
  Liquid PSET with their seed phrase. It never touches the network.

> ⚠️ **This software moves real money on the Liquid Network.** Read the code,
> test with small amounts first, and make sure you understand every step before
> you broadcast. It is provided **as is, with no warranty** — see
> [LICENSE](./LICENSE).

## How recovery works

The recovery tool is a four-step wizard:

1. **Load the escrow wallet.** Paste the wallet descriptor or the wallet backup
   `.json`. The tool merges the external/internal derivation chains into one
   multipath descriptor and scans the Liquid network, showing the balance,
   UTXOs, transaction history, and the wallet's own deposit address.
2. **Build the sweep transaction.** Enter the destination Liquid address. The
   tool builds an unsigned, blinded PSET that sweeps the **entire** wallet —
   every asset (USDt, L-BTC, anything else) — to that one address.
3. **Sign offline (buyer & seller).** Download the offline signer. The buyer and
   seller each open it on their own machine, paste their seed phrase and the
   PSET, and get back a signed PSET.
4. **Combine & broadcast.** Paste both signed PSETs. The tool merges the two
   signatures and broadcasts the finalized transaction.

Because every Liquid transaction pays its fee in L-BTC, even a pure-USDt sweep
needs a small amount of L-BTC in the wallet. If the wallet holds another asset
but no L-BTC, step 1 warns and shows the deposit address to top up.

## Security model

- **Runs entirely in your browser.** No backend, no database, no accounts.
  Nothing is persisted — all state lives in memory and a **Clear everything**
  button drops it. The only network calls are reading the wallet balance (scan)
  and broadcasting the final transaction, both via a Liquid Esplora endpoint
  (Blockstream by default, overridable in advanced options).
- **Signing happens offline.** Seed phrases are only ever entered into the
  separate, downloadable signer — never into the online app.
- **The signer makes zero network calls.** It base64-inlines the `lwk_wasm`
  (Liquid Wallet Kit) engine into one HTML file and enforces a strict
  `connect-src 'none'` Content-Security-Policy, so it works fully air-gapped.
- **Broadcast is bound to the sweep you reviewed.** The recovery tool refuses to
  broadcast any PSET that is not a signed copy of the exact transaction it built
  in step 2 (it checks the BIP-370 unique id and merges signatures onto its own
  template). A stale or substituted transaction cannot be sent by mistake.

## Run it yourself

Prerequisites: **Node.js 24+** and **pnpm 10+**.

```bash
pnpm install
```

### Recovery tool (web app)

```bash
# Dev server (defaults to http://localhost:5173/)
pnpm --filter @workspace/recovery-tool run dev

# Type-check
pnpm --filter @workspace/recovery-tool run typecheck

# Production static build → artifacts/recovery-tool/dist/public
pnpm --filter @workspace/recovery-tool run build
```

Two optional environment variables control the build/serve:

- `BASE_PATH` — the path the app is served under (default `/`). For a GitHub
  Pages project site set it to `/<repo-name>/`.
- `PORT` — the dev/preview server port (default `5173`).

### Offline signer (single HTML file)

```bash
# Build the self-contained signer → tools/liquid-pset-signer/dist/index.html
pnpm --filter @workspace/liquid-pset-signer run bundle
```

The signer that ships inside the recovery tool lives at
`artifacts/recovery-tool/public/offline-signer.html`. After rebuilding the
signer, refresh that copy:

```bash
cp tools/liquid-pset-signer/dist/index.html \
   artifacts/recovery-tool/public/offline-signer.html
```

## Deploy to GitHub Pages

A workflow at [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml)
builds the recovery tool and publishes it to GitHub Pages on every push to
`main`.

To enable it on a fresh fork:

1. Push this repository to GitHub.
2. Go to **Settings → Pages → Build and deployment** and set **Source** to
   **GitHub Actions**.
3. Push to `main` (or run the workflow manually from the **Actions** tab).

The workflow builds with `BASE_PATH=/<repo-name>/` automatically, so the app and
the bundled offline signer resolve correctly under the project-site subpath. It
also rebuilds the offline signer from source on each deploy, so the shipped
signer never drifts from `tools/liquid-pset-signer`. The site will be served at
`https://<your-user>.github.io/<repo-name>/`.

> If you instead host this from a **user/org Pages site**
> (`https://<user>.github.io/`, served from the domain root), the base path
> should be `/` — edit the `BASE_PATH` in the workflow accordingly.

A separate [CI workflow](./.github/workflows/ci.yml) type-checks the workspace
and verifies the build on every pull request.

## Project layout

```
artifacts/recovery-tool/   # the online recovery web app (React + Vite, static)
tools/liquid-pset-signer/  # the offline single-file HTML PSET signer
```

This is a pnpm workspace. The recovery tool's escrow logic lives in
`artifacts/recovery-tool/src/lib/recovery.ts`; see
[`artifacts/recovery-tool/README.md`](./artifacts/recovery-tool/README.md) for
its internals.

## Scope

**In scope:** the primary recovery path — Tetrapolar is unavailable and the
buyer + seller (2-of-2) sweep the wallet, with no third key and no timelock.

**Out of scope:** the 2-of-3 dispute branch and the timelock recovery branch.

## License

[MIT](./LICENSE) © 2026 Tetrapolar.
