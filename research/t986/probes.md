# Probes applied to installed packages (not functional changes)

1. `vitest/dist/chunks/index.CUq22WSZ.js` (Vitest 872d4b5 from pkg.pr.new), before
   `if (environment.bundledDev) return this.fetchBundled(...)` in `fetchInSpan`:
   `if (process.env.T986_TRACE) process.stderr.write("T986 fetch env=... bundled=... url=... importer=...")`.
   Prints every module fetch that reaches the server with its Vite environment and whether that
   environment is bundled. Used to prove what a run loads.
