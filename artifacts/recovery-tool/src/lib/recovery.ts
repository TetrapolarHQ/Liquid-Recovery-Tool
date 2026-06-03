// Core recovery logic for the Liquid 2-of-2 buyer/seller escrow sweep.
//
// All state is held in-memory in a module-level singleton so the UI can hold
// only plain serialisable data (never wasm objects), and "Clear" fully drops it.
// No persistence, no backend. The only network calls are the Esplora scan and
// broadcast, both through lwk_wasm's EsploraClient.
import { loadLwk, type Lwk } from "./lwk";

// Liquid mainnet policy asset (L-BTC) and the canonical L-USDT asset id.
export const LBTC_ASSET =
  "6f0279e9ed041c3d710a9f57d0c02928416460c4b722ae3457a11eec381c526d";
export const LUSDT_ASSET =
  "ce091c998b83c78bb71a632313ba3760f1763d9cfcffae02258ffa9865a37bd2";

const KNOWN_ASSETS: Record<string, { ticker: string; decimals: number }> = {
  [LBTC_ASSET]: { ticker: "L-BTC", decimals: 8 },
  [LUSDT_ASSET]: { ticker: "USDt", decimals: 8 },
};

export function assetTicker(asset: string): string {
  return KNOWN_ASSETS[asset]?.ticker ?? `${asset.slice(0, 8)}…`;
}

export function formatAmount(raw: string | bigint, asset: string): string {
  const decimals = KNOWN_ASSETS[asset]?.decimals ?? 8;
  let v = typeof raw === "bigint" ? raw : BigInt(raw);
  const neg = v < 0n;
  if (neg) v = -v;
  const s = v.toString().padStart(decimals + 1, "0");
  const intPart = s.slice(0, s.length - decimals);
  const fracPart = s.slice(s.length - decimals).replace(/0+$/, "");
  return `${neg ? "-" : ""}${intPart}${fracPart ? "." + fracPart : ""}`;
}

export interface AssetBalance {
  asset: string;
  ticker: string;
  amount: string;
  raw: string;
}

export interface Utxo {
  outpoint: string;
  asset: string;
  ticker: string;
  amount: string;
  height: number | null;
}

export interface WalletTxView {
  txid: string;
  height: number | null;
}

export interface WalletState {
  balances: AssetBalance[];
  utxos: Utxo[];
  txs: WalletTxView[];
  empty: boolean;
  // A receive address for this escrow wallet. Used to top up L-BTC for fees
  // when the wallet holds other assets (e.g. USDt) but no L-BTC.
  depositAddress: string | null;
  // True when the wallet holds a non-L-BTC asset but has no L-BTC to pay fees.
  needsLbtcForFees: boolean;
}

// A single decoded output of the sweep transaction (an amount of one asset
// leaving the wallet to the destination address).
export interface PreviewRecipient {
  asset: string;
  ticker: string;
  amount: string;
  raw: string;
  address: string | null;
}

// A plain-language, decoded summary of exactly what the sweep PSET will do,
// shown to the user before the irreversible broadcast.
export interface SweepPreview {
  recipients: PreviewRecipient[];
  feeAsset: string;
  feeTicker: string;
  fee: string;
  feeRaw: string;
}

interface Session {
  lwk: Lwk;
  network: ReturnType<Lwk["Network"]["mainnet"]>;
  wollet: InstanceType<Lwk["Wollet"]>;
  descriptor: string;
  // The unsigned sweep PSET built in step 2 (base64), kept so step 4 can prove
  // the pasted signed PSETs really sign THIS transaction before broadcasting.
  sweepPset: string | null;
}

let session: Session | null = null;

function errMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try {
    return String(e);
  } catch {
    return "unknown error";
  }
}

// Accepts either a raw output descriptor or a wallet-backup JSON blob, and
// returns a single multipath descriptor (external + internal chains merged into
// `/<0;1>/*`) suitable for `new WolletDescriptor(...)`.
export function normalizeDescriptor(input: string): string {
  let desc = input.trim();
  if (!desc) throw new Error("Paste your wallet descriptor or backup file.");

  if (desc.startsWith("{")) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(desc) as Record<string, unknown>;
    } catch {
      throw new Error("That looks like JSON but could not be parsed.");
    }
    const candidate =
      (parsed["descriptor"] as string | undefined) ??
      (parsed["desc"] as string | undefined) ??
      (parsed["multipath_descriptor"] as string | undefined);
    if (!candidate) {
      throw new Error('No "descriptor" field found in the backup file.');
    }
    desc = candidate.trim();
  }

  // Drop any descriptor checksum; merging the chains invalidates it and LWK
  // recomputes it internally.
  desc = desc.replace(/#[a-z0-9]{8}$/i, "").trim();

  // Already multipath — leave as-is.
  if (desc.includes("/<")) return desc;

  // Merge the external chain `/0/*` into the multipath form `/<0;1>/*`.
  const merged = desc.replace(/\/0\/\*/g, "/<0;1>/*");
  if (!merged.includes("/<0;1>/*")) {
    throw new Error(
      "Could not detect the wallet's derivation paths. Expected a descriptor containing `/0/*`.",
    );
  }
  return merged;
}

