import { initLwk } from "./lwk-loader.js";
import { inspectPsetInputs, hexToBytes } from "./pset-inspect.js";

const $ = (id) => document.getElementById(id);

const els = {
  mnemonic: $("mnemonic"),
  passphrase: $("passphrase"),
  descriptor: $("descriptor"),
  pset: $("pset"),
  signBtn: $("signBtn"),
  clearBtn: $("clearBtn"),
  copyBtn: $("copyBtn"),
  status: $("status"),
  output: $("output"),
  outputWrap: $("outputWrap"),
};

function setStatus(kind, html) {
  els.status.className = "status " + kind;
  els.status.innerHTML = html;
}

function showOutput(b64) {
  els.output.value = b64;
  els.outputWrap.style.display = "";
}

function hideOutput() {
  els.output.value = "";
  els.outputWrap.style.display = "none";
}

function esc(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
}

async function sign() {
  hideOutput();
  setStatus("muted", "Initializing signer&hellip;");
  els.signBtn.disabled = true;

  // Pull values into locals; never persist anywhere.
  const mnemonicStr = els.mnemonic.value.trim().replace(/\s+/g, " ");
  const passphraseStr = els.passphrase.value;
  const descriptorStr = els.descriptor.value.trim();
  const psetIn = els.pset.value.replace(/\s+/g, "");

  try {
    if (!mnemonicStr) throw new Error("Enter Tetrapolar's BIP39 mnemonic.");
    if (!psetIn) throw new Error("Paste the Liquid PSET (base64) to sign.");

    const lwk = await initLwk();
    const { Mnemonic, Network, Signer, Pset, Wollet, WolletDescriptor } = lwk;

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

    // Validate / load the input PSET.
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

    const fpLine = `<div class="kv">TP fingerprint: <code>${esc(fingerprint)}</code></div>`;
    const passLine = passphraseStr
      ? `<div class="kv warn">A passphrase was entered. This signing engine derives keys from the mnemonic only and does <strong>not</strong> apply a BIP39 passphrase &mdash; confirm the fingerprint above matches TP's expected key.</div>`
      : "";

    // Hard requirement: if no input carries TP's key-origin, never sign.
    if (matching === 0) {
      hideOutput();
      setStatus(
        "error",
        `<strong>Zero inputs carry TP's key-origin.</strong> Nothing was signed. This PSET does not embed TP's fingerprint (<code>${esc(fingerprint)}</code>) on any input &mdash; that is an upstream coordinator issue, not a tool error.` +
          fpLine +
          passLine,
      );
      return;
    }

    // Sign (consumes the Pset). Re-create a fresh Pset for signing.
    const signedPset = signer.sign(new Pset(psetIn));
    const signedB64 = signedPset.toString();

    // Inspect the signed PSET and diff against the original.
    const after = inspectPsetInputs(signedB64, fpBytes, inputCount);
    let signedInputs = 0;
    let nonSighashAll = 0;
    for (let i = 0; i < after.length; i++) {
      const beforeSet = new Set(before[i].partialSigs);
      const added = after[i].partialSigs.filter((s) => !beforeSet.has(s));
      if (added.length > 0) signedInputs++;
      for (const sig of added) {
        // PSBT ECDSA partial sig = DER signature || sighash byte. ALL = 0x01.
        if (sig.slice(-2) !== "01") nonSighashAll++;
      }
    }

    // Optional descriptor cross-check via lwk's own pset details.
    let descLine = "";
    if (descriptorStr) {
      try {
        const wollet = new Wollet(network, new WolletDescriptor(descriptorStr));
        const details = wollet.psetDetails(new Pset(signedB64));
        const has = details.fingerprintsHas();
        const missing = details.fingerprintsMissing();
        const hasTp = has.includes(fingerprint);
        descLine =
          `<div class="kv">Descriptor check &mdash; signed: <code>${esc(has.join(", ") || "none")}</code>` +
          ` &middot; still missing: <code>${esc(missing.join(", ") || "none")}</code>` +
          ` &middot; TP present: <strong>${hasTp ? "yes" : "no"}</strong></div>`;
      } catch (e) {
        descLine = `<div class="kv warn">Descriptor provided but could not be applied: ${esc(e?.message || e)}</div>`;
      }
    }

    if (signedInputs === 0) {
      showOutput(signedB64);
      setStatus(
        "warn",
        `<strong>No new signatures added.</strong> TP's key-origin is present on ${matching} input(s), but the PSET already contains TP's signature (or no further signing was possible). The PSET below is unchanged.` +
          fpLine +
          passLine +
          descLine,
      );
      return;
    }

    // Hard guarantee: this tool emits SIGHASH_ALL partial signatures only.
    if (nonSighashAll > 0) {
      hideOutput();
      setStatus(
        "error",
        `<strong>Refusing to output:</strong> ${nonSighashAll} new signature(s) were not SIGHASH_ALL. This tool only produces SIGHASH_ALL partial signatures &mdash; the signed PSET has been discarded.` +
          fpLine +
          passLine +
          descLine,
      );
      return;
    }

    showOutput(signedB64);
    setStatus(
      "ok",
      `<strong>Signed ${signedInputs} input(s)</strong> carrying TP's key-origin (${matching} matched).` +
        fpLine +
        `<div class="kv ok">All ${signedInputs} new signature(s) are SIGHASH_ALL.</div>` +
        passLine +
        descLine,
    );
  } catch (e) {
    hideOutput();
    setStatus("error", esc(e?.message || String(e)));
  } finally {
    els.signBtn.disabled = false;
  }
}

function clearAll() {
  els.mnemonic.value = "";
  els.passphrase.value = "";
  els.descriptor.value = "";
  els.pset.value = "";
  hideOutput();
  setStatus("muted", "Cleared.");
}

async function copyOutput() {
  const text = els.output.value;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    els.output.removeAttribute("readonly");
    els.output.select();
    document.execCommand("copy");
    els.output.setAttribute("readonly", "");
  }
  const old = els.copyBtn.textContent;
  els.copyBtn.textContent = "Copied";
  setTimeout(() => (els.copyBtn.textContent = old), 1200);
}

els.signBtn.addEventListener("click", sign);
els.clearBtn.addEventListener("click", clearAll);
els.copyBtn.addEventListener("click", copyOutput);
hideOutput();
setStatus("muted", "Ready. The signer loads from the embedded binary on first sign.");
