// The lwk_wasm_bg.js wasm-bindgen glue ships no type declarations. We consume it
// only for its runtime exports and re-type it via the main `lwk_wasm` types in
// lwk.ts, so an opaque module declaration is sufficient here.
declare module "lwk_wasm/lwk_wasm_bg.js";
