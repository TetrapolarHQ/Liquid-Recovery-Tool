// Loads the lwk_wasm engine in the browser. We import the wasm-bindgen glue
// directly and instantiate the module from the asset emitted by Vite (?url),
// then wire the instance into the glue. This avoids any bundler-specific wasm
// import magic and keeps the app static (GitHub-Pages safe via Vite `base`).
//
// Types come from the main `lwk_wasm` module via `import type` (fully erased at
// build time, so we never trigger its bundler-target auto-init). The runtime
// values come from the `_bg.js` glue submodule, which has no auto-init.
import type * as LwkTypes from "lwk_wasm";
import * as bgRaw from "lwk_wasm/lwk_wasm_bg.js";
import wasmUrl from "lwk_wasm/lwk_wasm_bg.wasm?url";

export type Lwk = typeof LwkTypes;

interface BgGlue {
  __wbg_set_wasm: (exports: unknown) => void;
}

const bg = bgRaw as unknown as Lwk & BgGlue;

let ready: Promise<Lwk> | null = null;

// Returns the lwk_wasm namespace once the wasm module is instantiated.
// Instantiation happens exactly once and is cached.
export function loadLwk(): Promise<Lwk> {
  if (!ready) {
    ready = (async () => {
      const response = await fetch(wasmUrl);
      const { instance } = await WebAssembly.instantiate(
        await response.arrayBuffer(),
        { "./lwk_wasm_bg.js": bg as unknown as WebAssembly.ModuleImports },
      );
      const exports = instance.exports as Record<string, unknown>;
      bg.__wbg_set_wasm(exports);
      (exports["__wbindgen_start"] as () => void)();
      return bg;
    })();
  }
  return ready;
}
