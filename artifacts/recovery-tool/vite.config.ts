import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

// PORT is only consumed by the dev/preview server, never by `vite build`. We
// resolve it lazily so the static build runs anywhere (CI, GitHub Pages, a bare
// clone) without any Replit-specific environment. Defaults to 5173 locally;
// Replit injects the real port via the artifact workflow.
function resolvePort(): number {
  const rawPort = process.env.PORT;
  if (!rawPort) return 5173;
  const port = Number(rawPort);
  if (Number.isNaN(port) || port <= 0) {
    throw new Error(`Invalid PORT value: "${rawPort}"`);
  }
  return port;
}

// Base path the app is served under. Replit sets this per-artifact; for a
// GitHub Pages project site set BASE_PATH=/<repo-name>/. Defaults to "/".
const basePath = process.env.BASE_PATH ?? "/";

export default defineConfig(async ({ command }) => {
  const port = command === "serve" ? resolvePort() : undefined;

  return {
    base: basePath,
    plugins: [
      react(),
      runtimeErrorOverlay(),
      ...(process.env.NODE_ENV !== "production" &&
      process.env.REPL_ID !== undefined
        ? [
            await import("@replit/vite-plugin-cartographer").then((m) =>
              m.cartographer({
                root: path.resolve(import.meta.dirname, ".."),
              }),
            ),
            await import("@replit/vite-plugin-dev-banner").then((m) =>
              m.devBanner(),
            ),
          ]
        : []),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "src"),
        "@assets": path.resolve(
          import.meta.dirname,
          "..",
          "..",
          "attached_assets",
        ),
      },
      dedupe: ["react", "react-dom"],
    },
    optimizeDeps: {
      exclude: ["lwk_wasm"],
    },
    root: path.resolve(import.meta.dirname),
    build: {
      outDir: path.resolve(import.meta.dirname, "dist/public"),
      emptyOutDir: true,
    },
    server: {
      port,
      strictPort: true,
      host: "0.0.0.0",
      allowedHosts: true,
      fs: {
        strict: true,
      },
    },
    preview: {
      port,
      host: "0.0.0.0",
      allowedHosts: true,
    },
  };
});
