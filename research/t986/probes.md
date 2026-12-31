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
B. Vitest 872d4b5 `fetchInSpan`: in a bundled environment, a request for Vite's client by file path
   (`.../vite/dist/client/client.mjs`, which the bundle imports for CSS injection) is answered like
   `/@vite/client`, with Vitest's stub. Without it, Node loads the real client in the worker and the
   file fails with "Cannot find package '@vite/env'" (umbraco-ui menu-item.test.ts, which imports a
   .css file; native-dom sets `test.css` to every file). `T986_NO_CLIENT_STUB=1` turns it off.
C. umbraco-ui: bundled runs drop the project's library `build` section (configs/umbraco-ui), on both
   Chromium and native-dom. Otherwise `build.rolldownOptions.external: [/^lit/, /^culori/]` makes
   the dev bundle import bare `lit`, and Chromium fails 86 of 87 files.
D. Preact: `rename-mangle-properties` skips `.html` ids (configs/preact), on every side. Otherwise
   Chromium's bundled build Babel-parses `__vitest_orchestrator__.html` and fails.
E. Vite 8.4.6 `dist/node/module-runner.js`, `createBundledModuleHotContext`: with HMR off (Vitest's
   workers) it returns undefined, but the code Rolldown emits for a bundled CSS module calls
   `hot.accept()` and `hot.prune(...)` unconditionally, so a test file that imports CSS fails at
   load ("Cannot read properties of undefined (reading 'accept')"). Returns a no-op context instead.
   `T986_NO_HOT_STUB=1` turns it off. Affects module-runner environments only (Chromium has an HMR
   client).
F. native-dom (installed `@native-dom/vitest/dist/browser/vitest-internals-2e606721.js`, the rpc
   wrapper behind fetch-ahead), with `T986_DEDUPE=1` only (sides ending in `-dd`): keys a fetch of a
   relative chunk id (`./x.js`, `../x.js`) by the file it resolves to from its importer, and answers
   repeats from the first request. Without it the runner fetches a shared chunk once per importing
   chunk (umbraco-ui: 6505 server fetches for 87 files, the rolldown runtime 1747 times).
   patches/native-dom-vitest-internals-dedupe.diff. The file is hard-linked into every suite copy
   of the install, so the toggle keeps other sides unchanged.
