// Initializes the lwk_wasm engine from the base64-inlined binary, with no
// network access. We import the wasm-bindgen glue directly and instantiate the
// module from in-memory bytes, then wire the instance into the glue.
import * as bg from "lwk_wasm/lwk_wasm_bg.js";
import { wasmBase64 } from "./wasm-inline.js";
import { base64ToBytes } from "./encoding.js";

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
