import { useState } from "react";
import {
  importDescriptor,
  scanWallet,
  buildSweepPset,
  previewSweep,
  combineAndBroadcast,
  clearSession,
  type WalletState,
  type SweepPreview,
} from "./lib/recovery";

const SIGNER_URL = `${import.meta.env.BASE_URL}offline-signer.html`;
const EXPLORER_TX = "https://blockstream.info/liquid/tx/";

type Busy = null | "scan" | "build" | "broadcast";

function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? "Copied" : (label ?? "Copy")}
    </button>
  );
}

function SweepSummary({ preview }: { preview: SweepPreview }) {
  return (
    <div className="summary">
      <table className="data">
        <thead>
          <tr>
            <th>Sending</th>
            <th className="num">Amount</th>
            <th>To address</th>
          </tr>
        </thead>
        <tbody>
          {preview.recipients.map((r, i) => (
            <tr key={`${r.asset}-${i}`}>
              <td>
                <span className="ticker">{r.ticker}</span>
              </td>
              <td className="num mono">{r.amount}</td>
              <td className="mono ellipsis">
                {r.address ?? <span className="muted">(unknown)</span>}
              </td>
            </tr>
          ))}
          <tr className="fee-row">
            <td>
              <span className="muted">Network fee</span>
            </td>
            <td className="num mono">
              {preview.fee} {preview.feeTicker}
            </td>
            <td className="muted">paid to Liquid miners</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export default function App() {
  const [busy, setBusy] = useState<Busy>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [broadcastError, setBroadcastError] = useState<string | null>(null);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [esplora, setEsplora] = useState("");

  // Step 1
  const [descriptorInput, setDescriptorInput] = useState("");
  const [wallet, setWallet] = useState<WalletState | null>(null);

  // Step 2
  const [destination, setDestination] = useState("");
  const [feeRate, setFeeRate] = useState("");
  const [unsignedPset, setUnsignedPset] = useState("");
  const [preview, setPreview] = useState<SweepPreview | null>(null);

  // Step 4
  const [signedA, setSignedA] = useState("");
  const [signedB, setSignedB] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [txid, setTxid] = useState("");

  const esploraUrl = esplora.trim() || undefined;

  function resetAll() {
    clearSession();
    setBusy(null);
    setScanError(null);
    setBuildError(null);
    setBroadcastError(null);
    setDescriptorInput("");
    setWallet(null);
    setDestination("");
    setFeeRate("");
    setUnsignedPset("");
    setPreview(null);
    setSignedA("");
    setSignedB("");
    setConfirmed(false);
    setTxid("");
  }

  async function handleScan() {
    setScanError(null);
    setBusy("scan");
    setWallet(null);
    try {
      await importDescriptor(descriptorInput);
      const state = await scanWallet(esploraUrl);
      setWallet(state);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function handleBuild() {
    setBuildError(null);
    setBusy("build");
    setUnsignedPset("");
    setPreview(null);
    setConfirmed(false);
    setTxid("");
    setBroadcastError(null);
    try {
      const parsedFee = feeRate.trim() ? Number(feeRate.trim()) : undefined;
      if (parsedFee !== undefined && (Number.isNaN(parsedFee) || parsedFee <= 0)) {
        throw new Error("Fee rate must be a positive number (sat/vB).");
      }
      const pset = buildSweepPset(destination, parsedFee);
      setUnsignedPset(pset);
      setPreview(previewSweep(pset));
    } catch (e) {
      setBuildError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function handleBroadcast() {
    setBroadcastError(null);
    setBusy("broadcast");
    setTxid("");
    try {
      const id = await combineAndBroadcast(signedA, signedB, esploraUrl);
      setTxid(id);
    } catch (e) {
      setBroadcastError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <h1>Liquid Escrow Recovery</h1>
          <p className="tagline">
            Self-recover funds from a 2-of-3 Liquid escrow using the buyer and
            seller keys.
          </p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={resetAll}>
          Clear everything
        </button>
      </header>

      <section className="callout">
        <strong>When to use this.</strong> Use this only if Tetrapolar is
        unavailable and you need to move escrowed funds yourself. The buyer and
        seller together (2-of-2) can sweep the wallet — no third key or timelock
        needed. Everything runs in your browser; nothing is saved. Signing always
        happens offline in a separate downloadable tool.
      </section>

      {/* STEP 1 */}
      <section className="card">
        <div className="card-head">
          <span className="step-num">1</span>
          <div>
            <h2>Load the escrow wallet</h2>
            <p className="muted">
              Paste the wallet descriptor or the wallet backup file you were
              given. We scan the Liquid network to find the funds.
            </p>
          </div>
        </div>

        <label className="field-label" htmlFor="descriptor">
          Wallet descriptor or backup (JSON)
        </label>
        <textarea
          id="descriptor"
          className="mono"
          rows={5}
          placeholder='ct(slip77(...),elwsh(multi(2,[...]...)))  — or paste the whole backup .json'
          value={descriptorInput}
          onChange={(e) => setDescriptorInput(e.target.value)}
          spellCheck={false}
        />

        <div className="advanced">
          <button
            type="button"
            className="link-btn"
            onClick={() => setShowAdvanced((v) => !v)}
          >
            {showAdvanced ? "Hide" : "Show"} advanced options
          </button>
          {showAdvanced && (
            <div className="advanced-body">
              <label className="field-label" htmlFor="esplora">
                Custom Esplora endpoint (optional)
              </label>
              <input
                id="esplora"
                className="mono"
                placeholder="https://blockstream.info/liquid/api  (leave blank for default)"
                value={esplora}
                onChange={(e) => setEsplora(e.target.value)}
                spellCheck={false}
              />
              <p className="hint">
                Used for both scanning and broadcasting. Leave blank to use the
                default Blockstream Liquid endpoint.
              </p>
            </div>
          )}
        </div>

        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy !== null || !descriptorInput.trim()}
            onClick={handleScan}
          >
            {busy === "scan" ? (
              <>
                <Spinner /> Scanning the blockchain…
              </>
            ) : (
              "Load & scan wallet"
            )}
          </button>
          {busy === "scan" && (
            <span className="hint">This can take 20–40 seconds.</span>
          )}
        </div>

        {scanError && (
          <div className="banner banner-error" role="alert">
            {scanError}
          </div>
        )}

        {wallet && (
          <div className="results">
            {wallet.empty ? (
              <div className="banner banner-warn">
                The scan completed but this wallet has no funds. Double-check the
                descriptor.
              </div>
            ) : (
              <>
                <h3>Balance</h3>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Asset</th>
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wallet.balances.map((b) => (
                      <tr key={b.asset}>
                        <td>
                          <span className="ticker">{b.ticker}</span>
                          <span className="asset-id mono">{b.asset}</span>
                        </td>
                        <td className="num mono">{b.amount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {wallet.depositAddress && (
                  <div
                    className={
                      wallet.needsLbtcForFees
                        ? "banner banner-warn deposit"
                        : "deposit"
                    }
                  >
                    {wallet.needsLbtcForFees ? (
                      <p>
                        <strong>This wallet has no L-BTC for network fees.</strong>{" "}
                        Every Liquid transaction pays its fee in L-BTC, so even to
                        move out other assets (like USDt) the wallet needs a tiny
                        amount of L-BTC first. Send a small amount of L-BTC (a few
                        thousand sats is plenty) to the wallet's own deposit
                        address below, wait for it to confirm, then scan again
                        before building the sweep.
                      </p>
                    ) : (
                      <p className="muted">
                        Need to top up L-BTC for fees? This is the wallet's own
                        deposit address — anything sent here can be swept out
                        along with the rest.
                      </p>
                    )}
                    <h3>Wallet deposit address</h3>
                    <div className="address-box">
                      <code className="mono break">
                        {wallet.depositAddress}
                      </code>
                      <button
                        type="button"
                        className="copy-btn"
                        onClick={() =>
                          navigator.clipboard?.writeText(
                            wallet.depositAddress ?? "",
                          )
                        }
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                )}

                <h3>
                  Unspent outputs{" "}
                  <span className="muted">({wallet.utxos.length})</span>
                </h3>
                {wallet.utxos.length === 0 ? (
                  <p className="muted">None.</p>
                ) : (
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Outpoint</th>
                        <th>Asset</th>
                        <th className="num">Amount</th>
                        <th className="num">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wallet.utxos.map((u) => (
                        <tr key={u.outpoint}>
                          <td className="mono ellipsis">{u.outpoint}</td>
                          <td>{u.ticker}</td>
                          <td className="num mono">{u.amount}</td>
                          <td className="num">
                            {u.height === null
                              ? "pending"
                              : `block ${u.height}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {wallet.txs.length > 0 && (
                  <details className="tx-history">
                    <summary>
                      Transaction history ({wallet.txs.length})
                    </summary>
                    <ul>
                      {wallet.txs.map((t) => (
                        <li key={t.txid}>
                          <a
                            href={`${EXPLORER_TX}${t.txid}`}
                            target="_blank"
                            rel="noreferrer"
                            className="mono"
                          >
                            {t.txid}
                          </a>
                          <span className="muted">
                            {t.height === null ? " pending" : ` block ${t.height}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {/* STEP 2 */}
      <section className={`card ${wallet && !wallet.empty ? "" : "card-disabled"}`}>
        <div className="card-head">
          <span className="step-num">2</span>
          <div>
            <h2>Build the sweep transaction</h2>
            <p className="muted">
              Enter the Liquid address that should receive <em>all</em> the
              funds. We build an unsigned transaction that sweeps everything.
            </p>
          </div>
        </div>

        <label className="field-label" htmlFor="destination">
          Destination Liquid address
        </label>
        <input
          id="destination"
          className="mono"
          placeholder="lq1... / VJL... / ex1..."
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          spellCheck={false}
          disabled={!wallet || wallet.empty}
        />

        {showAdvanced && (
          <>
            <label className="field-label" htmlFor="feerate">
              Fee rate (sat/vB, optional)
            </label>
            <input
              id="feerate"
              className="mono"
              placeholder="leave blank for default"
              value={feeRate}
              onChange={(e) => setFeeRate(e.target.value)}
              spellCheck={false}
              disabled={!wallet || wallet.empty}
            />
          </>
        )}

        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy !== null || !wallet || wallet.empty || !destination.trim()}
            onClick={handleBuild}
          >
            {busy === "build" ? (
              <>
                <Spinner /> Building…
              </>
            ) : (
              "Build sweep transaction"
            )}
          </button>
        </div>

        {buildError && (
          <div className="banner banner-error" role="alert">
            {buildError}
          </div>
        )}

        {unsignedPset && (
          <div className="results">
            {preview && (
              <>
                <h3>Review what this transaction will do</h3>
                <p className="muted">
                  This is decoded from the transaction itself. Check the amounts
                  and the destination address carefully — once broadcast, it
                  cannot be undone.
                </p>
                <SweepSummary preview={preview} />
              </>
            )}
            <div className="row-between">
              <h3>Unsigned transaction (PSET)</h3>
              <CopyButton value={unsignedPset} label="Copy PSET" />
            </div>
            <p className="muted">
              Send this same PSET to <strong>both</strong> the buyer and the
              seller. Each signs it offline in step 3.
            </p>
            <textarea
              className="mono output"
              rows={4}
              readOnly
              value={unsignedPset}
            />
          </div>
        )}
      </section>

      {/* STEP 3 */}
      <section className={`card ${unsignedPset ? "" : "card-disabled"}`}>
        <div className="card-head">
          <span className="step-num">3</span>
          <div>
            <h2>Sign offline (buyer &amp; seller)</h2>
            <p className="muted">
              Download the offline signer. The buyer and the seller each open it
              on their own computer, paste their seed phrase and the PSET from
              step 2, and get back a signed PSET.
            </p>
          </div>
        </div>

        <div className="actions">
          <a className="btn btn-secondary" href={SIGNER_URL} download>
            Download offline signer
          </a>
          <span className="hint">
            A single self-contained HTML file. Open it by double-clicking — it
            works fully offline and never touches the network.
          </span>
        </div>

        <ol className="steps">
          <li>Each party opens the downloaded file on their own machine.</li>
          <li>They paste their 12/24-word seed phrase and the PSET from step 2.</li>
          <li>They click Sign and copy back the signed PSET.</li>
          <li>Collect both signed PSETs for step 4.</li>
        </ol>
      </section>

      {/* STEP 4 */}
      <section className={`card ${unsignedPset ? "" : "card-disabled"}`}>
        <div className="card-head">
          <span className="step-num">4</span>
          <div>
            <h2>Combine &amp; broadcast</h2>
            <p className="muted">
              Paste both signed PSETs. We combine the two signatures, finalize,
              and broadcast the transaction to the Liquid network.
            </p>
          </div>
        </div>

        <label className="field-label" htmlFor="signedA">
          Signed PSET — party 1
        </label>
        <textarea
          id="signedA"
          className="mono"
          rows={3}
          value={signedA}
          onChange={(e) => setSignedA(e.target.value)}
          spellCheck={false}
          disabled={!unsignedPset}
        />

        <label className="field-label" htmlFor="signedB">
          Signed PSET — party 2
        </label>
        <textarea
          id="signedB"
          className="mono"
          rows={3}
          value={signedB}
          onChange={(e) => setSignedB(e.target.value)}
          spellCheck={false}
          disabled={!unsignedPset}
        />

        {preview && (
          <div className="confirm-box">
            <h3>Confirm before broadcasting</h3>
            <p className="muted">
              This is final and cannot be reversed. The transaction will send:
            </p>
            <SweepSummary preview={preview} />
            <label className="confirm-check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                disabled={!unsignedPset}
              />
              <span>
                I have checked the amounts and destination address above and want
                to broadcast this transaction.
              </span>
            </label>
          </div>
        )}

        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              busy !== null ||
              !unsignedPset ||
              !signedA.trim() ||
              !signedB.trim() ||
              !confirmed
            }
            onClick={handleBroadcast}
          >
            {busy === "broadcast" ? (
              <>
                <Spinner /> Broadcasting…
              </>
            ) : (
              "Combine & broadcast"
            )}
          </button>
        </div>

        {broadcastError && (
          <div className="banner banner-error" role="alert">
            {broadcastError}
          </div>
        )}

        {txid && (
          <div className="banner banner-success">
            <strong>Broadcast complete.</strong> Transaction ID:
            <a
              href={`${EXPLORER_TX}${txid}`}
              target="_blank"
              rel="noreferrer"
              className="mono"
            >
              {txid}
            </a>
          </div>
        )}
      </section>

      <footer className="foot">
        <p className="muted">
          Open-source recovery utility. Runs entirely in your browser — no
          accounts, no servers, no data stored. The only network calls are
          reading the wallet balance and broadcasting the final transaction.
        </p>
      </footer>
    </div>
  );
}
