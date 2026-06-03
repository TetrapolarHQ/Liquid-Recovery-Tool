---
name: Portable vite artifact build (Replit → GitHub Pages)
description: How to make a Replit react-vite artifact also build in CI / GitHub Pages without Replit env.
---

# Making a Replit react-vite artifact build outside Replit (CI / GitHub Pages)

The react-vite artifact scaffold's `vite.config.ts` reads `PORT` and `BASE_PATH`
from env and originally **threw** if either was missing. That breaks `vite build`
in any non-Replit environment (GitHub Actions, a bare clone).

**Rule:** to keep both Replit dev/prod AND external static builds working:
- Resolve `PORT` lazily and only when `command === "serve"` (dev/preview server).
  `vite build` (`command === "build"`) must never require `PORT`. Default to a
  local port (e.g. 5173) when unset; only throw on an *invalid* value.
- Default `BASE_PATH` to `"/"` when unset. For a GitHub Pages **project** site,
  the page lives at `/<repo>/`, so the build must set `BASE_PATH=/<repo>/`
  (in CI use `/${{ github.event.repository.name }}/`). For a **user/org** Pages
  site (`<user>.github.io`) use `/`.

**Why:** Replit's artifact workflow always injects `PORT` and `BASE_PATH`, so
these defaults never change Replit behavior — but they let the exact same package
build anywhere. Vite rewrites root-absolute refs in `index.html` (e.g.
`href="/favicon.svg"`) to the `base` prefix at build time, so a correct
`BASE_PATH` is all that's needed for subpath hosting.

**How to apply:** use the functional config form
`defineConfig(async ({ command }) => ({ ... }))`; keep `build.outDir` pointing at
`dist/public` (matches both the artifact's `publicDir` and the Pages upload path).

**Verify before shipping:** `BASE_PATH=/test-repo/ pnpm --filter <pkg> run build`
(no PORT) and confirm `dist/public/index.html` has `/test-repo/`-prefixed asset
and favicon URLs.
