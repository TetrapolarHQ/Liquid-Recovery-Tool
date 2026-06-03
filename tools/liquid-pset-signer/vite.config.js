import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// Produces a single, self-contained dist/index.html with all JS, CSS and the
// lwk_wasm binary (base64-inlined) embedded. No runtime network calls.
export default defineConfig({
  plugins: [viteSingleFile()],
  build: {
    target: "esnext",
    outDir: "dist",
    emptyOutDir: true,
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 100000,
    reportCompressedSize: false,
  },
});
