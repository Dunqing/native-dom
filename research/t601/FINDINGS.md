# t601: directus, realm vs vmThreads (eligibility only)

Main 8f0f758db (has b3254ee0e). Node v22.23.5, 4 CPUs. One run per side, fresh root (first run, so wall/PSS inflated, not timing data). No timed rounds: the harness drops failing sides, and realm and happy-dom-vm fail.

| side | exit | passed/total | skipped | wall | peak PSS |
|---|---|---|---|---|---|
| native-dom default | 0 | 118878/118909 | 30 | 200.6 s | 2186 MB |
| realm (native-dom, vmThreads) | 1 | 118878/118909, 0 failed | 30 | 166.5 s | n/a (see json) |
| happy-dom vmThreads | 1 | 118877/118909, 1 failed | 30 | 71.1 s | see json |
| jsdom vmThreads | 0 | 118746/118906 | 159 | 79.0 s | 9407 MB |

- **realm**: every test passes (same set as default), but the run exits 1 on 4 unhandled rejections: `TypeError: Cannot read properties of undefined (reading 'config')` at @vue/runtime-core 3.5.43 runtime-core.cjs.js:2698, attributed to `src/routes/login/login.test.ts` (a Vue app teardown/async work outliving the vm context). Harness treats unhandled errors as failure.
- **happy-dom vmThreads**: 1 failure: `image-link-click.test.ts > clicking a linked image > a Cmd/Ctrl+click opens the link in a new tab exactly once`.
- **jsdom vmThreads**: passes, but runs a different set (jsdom known failures: 159 skipped vs 30), so per-test ratios would be needed.
- Raw JSON/logs in `data/`.

Not timed. Needs a decision: tolerate the 4 unhandled rejections for realm (harness change) or fix the cause, and list the happy-dom failure as a known failure, before a comparison is possible.
