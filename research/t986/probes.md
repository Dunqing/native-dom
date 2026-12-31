# Probes applied to installed packages (not functional changes)

1. `vitest/dist/chunks/index.CUq22WSZ.js` (Vitest 872d4b5 from pkg.pr.new), before
   `if (environment.bundledDev) return this.fetchBundled(...)` in `fetchInSpan`:
   `if (process.env.T986_TRACE) process.stderr.write("T986 fetch env=... bundled=... url=... importer=...")`.
   Prints every module fetch that reaches the server with its Vite environment and whether that
   environment is bundled. Used to prove what a run loads.
2. Same file, `fetchBundled`: times Vite's `fetchModule` and Vitest's `processBundledResult` for each
   bundled fetch and prints the code and source map sizes (`T986 bundled ...`, with `T986_TRACE`).

# Prototype changes (functional)

A. Vite 8.4.6 `dist/node/chunks/node.js`, `fetchBundledModule`: caches the result (a promise) per
   build generation, chunk file name, facade id, `inlineSourceMap` and `startOffset`, so each chunk
   is ssrTransformed and its map inlined once per build instead of once per request. Each caller
   gets a shallow copy. `T986_NO_CHUNK_CACHE=1` turns it off. Without it, every worker request for a
   chunk re-runs `ssrTransform` on the whole chunk (Preact: 2542 bundled fetches per run, the 305 KB
   setup chunk transformed 105 times).
3. Vite `BundledDev.listen()`: prints the initial bundle build time and the number of JS chunks
   (`T986 initial bundle ...`, with `T986_TRACE` or `T986_BUILD_TIME`).