// Parse + load the descriptor into a watch-only wallet. Replaces any prior
// session.
export async function importDescriptor(input: string): Promise<string> {
  const lwk = await loadLwk();
  const network = lwk.Network.mainnet();
  const merged = normalizeDescriptor(input);

  let descriptor: InstanceType<Lwk["WolletDescriptor"]>;
  try {
    descriptor = new lwk.WolletDescriptor(merged);
  } catch (e) {
    throw new Error(`That descriptor is not valid: ${errMessage(e)}`);
  }

  const wollet = new lwk.Wollet(network, descriptor);
  session = { lwk, network, wollet, descriptor: merged, sweepPset: null };
  return merged;
}

function makeClient(esploraUrl?: string) {
  if (!session) throw new Error("Import a descriptor first.");
  const { lwk, network } = session;
  const url = esploraUrl?.trim();
  if (url) {
    return new lwk.EsploraClient(network, url, false, 4, false);
  }
  return network.defaultEsploraClient();
}

function readState(): WalletState {
  if (!session) throw new Error("Import a descriptor first.");
  const { wollet } = session;

  const balanceRaw = wollet.balance().toJSON() as Record<string, string>;
  const balances: AssetBalance[] = Object.entries(balanceRaw).map(
    ([asset, raw]) => ({
      asset,
      ticker: assetTicker(asset),
      amount: formatAmount(raw, asset),
      raw: String(raw),
    }),
  );

  const utxos: Utxo[] = wollet.utxos().map((u) => {
    const secrets = u.unblinded();
    const asset = secrets.asset().toString();
    const value = secrets.value();
    const height = u.height();
    return {
      outpoint: `${u.outpoint().txid().toString()}:${u.outpoint().vout()}`,
      asset,
      ticker: assetTicker(asset),
      amount: formatAmount(value, asset),
      height: height === undefined ? null : height,
    };
  });

  const txs: WalletTxView[] = wollet.transactions().map((t) => {
    const height = t.height();
    return {
      txid: t.txid().toString(),
      height: height === undefined ? null : height,
    };
  });

  const policyAsset = session.network.policyAsset().toString();
  const hasLbtc = balances.some(
    (b) => b.asset === policyAsset && BigInt(b.raw) > 0n,
  );
  const hasOtherAsset = balances.some(
    (b) => b.asset !== policyAsset && BigInt(b.raw) > 0n,
  );

  let depositAddress: string | null = null;
  try {
    depositAddress = wollet.address().address().toString();
  } catch {
    depositAddress = null;
  }

  return {
    balances,
    utxos,
    txs,
    empty: balances.length === 0 && utxos.length === 0,
    depositAddress,
    needsLbtcForFees: hasOtherAsset && !hasLbtc,
  };
}

// Scan the blockchain for the wallet's funds and return its current state.
export async function scanWallet(esploraUrl?: string): Promise<WalletState> {
  if (!session) throw new Error("Import a descriptor first.");
  const client = makeClient(esploraUrl);
  let update: Awaited<ReturnType<typeof client.fullScan>>;
  try {
    update = await client.fullScan(session.wollet);
  } catch (e) {
    throw new Error(
      `Could not reach the Liquid network to scan: ${errMessage(e)}`,
    );
  }
  if (update) session.wollet.applyUpdate(update);
  return readState();
}

// Build an unsigned, blinded PSET that sweeps the ENTIRE wallet (every asset)
// to a single destination address. Returns the PSET as base64 text.
export function buildSweepPset(
  destination: string,
  feeRate?: number,
): string {
  if (!session) throw new Error("Import a descriptor first.");
  const { lwk, network, wollet } = session;

  const dest = destination.trim();
  if (!dest) throw new Error("Enter the destination address.");
  let address: InstanceType<Lwk["Address"]>;
  try {
    address = lwk.Address.parse(dest, network);
  } catch (e) {
    throw new Error(`That is not a valid Liquid address: ${errMessage(e)}`);
  }

  const policyAsset = network.policyAsset().toString();
  const balances = wollet.balance().toJSON() as Record<string, string>;

  let builder = new lwk.TxBuilder(network);

  // Send the full balance of every non-L-BTC asset.
  for (const [asset, raw] of Object.entries(balances)) {
    if (asset === policyAsset) continue;
    const amount = BigInt(raw);
    if (amount > 0n) {
      builder = builder.addRecipient(
        address,
        amount,
        lwk.AssetId.fromString(asset),
      );
    }
  }

  // Sweep all remaining L-BTC (minus fee) to the same address.
  builder = builder.drainLbtcWallet().drainLbtcTo(address);
  if (feeRate !== undefined) builder = builder.feeRate(feeRate);

  let pset: string;
  try {
    pset = builder.finish(wollet).toString();
  } catch (e) {
    throw new Error(
      `Could not build the sweep transaction. The wallet likely has too little L-BTC to cover network fees. (${errMessage(e)})`,
    );
  }

  // Remember this exact unsigned sweep so step 4 can verify the signed PSETs
  // really sign it, and so signatures are merged onto OUR transaction.
  session.sweepPset = pset;
  return pset;
}

