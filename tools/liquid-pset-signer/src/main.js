// UI layer: gathers inputs, runs the pure signer core, and renders the result.
// All signing/verification logic lives in signer-core.js.
import { initLwk } from "./lwk-loader.js";
import { signPset } from "./signer-core.js";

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

// --- status line builders ---------------------------------------------------

function kvFingerprint(fp) {
  return `<div class="kv">Your key fingerprint: <code>${esc(fp)}</code></div>`;
}

function kvPassphrase(entered) {
  return entered
    ? `<div class="kv warn">A passphrase was entered. This signing engine derives keys from the mnemonic only and does <strong>not</strong> apply a BIP39 passphrase &mdash; confirm the fingerprint above matches your expected key.</div>`
    : "";
}

function kvDescriptor(check) {
  if (!check) return "";
  if (!check.ok) {
    return `<div class="kv warn">Descriptor provided but could not be applied: ${esc(check.error)}</div>`;
  }
  return (
    `<div class="kv">Descriptor check &mdash; signed: <code>${esc(check.has.join(", ") || "none")}</code>` +
    ` &middot; still missing: <code>${esc(check.missing.join(", ") || "none")}</code>` +
    ` &middot; your key present: <strong>${check.hasMine ? "yes" : "no"}</strong></div>`
  );
}

// --- result rendering -------------------------------------------------------

function render(result, passphraseEntered) {
  const fp = kvFingerprint(result.fingerprint);
  const pass = kvPassphrase(passphraseEntered);
  const desc = kvDescriptor(result.descriptorCheck);

  switch (result.kind) {
    case "no-key-origin":
      hideOutput();
      setStatus(
        "error",
        `<strong>Zero inputs carry your key's origin.</strong> Nothing was signed. This PSET does not embed your fingerprint (<code>${esc(result.fingerprint)}</code>) on any input &mdash; check you loaded the right seed for this wallet.` +
          fp +
          pass,
      );
      return;

    case "no-new-sigs":
      showOutput(result.signedB64);
      setStatus(
        "warn",
        `<strong>No new signatures added.</strong> Your key's origin is present on ${result.matching} input(s), but the PSET already contains your signature (or no further signing was possible). The PSET below is unchanged.` +
          fp +
          pass +
          desc,
      );
      return;

    case "non-sighash-all":
      hideOutput();
      setStatus(
        "error",
        `<strong>Refusing to output:</strong> ${result.nonSighashAll} new signature(s) were not SIGHASH_ALL. This tool only produces SIGHASH_ALL partial signatures &mdash; the signed PSET has been discarded.` +
          fp +
          pass,
      );
      return;

    case "signed":
      showOutput(result.signedB64);
      setStatus(
        "ok",
        `<strong>Signed ${result.signedInputs} input(s)</strong> carrying your key's origin (${result.matching} matched).` +
          fp +
          `<div class="kv ok">All ${result.signedInputs} new signature(s) are SIGHASH_ALL.</div>` +
          pass +
          desc,
      );
      return;
  }
}

// --- actions ----------------------------------------------------------------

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
    const lwk = await initLwk();
    const result = signPset(lwk, { mnemonicStr, descriptorStr, psetIn });
    render(result, Boolean(passphraseStr));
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
