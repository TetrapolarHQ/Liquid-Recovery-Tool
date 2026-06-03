// Pure signing + verification logic. No DOM, no rendering — takes the
// initialized lwk_wasm namespace plus trimmed string inputs and returns a
// structured result describing the outcome, so it can be unit-tested in Node.
//
// Throws an Error for invalid inputs (empty/invalid mnemonic or PSET). All
// expected outcomes are returned as a result with a discriminating `kind`:
//   "no-key-origin"   no input carries your fingerprint — nothing signed.
//   "no-new-sigs"     your key matched but no new signature was added (already signed).
//   "non-sighash-all" a new signature was not SIGHASH_ALL — output discarded.
//   "signed"          one or more inputs newly signed with SIGHASH_ALL.

import { hexToBytes } from "./encoding.js";
import { inspectPsetInputs } from "./pset-inspect.js";

// A PSBT ECDSA partial signature is DER signature || sighash byte; ALL = 0x01.
const SIGHASH_ALL_SUFFIX = "01";

export function signPset(lwk, { mnemonicStr, descriptorStr, psetIn }) {
  const { Mnemonic, Network, Signer, Pset } = lwk;

  if (!mnemonicStr) throw new Error("Enter your BIP39 mnemonic (seed).");
  if (!psetIn) throw new Error("Paste the Liquid PSET (base64) to sign.");

  const network = Network.mainnet();

  let mnemonic;
  try {
    mnemonic = new Mnemonic(mnemonicStr);
  } catch (e) {
    throw new Error("Invalid BIP39 mnemonic: " + (e?.message || e));
  }

  const signer = new Signer(mnemonic, network);
  const fingerprint = signer.fingerprint();
  const fpBytes = hexToBytes(fingerprint);

  let psetForCount;
  try {
    psetForCount = new Pset(psetIn);
  } catch (e) {
    throw new Error("Invalid PSET base64: " + (e?.message || e));
  }
  const inputCount = psetForCount.inputs().length;

  // Inspect the unsigned PSET (offline, no descriptor needed).
  const before = inspectPsetInputs(psetIn, fpBytes, inputCount);
  const matching = before.filter((i) => i.hasKeyOrigin).length;

  // Hard requirement: if no input carries your key-origin, never sign.
  if (matching === 0) {
    return { kind: "no-key-origin", fingerprint, matching: 0, signedB64: null, descriptorCheck: null };
  }

  // Sign (consumes the Pset, so pass a fresh one), then diff against the input.
  const signedB64 = signer.sign(new Pset(psetIn)).toString();
  const after = inspectPsetInputs(signedB64, fpBytes, inputCount);
  const { signedInputs, nonSighashAll } = diffSignatures(before, after);

  if (signedInputs === 0) {
    return {
      kind: "no-new-sigs",
      fingerprint,
      matching,
      signedB64,
      descriptorCheck: crossCheckDescriptor(lwk, { network, descriptorStr, signedB64, fingerprint }),
    };
  }

  // Hard guarantee: this tool emits SIGHASH_ALL partial signatures only.
  if (nonSighashAll > 0) {
    return { kind: "non-sighash-all", fingerprint, matching, nonSighashAll, signedB64: null, descriptorCheck: null };
  }

  return {
    kind: "signed",
    fingerprint,
    matching,
    signedInputs,
    signedB64,
    descriptorCheck: crossCheckDescriptor(lwk, { network, descriptorStr, signedB64, fingerprint }),
  };
}

// Counts inputs that gained a new partial signature, and how many new
// signatures were not SIGHASH_ALL.
function diffSignatures(before, after) {
  let signedInputs = 0;
  let nonSighashAll = 0;
  for (let i = 0; i < after.length; i++) {
    const beforeSet = new Set(before[i].partialSigs);
    const added = after[i].partialSigs.filter((s) => !beforeSet.has(s));
    if (added.length > 0) signedInputs++;
    for (const sig of added) {
      if (sig.slice(-2) !== SIGHASH_ALL_SUFFIX) nonSighashAll++;
    }
  }
  return { signedInputs, nonSighashAll };
}

// Optional independent cross-check using lwk's own descriptor-aware engine.
// Returns null when no descriptor was supplied, { ok: true, has, missing,
// hasMine } on success, or { ok: false, error } if the descriptor can't be applied.
function crossCheckDescriptor(lwk, { network, descriptorStr, signedB64, fingerprint }) {
  if (!descriptorStr) return null;
  const { Pset, Wollet, WolletDescriptor } = lwk;
  try {
    const wollet = new Wollet(network, new WolletDescriptor(descriptorStr));
    const details = wollet.psetDetails(new Pset(signedB64));
    const has = details.fingerprintsHas();
    const missing = details.fingerprintsMissing();
    return { ok: true, has, missing, hasMine: has.includes(fingerprint) };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
}
