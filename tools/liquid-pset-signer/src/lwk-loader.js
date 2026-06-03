// Initializes the lwk_wasm engine from the base64-inlined binary, with no
// network access. We import the wasm-bindgen glue directly and instantiate the
// module from in-memory bytes, then wire the instance into the glue.
import * as bg from "lwk_wasm/lwk_wasm_bg.js";
import { wasmBase64 } from "./wasm-inline.js";

function base64ToBytes(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

let ready = null;

// Returns the lwk_wasm namespace (Mnemonic, Network, Signer, Pset, Wollet, ...)
// once the wasm module is instantiated. Instantiation happens exactly once.
export function initLwk() {
  if (!ready) {
    ready = (async () => {
      const bytes = base64ToBytes(wasmBase64);
      const { instance } = await WebAssembly.instantiate(bytes, {
        "./lwk_wasm_bg.js": bg,
      });
      bg.__wbg_set_wasm(instance.exports);
      instance.exports.__wbindgen_start();
      return bg;
    })();
  }
  return ready;
}
