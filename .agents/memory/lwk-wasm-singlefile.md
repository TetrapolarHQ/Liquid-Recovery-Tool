---
name: lwk_wasm single-file offline signer
description: Non-obvious constraints of lwk_wasm (Liquid Wallet Kit WASM) and how to bundle it into one offline HTML file.
---

# lwk_wasm offline single-file signing

Covers `tools/liquid-pset-signer/` (Liquid PSET signer for Tetrapolar's escrow key).

## Engine constraints (lwk_wasm 0.17.2, latest on npm)
- `new Signer(mnemonic, network)` is the ONLY constructor. It does **not** apply a BIP39 passphrase and there is no xprv/seed constructor. A passphrase entered in the UI cannot be honored by the engine — rely on showing `signer.fingerprint()` + a hard zero-match error as the safety net, and warn the operator.
- `Wollet.psetDetails(pset)` (the clean way to list signed/missing fingerprints) requires the FULL multisig descriptor, which a single co-signer usually lacks. So count signed inputs + detect key-origin yourself by parsing the PSET.
- `signer.sign(pset)` consumes (frees) the Pset; pass a freshly constructed `new Pset(b64)` and read the original from its base64 string, not the freed object.

## Bundling to one offline HTML
- The npm package ships only the wasm-bindgen **bundler target** (`lwk_wasm.js` does `import * as wasm from "./lwk_wasm_bg.wasm"`). Do NOT import the main entry — Vite would emit a separate .wasm.
- Instead import the glue `lwk_wasm/lwk_wasm_bg.js`, base64-inline the .wasm, then at runtime: `WebAssembly.instantiate(bytes, { "./lwk_wasm_bg.js": bg })` → `bg.__wbg_set_wasm(instance.exports)` → `instance.exports.__wbindgen_start()`. The wasm imports ONLY from `./lwk_wasm_bg.js` and exports its own memory.
- Build with `vite` + `vite-plugin-singlefile`; a generator script emits `src/wasm-inline.js` (`export const wasmBase64 = ...`). Result ~13 MB HTML, double-clickable, no network.
- Enforce offline with CSP meta: `connect-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'`. `wasm-unsafe-eval` is required for `WebAssembly.instantiate`.

## PSET parsing (descriptor-free)
- Elements PSET = `magic("pset\xff") | global map | input maps | output maps`; maps are `<compactSize keylen><key><compactSize vallen><val>` records terminated by a 0x00 keylen.
- Per-input standard PSBT key types reused by Elements: `0x02` = partial sig (value = DER sig || sighash byte; ALL ⇒ last byte 0x01), `0x06` = bip32 derivation (value = 4-byte master fingerprint || LE path). Elements-specific data is under proprietary `0xfc` keys (ignore).
- Count inputs that gained a partial sig (signed count); an input "carries TP's key-origin" iff a 0x06 value starts with TP's fingerprint bytes. Use `pset.inputs().length` (from lwk) as the authoritative input count.

**Why:** these facts aren't in the package README/d.ts in a usable way and cost real investigation; they gate any correct offline Liquid signer build.