// Decode a sweep PSET into a plain-language summary: every amount/asset leaving
// the wallet, its destination address, and the network fee. Defaults to the
// unsigned sweep built in step 2 so it can be shown both right after building
// and again, unchanged, before the irreversible broadcast.
export function previewSweep(pset?: string): SweepPreview {
  if (!session) throw new Error("Import a descriptor first.");
  const { lwk, wollet, network } = session;

  const base64 = pset ?? session.sweepPset;
  if (!base64) {
    throw new Error("Build the sweep transaction in step 2 first.");
  }

  let details: ReturnType<InstanceType<Lwk["Wollet"]>["psetDetails"]>;
  try {
    const parsed = new lwk.Pset(base64);
    details = wollet.psetDetails(parsed);
  } catch (e) {
    throw new Error(
      `Could not decode the sweep transaction for preview: ${errMessage(e)}`,
    );
  }

  const balance = details.balance();

  const recipients: PreviewRecipient[] = balance.recipients().map((r) => {
    const assetId = r.asset();
    const asset = assetId ? assetId.toString() : "";
    const value = r.value();
    const addr = r.address();
    return {
      asset,
      ticker: asset ? assetTicker(asset) : "unknown",
      raw: value === undefined ? "" : value.toString(),
      amount: value === undefined ? "(confidential)" : formatAmount(value, asset),
      address: addr ? addr.toString() : null,
    };
  });

  const policyAsset = network.policyAsset().toString();
  const feeRaw = balance.fee();

  return {
    recipients,
    feeAsset: policyAsset,
    feeTicker: assetTicker(policyAsset),
    feeRaw: feeRaw.toString(),
    fee: formatAmount(feeRaw, policyAsset),
  };
}

// Combine two separately-signed PSETs, finalize, and broadcast. Returns txid.
export async function combineAndBroadcast(
  signedA: string,
  signedB: string,
  esploraUrl?: string,
): Promise<string> {
  if (!session) throw new Error("Import a descriptor first.");
  const { lwk, wollet } = session;

  if (!session.sweepPset) {
    throw new Error(
      "Build the sweep transaction in step 2 before broadcasting.",
    );
  }

  const a = signedA.trim();
  const b = signedB.trim();
  if (!a || !b) {
    throw new Error("Paste both signed PSETs (one from each party).");
  }

  // Start from the exact unsigned sweep we built. Signatures will be merged onto
  // THIS transaction, so what gets broadcast is guaranteed to be our sweep.
  const template = new lwk.Pset(session.sweepPset);
  const expectedId = template.uniqueId().toString();

  let psetA: InstanceType<Lwk["Pset"]>;
  let psetB: InstanceType<Lwk["Pset"]>;
  try {
    psetA = new lwk.Pset(a);
  } catch (e) {
    throw new Error(`First signed PSET is not valid: ${errMessage(e)}`);
  }
  try {
    psetB = new lwk.Pset(b);
  } catch (e) {
    throw new Error(`Second signed PSET is not valid: ${errMessage(e)}`);
  }

  // Refuse to broadcast anything that is not a signed copy of the sweep built in
  // step 2. The BIP-370 unique id matches across signed copies of the same
  // transaction but changes if any input or output differs.
  if (psetA.uniqueId().toString() !== expectedId) {
    throw new Error(
      "The first signed PSET does not match the sweep you built in step 2. Only paste PSETs that were signed from this tool's downloaded transaction.",
    );
  }
  if (psetB.uniqueId().toString() !== expectedId) {
    throw new Error(
      "The second signed PSET does not match the sweep you built in step 2. Only paste PSETs that were signed from this tool's downloaded transaction.",
    );
  }

  template.combine(psetA);
  template.combine(psetB);

  let finalized: InstanceType<Lwk["Pset"]>;
  try {
    finalized = wollet.finalize(template);
  } catch (e) {
    throw new Error(
      `Could not finalize. Make sure both PSETs are signed by the two different parties. (${errMessage(e)})`,
    );
  }

  const client = makeClient(esploraUrl);
  try {
    const txid = await client.broadcast(finalized);
    return txid.toString();
  } catch (e) {
    throw new Error(`Broadcast failed: ${errMessage(e)}`);
  }
}

export function hasSession(): boolean {
  return session !== null;
}

export function clearSession(): void {
  session = null;
}
