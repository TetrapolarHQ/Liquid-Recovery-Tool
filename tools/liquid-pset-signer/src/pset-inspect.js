// Minimal, descriptor-free inspection of a Liquid (Elements) PSET.
//
// A PSET is a PSBT-v2 style structure:
//   magic ("pset\xff") | global map | input map x N | output map x M
// Each map is a sequence of <keylen><key><vallen><val> records terminated by a
// 0x00 keylen separator. Lengths are Bitcoin compact-size integers.
//
// We only need two standard per-input fields (their key types match Bitcoin
// PSBT; Elements-specific data lives under proprietary 0xfc keys we ignore):
//   0x02  PSBT_IN_PARTIAL_SIG     key = 0x02 || pubkey, value = DER sig || sighash byte
//   0x06  PSBT_IN_BIP32_DERIVATION key = 0x06 || pubkey, value = 4-byte fingerprint || path
//
// This lets us count partial signatures per input and detect which inputs carry
// a given master-fingerprint's key-origin — entirely offline, no descriptor.

const PSET_MAGIC = [0x70, 0x73, 0x65, 0x74, 0xff];

function base64ToBytes(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function bytesToHex(b) {
  let s = "";
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0");
  return s;
}

export function hexToBytes(hex) {
  const clean = hex.trim().toLowerCase();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.substr(i * 2, 2), 16);
  }
  return out;
}

class Cursor {
  constructor(bytes) {
    this.b = bytes;
    this.o = 0;
  }
  byte() {
    if (this.o >= this.b.length) throw new Error("PSET parse: unexpected end of data");
    return this.b[this.o++];
  }
  take(n) {
    if (this.o + n > this.b.length) throw new Error("PSET parse: unexpected end of data");
    const s = this.b.subarray(this.o, this.o + n);
    this.o += n;
    return s;
  }
  compactSize() {
    const f = this.byte();
    if (f < 0xfd) return f;
    if (f === 0xfd) {
      const a = this.byte();
      const b = this.byte();
      return a + b * 256;
    }
    if (f === 0xfe) {
      const a = this.byte();
      const b = this.byte();
      const c = this.byte();
      const d = this.byte();
      return a + b * 256 + c * 65536 + d * 16777216;
    }
    let v = 0;
    for (let i = 0; i < 8; i++) v += this.byte() * Math.pow(2, 8 * i);
    return v;
  }
}

function readMap(cur, onRecord) {
  for (;;) {
    const keyLen = cur.compactSize();
    if (keyLen === 0) return;
    const key = cur.take(keyLen);
    const valLen = cur.compactSize();
    const val = cur.take(valLen);
    onRecord(key, val);
  }
}

// Parses the input maps of a PSET.
// fpBytes: 4-byte master fingerprint to match (Uint8Array) or null.
// inputCount: authoritative number of inputs (e.g. from lwk pset.inputs().length).
// Returns array of { partialSigs: string[] (hex values), hasKeyOrigin: boolean }.
export function inspectPsetInputs(b64, fpBytes, inputCount) {
  const bytes = base64ToBytes(b64.replace(/\s+/g, ""));
  const cur = new Cursor(bytes);

  const magic = cur.take(5);
  for (let i = 0; i < 5; i++) {
    if (magic[i] !== PSET_MAGIC[i]) {
      throw new Error("Not a valid Liquid PSET (bad magic bytes).");
    }
  }

  // Global map — read the input count if present, then skip the rest.
  let globalInputCount = null;
  readMap(cur, (key, val) => {
    if (key.length >= 1 && key[0] === 0x04) {
      globalInputCount = new Cursor(val).compactSize();
    }
  });

  const n = inputCount != null ? inputCount : globalInputCount;
  if (n == null) throw new Error("PSET parse: cannot determine input count.");

  const inputs = [];
  for (let i = 0; i < n; i++) {
    const partialSigs = [];
    let hasKeyOrigin = false;
    readMap(cur, (key, val) => {
      const ktype = key[0];
      if (ktype === 0x02) {
        partialSigs.push(bytesToHex(val));
      } else if (ktype === 0x06 && fpBytes) {
        if (
          val.length >= 4 &&
          val[0] === fpBytes[0] &&
          val[1] === fpBytes[1] &&
          val[2] === fpBytes[2] &&
          val[3] === fpBytes[3]
        ) {
          hasKeyOrigin = true;
        }
      }
    });
    inputs.push({ partialSigs, hasKeyOrigin });
  }
  return inputs;
}
