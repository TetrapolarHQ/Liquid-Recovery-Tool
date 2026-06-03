---
name: lwk_wasm in a served Vite app + Liquid escrow recovery
description: How to load lwk_wasm in a browser Vite/React app (vs the offline single-file pattern) and the descriptor-merge / sweep / combine flow for 2-of-2 Liquid escrow recovery.
---

# Browser lwk_wasm loading (served Vite app)

For a SERVED app (not the offline single-file signer), do NOT base64-inline the
wasm. Load it as a Vite asset and instantiate manually:

- `import type * as LwkTypes from "lwk_wasm"` — types only, fully erased, so the
  bundler-target main module's auto-init never runs.
- `import * as bgRaw from "lwk_wasm/lwk_wasm_bg.js"` — runtime glue (no auto-init,
  no static wasm import). Needs `declare module "lwk_wasm/lwk_wasm_bg.js";` since
  the submodule ships no `.d.ts`.
- `import wasmUrl from "lwk_wasm/lwk_wasm_bg.wasm?url"` — Vite emits a hashed asset
  and honors `base`, so the build is safe under a subpath (GitHub Pages).
- Instantiate: `fetch(wasmUrl)` → `WebAssembly.instantiate(buf, {"./lwk_wasm_bg.js": bg})`
  → `bg.__wbg_set_wasm(instance.exports)` → `instance.exports.__wbindgen_start()`.
- Add `optimizeDeps: { exclude: ["lwk_wasm"] }` to vite config.

**Why:** the main `lwk_wasm.js` is a bundler-target module that statically imports
the `.wasm`; importing it for values breaks under Vite. The `_bg.js` glue + a
manually-instantiated wasm avoids that and works in both dev and prod build.
Verified end-to-end in a real browser (wasm load + live scan).

# 2-of-2 Liquid escrow recovery flow (lwk_wasm 0.17.2)

- **Descriptor merge:** a wallet backup `.json` has `descriptor` (`.../0/*`) and
  `change_descriptor` (`.../1/*`). Reconstruct a single multipath descriptor by
  taking the external one and replacing every `/0/*` → `/<0;1>/*`. Strip any
  trailing `#checksum` first (merge invalidates it; LWK recomputes). Works for
  multi-branch descriptors (e.g. `or_d(multi(...),and_v(...,after(N)))`) — every
  key's `/0/*` is replaced. `new WolletDescriptor(merged)` then parses.
- **Scan:** `network.defaultEsploraClient().fullScan(wollet)` (or
  `new EsploraClient(network,url,false,4,false)` for a custom endpoint) →
  `wollet.applyUpdate(update)`. Slow (~20-40s).
- **Full sweep PSET:** for each non-policy asset `addRecipient(addr, BigInt(amt), AssetId.fromString(asset))`;
  then `drainLbtcWallet().drainLbtcTo(addr)`; optional `feeRate(n)`; `finish(wollet)`
  returns a blinded PSET. If the wallet has too little L-BTC for fees, `finish`
  throws — surface it loudly.
- **Combine + broadcast:** `psetA.combine(psetB)` mutates psetA in place (returns
  void); `wollet.finalize(psetA)`; `client.broadcast(finalized)` → Txid.
- **Fund-safety binding (critical):** never combine/broadcast whatever signed PSETs
  the user pastes. Keep the unsigned sweep you built and combine signatures ONTO
  that stored template; reject any pasted PSET whose `pset.uniqueId().toString()`
  (BIP-370 id) differs from the template's. uniqueId is stable across signed copies
  of the same tx but changes if any input/output differs, so this blocks a
  stale/substituted/malicious transaction from being broadcast.
- **Decode a sweep PSET for a human preview:** `wollet.psetDetails(new Pset(b64)).balance()`
  → `.recipients()` gives the outputs leaving the wallet, each with `.asset()` /
  `.value()` (bigint|undefined) / `.address()` (Address|undefined); `.fee()` gives
  the network fee (policy asset). Self-built sweeps retain the explicit amounts so
  values resolve. Show this both after build and again (unchanged) before broadcast.
- L-BTC policy asset id = `6f0279...526d`; L-USDT = `ce0919...7bd2` (both 8 decimals).
