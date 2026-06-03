// Minimal, descriptor-free inspection of a Liquid (Elements) PSET.
//
// A PSET is a PSBT-v2 style structure:
//   magic ("pset\xff") | global map | input map x N | output map x M
// Each map is a sequence of <keylen><key><vallen><val> records terminated by a
// 0x00 keylen separator. Lengths are Bitcoin compact-size integers.
//
// We only need two standard per-input fields (their key types match Bitcoin
// PSBT; Elements-specific data lives under proprietary 0xfc keys we ignore):
//   0x02  PSBT_IN_PARTIAL_SIG      key = 0x02 || pubkey, value = DER sig || sighash byte
//   0x06  PSBT_IN_BIP32_DERIVATION key = 0x06 || pubkey, value = 4-byte fingerprint || path
//
// This lets us count partial signatures per input and detect which inputs carry
// a given master-fingerprint's key-origin — entirely offline, no descriptor.

import { base64ToBytes, bytesToHex } from "./encoding.js";

const PSET_MAGIC = [0x70, 0x73, 0x65, 0x74, 0xff];

const KEY_PARTIAL_SIG = 0x02;
const KEY_BIP32_DERIVATION = 0x06;
const KEY_GLOBAL_INPUT_COUNT = 0x04;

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

// Walks one map, invoking onRecord(key, val) for each record until the
// terminating 0x00 key length.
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

// Reads the magic bytes and the global map, returning the global input count if
// the PSET declared one (else null). Leaves the cursor at the first input map.
function readHeader(cur) {
  const magic = cur.take(5);
  for (let i = 0; i < 5; i++) {
    if (magic[i] !== PSET_MAGIC[i]) throw new Error("Not a valid Liquid PSET (bad magic bytes).");
  }
  let globalInputCount = null;
  readMap(cur, (key, val) => {
    if (key.length >= 1 && key[0] === KEY_GLOBAL_INPUT_COUNT) {
      globalInputCount = new Cursor(val).compactSize();
    }
  });
  return globalInputCount;
}

// Parses the input maps of a PSET.
// fpBytes: 4-byte master fingerprint to match (Uint8Array) or null.
// inputCount: authoritative number of inputs (e.g. from lwk pset.inputs().length).
// Returns array of { partialSigs: string[] (hex values), hasKeyOrigin: boolean }.
export function inspectPsetInputs(b64, fpBytes, inputCount) {
  const cur = new Cursor(base64ToBytes(b64));
  const globalInputCount = readHeader(cur);

  const n = inputCount != null ? inputCount : globalInputCount;
  if (n == null) throw new Error("PSET parse: cannot determine input count.");

  const inputs = [];
  for (let i = 0; i < n; i++) {
    const partialSigs = [];
    let hasKeyOrigin = false;
    readMap(cur, (key, val) => {
      if (key[0] === KEY_PARTIAL_SIG) {
        partialSigs.push(bytesToHex(val));
      } else if (key[0] === KEY_BIP32_DERIVATION && fpBytes && matchesFingerprint(val, fpBytes)) {
        hasKeyOrigin = true;
      }
    });
    inputs.push({ partialSigs, hasKeyOrigin });
  }
  return inputs;
}

function matchesFingerprint(val, fpBytes) {
  return (
    val.length >= 4 &&
    val[0] === fpBytes[0] &&
    val[1] === fpBytes[1] &&
    val[2] === fpBytes[2] &&
    val[3] === fpBytes[3]
  );
}
