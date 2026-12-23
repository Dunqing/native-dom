# t978: Dify's web app on native-dom v0.0.15

Dify's web unit tests run on native-dom 0.0.15 with one config change. With Dify's own pool (`threads`), 18,228 of 18,819 tests pass, against 18,819 on happy-dom. 563 of the 589 distinct failing tests come from behavior where native-dom matches Chromium and the test depends on happy-dom (491), or from test helpers that call `window.happyDOM` (72). The other 26 point at native-dom: a documented FormData gap (25 tests) and the documented frame cadence (1 test). Under realmPool, a new `formData()` bug fails 2 more tests. No test passes only on native-dom. In this container, native-dom took 0.82x happy-dom's wall time on threads and 0.56x on `vmThreads`. Peak memory was lower on the full sequential shards and higher on the timing subset.

## Setup

| Item | Value |
| --- | --- |
| Project | langgenius/dify `2c39cc49`, `web/`, project `unit` |
| Files, tests | 2,095 files, 18,819 tests. `vp test list --filesOnly --project unit` lists 2,095 files, not the 2,744 in the brief. |
| Versions | native-dom 0.0.15 (`vitest-environment-native-dom`, `@native-dom/vitest`, `@native-dom/runtime` from npm), happy-dom 21.0.4, Vitest 5.1.2 via vite-plus 1.11.1, React 19.3.1 |
| Node, pnpm | Node 24.24.0 (official tarball), pnpm 12.29.0 |
| Machine | Claude cloud container, 4 vCPU, 15 GB RAM, Linux 6.18. All numbers are container numbers. |

Changes to Dify (`dify-config.diff`):

- `pnpm add -D vitest-environment-native-dom @native-dom/vitest`, as the README says. With `catalogMode: strict`, pnpm added both packages to the workspace catalog itself.
- `environment: process.env.TEST_DOM ?? 'happy-dom'`, so the same checkout runs both DOMs.
- `TEST_POOL` (`realm` selects `realmPool()` from `@native-dom/vitest/config`) and `TEST_EXP_SETUP` (a diagnostic setup file). Both are for this study and unset in the main runs.

`nativeDom()` wasn't used. Dify sets `environment` and `pool` itself, so the plugin would change nothing.

### Setup problems a new user would hit

1. **Test helpers that call `window.happyDOM`** (72 tests, 5 files). `test/viewport.ts` calls `happyDOM.setViewport()` and the header-opts spec calls `happyDOM.setURL()`. The migration guide's replacements, `window.resizeTo()` and `location.href = url`, made all 72 pass when tried.
2. **FormData bodies in Node's `Request` on `pool: "threads"`** (25 tests). This is a documented gap (compatibility.md, Known gaps). The README's Usage and Recommended settings sections don't mention it, and a user who keeps `threads` meets it.
3. **realmPool and Vitest's VM pools can't load react-sortablejs 6.1.4.** 171 of 2,095 files fail to load with `$882b6d93070905b3$re_export$Sortable is not defined`. The package's Parcel CJS bundle defines export getters for type-only re-exports that don't exist. Vitest's VM-pool CJS interop reads every getter, and Node's own CJS loader doesn't. happy-dom with `vmThreads` fails identically, so this is upstream. It still means that `nativeDom()`'s default pool would break 8% of Dify's files. Two other VM-pool effects, which also happen with happy-dom, cost 6 more tests:
   - `vm.Script#runInThisContext()` runs in the worker's context, where `window` is undefined (embed.spec, 4).
   - A spy on `Response.prototype.json` doesn't reach the realm's `Response` (webapp-response-races, 2).
4. **Environment only, not native-dom.** The container's Node 22 and its preinstalled pnpm shim failed Dify's `prepare` script (`Exec format error`). Installing pnpm under Node 24 fixed it.

## Pass counts

The runs were sequential, in 6 shards, one at a time. Wall and CPU times are summed over the shards, and peak RSS is the largest shard's process tree.

| Run | Passed | Failed | Not run | Wall | CPU | Peak RSS |
| --- | --- | --- | --- | --- | --- | --- |
| happy-dom, threads | 18,819 | 0 | 0 | 1,416 s | 4,347 s | 4,442 MB |
| native-dom, threads | 18,228 | 591 (153 files) | 0 | 1,246 s | 3,714 s | 3,313 MB |
| native-dom, realmPool | 16,669 | 541 | 1,577 (171 files fail to load), 32 skipped | 1,278 s | 3,812 s | 2,776 MB |

All 591 threads failures reproduced when only the 153 failing files were run, so none depends on test order. Category (d), flaky, is empty under threads. Under realmPool, connection-provider's README tests failed in one run and passed in another (flaky there, 2 tests).

## Classification of native-only failures (threads)

There are 589 distinct test names; 591 failures, because some failing tests share a name. The table is ranked by test count. Data: `final-classes.json` (test → class), `residual.md` (the evidence for the single-test classes) and `repro/` (Chromium 159.0.8154.112 and native-dom repros without Dify).

| Class | Tests | Files | Cat. | Cause and evidence |
| --- | --- | --- | --- | --- |
| location-unforgeable | 250 | 39 | b | `vi.spyOn(window.location, 'replace'/'reload'/'assign')` and `defineProperty(window, 'location')` throw, as in Chromium. Documented: migration.md, environments.md "Unforgeable location". |
| accname-inline-separator | 170 | 74 | b | `display` is `inline` in native-dom and Chromium and `""` in happy-dom 21. dom-accessibility-api 0.5.16 and 0.6.3 trim each child's text and add no separator between inline children, so `View<span> opens…</span>` gets the name "Viewopens…". dom-accessibility-api in Chromium gives the same, while Chromium's own accname gives "View opens in new tab" (`repro/accname*.{mjs,cjs}`). A setup file that reports `inline` as `""` makes all 170 pass (`rerun/exp-inline-display.ts`). Documented: migration.md, "Accessible names lose a space". |
| happydom-api-test-helper | 72 | 5 | c | `window.happyDOM.setViewport()` and `setURL()` in Dify's helpers. Fixed by the migration guide's replacements. |
| messageevent-source | 34 | 5 | b | `new MessageEvent('message', { source: { postMessage() {} } })` with a stand-in window (`test/iframe.ts`, popup mocks) throws, as in Chromium. A real iframe's `contentWindow` works (`repro/vt/message-event*.spec.mjs`). |
| formdata-node-request | 25 | 10 | a, known | The window's FormData in Node's `Request` and `Response` is sent as `text/plain` under threads. Documented gap ([One FormData](https://github.com/Dunqing/native-dom/blob/main/docs/design/environments.md#one-formdata)). realmPool passes 17 of them. Of the other 8, 2 hit the new realm bug below and 6 are in files realmPool can't load. |
| csv-bom | 11 | 7 | b | `Blob.text()` strips a leading U+FEFF in Chromium and native-dom. happy-dom keeps it (`repro/bom-chromium.mjs`). |
| request-body-used | 9 | 5 | b | ky 2.3.0 cancels the body of the request it passed to a mocked `fetch`. The test's `new Request(input, init)` then throws in Chromium and in Node's `Request` (`repro/ky-request.mjs`, `node.mjs`). |
| drag-datatransfer | 6 | 2 | b | `fireEvent.drag*(el, { dataTransfer: {…} })` leaves read-only fields, so the app's `dropEffect =` assignment throws. Chromium throws too. |
| computed-background-shorthand | 5 | 4 | b | `toHaveStyle({ background })` compares against the computed shorthand, which is Chromium's full string in native-dom (`repro/bg-chromium.mjs`). |
| d3-transition-frame-order | 1 | 1 | b | reactflow's `setViewport` transition applies on the next frame. Chromium and native-dom run React act's closing task first (Chromium: 40 of 40 trials). |
| resizeobserver-layout-off | 1 | 1 | b | With layout off (documented), the initial 0×0 ResizeObserver entry overrides the seeded width. happy-dom delivers nothing. |
| focus-removal-blur | 1 | 1 | b | Removing the focused button fires blur/focusout in Chromium and native-dom, not in happy-dom. |
| img-complete | 1 | 1 | b | A `blob:` image isn't `complete` at mount in Chromium and native-dom, so react-easy-crop doesn't render the crop area yet. |
| raf-spy-fake-timers | 1 | 1 | b | `vi.useFakeTimers()` replaces a spied `requestAnimationFrame`, an own data property in native-dom and Chromium. Under happy-dom, Vitest installs globals as accessors and the spy survives. |
| domparser-defaultview | 1 | 1 | b | A `DOMParser` document's `defaultView` is null in Chromium and native-dom, so Testing Library's `within()` has no window (`repro/domparser-chromium.mjs`). |
| frame-cadence | 1 | 1 | a, documented | dify-builder's `findByText` matches a streaming node that later frames replace. native-dom runs frames about 1.3 ms apart, and with 16 ms frames simulated the test passes 3 of 3. It wasn't run in Chromium. |

Totals: (a) 26 (25 of them the known FormData gap), (b) 491, (c) 72, (d) 0.

Under realmPool only, 2 more tests hit a new bug (below), and the 6 VM-pool tests from Setup problem 3 fail.

### New native-dom bug: realm `formData()` result fails `instanceof FormData`

Under realmPool, `await new Request(url, { method: 'POST', body: fd }).formData()` and `new Response(fd).formData()` return undici's FormData, which isn't `instanceof` the realm's `FormData`. The result was `false` and `false`, against `true` and `true` in Chromium 159 and happy-dom. File entries do pass `instanceof File`. oRPC's deserializer drops the form as a result: `test/__tests__/fake-api.spec.ts`, 2 tests.

- Repro: `repro/vt/formdata-parse.spec.mjs` (run with `vitest.realm.config.mjs`, `TEST_POOL=realm`). Chromium side: `repro/formdata-parse-chromium.js`.
- Likely area: `packages/runtime` `platform/form-data.ts`. The window's `Blob` and `File` accept Node's instances through `Symbol.hasInstance` (environments.md, "One Blob"), and `FormData` has no equivalent.
- Not checked: Vitest's VM pools and Jest, which use the same link.

### Side finding (no test affected)

`new DragEvent(type, { dataTransfer: {} })` accepts a non-DataTransfer object, where Chromium throws `TypeError`.

## Timing and peak memory

Measurement:

- 319 files: every 6th file of the suite, minus the 171 that VM pools can't load, so every side runs the same 2,824 tests.
- 3 rounds. The side order rotates each round. Sides s1 and s2 are both happy-dom on threads (the A/A control).
- Wall time, CPU time (user + sys of the process tree) and peak process-tree RSS sampled every 100 ms (`runm.py`).
- native-dom 0.0.15, Node 24.24.0, Dify `2c39cc49`. Container numbers. Medians below; raw data in `timing2/times.jsonl`.

| Side | Wall (median) | vs s1 | CPU | Peak RSS | Passed / failed |
| --- | --- | --- | --- | --- | --- |
| s1 happy-dom, threads | 193 s | 1.00x | 582 s | 1,517 MB | 2,824 / 0 |
| s2 happy-dom, threads (A/A) | 176 s | 0.91x | 532 s | 1,547 MB | 2,824 / 0 |
| s3 native-dom, threads | 159 s | 0.82x | 449 s | 1,934 MB | 2,726 / 98 |
| s4 native-dom, realmPool() | 183 s | 0.95x | 522 s | 2,032 MB | 2,733 / 91 |
| s5 native-dom, vmThreads | 108 s | 0.56x | 301 s | 2,261 MB | 2,733 / 91 |

Reading:

- The two A/A sides differ by 9%, so differences under about 10% aren't resolved.
- native-dom on threads is faster by 9-18% in wall time, at the edge of the noise, and by 16-23% in CPU.
- vmThreads is clearly faster: 0.56-0.61x the wall time and about half the CPU.
- realmPool is no faster than happy-dom here and 1.7x slower than vmThreads on the same files. Unverified hypothesis: Dify's heavy files push the managed forks past their 600 MiB RSS / 400 MiB heap restart thresholds, so workers restart often. A worker-restart count would settle it.
- Peak memory depends on the file set. On this set native-dom peaks higher than happy-dom (1.93 against 1.52 GB on threads). On the first timing set, which included 28 react-sortablejs files, and on the full sequential shards, happy-dom peaked higher:

  | Run | happy-dom | native-dom |
  | --- | --- | --- |
  | First timing set, 347 files including 28 react-sortablejs files (`timing/`) | 3.5-4.7 GB | 2.8-2.9 GB |
  | Full sequential shards | 3.4-4.4 GB | 2.4-3.3 GB |

  The first set's realm and vmThreads sides skipped those 28 files, so only its threads numbers compare.

## Proposed native-dom fixes, ranked by tests affected

1. **FormData in Node's `Request`/`Response` under forks/threads** (25 tests in Dify). The known gap's recorded cost is loading undici at setup, about 30 ms a file. Proposal: link the window's `FormData` lazily when a test first reads `Request` or `Response` through an accessor native-dom owns. Open question: how native-dom can reach Node's `Request` after `delete`, without loading it at setup.
2. **Realm `formData()` identity** (2 tests under realmPool). Give the window's `FormData` a `Symbol.hasInstance` that accepts undici's FormData, as `Blob` and `File` accept Node's. Or have `formData()` return the window's FormData.
3. **Frame cadence** (1 test, documented deviation). Frames about 1.3 ms apart against Chromium's 16 ms let a racy `findByText` see a transient node. No change proposed beyond the existing documentation.
4. **DragEvent `dataTransfer` type check** (0 tests). Chromium throws `TypeError` for a non-DataTransfer.

The other 563 failing tests need no native-dom change. Optional: one line on react-sortablejs and VM pools in the realm-mode docs, since `nativeDom()` defaults to realmPool.

## Upstream findings (recorded only; nothing posted)

- **Vitest VM pools** (`vmThreads`, realmPool): CJS interop evaluates every export getter. react-sortablejs 6.1.4's getters throw `ReferenceError`, so 171 Dify files fail to load. Node's own import of the same file doesn't read those getters.
- **dom-accessibility-api** 0.5.16 and 0.6.3: `computeMiscTextAlternative` trims each child's text before joining inline children. Testing Library in Chromium names `View<span> opens</span>` "Viewopens", where Chromium's accname gives "View opens".
- **react-sortablejs** 6.1.4: its CJS bundle exports getters for names it never defines.

## Monitor-native-dom: worth adding?

Yes, as an extended suite rather than a default one. Reasons:

- It is a large React 19 / vite-plus app: 18.8k tests on Base UI, Testing Library, ky, Lexical and reactflow.
- It is clean on happy-dom (18,819 of 18,819).
- Its native-dom failures are stable (all 591 reproduce file by file) and mostly Chromium-correct, so an expected-failure list stays meaningful.

It would take:

- Node 24.24 or later and pnpm 12.29. The workspace runs `preinstall: npx only-allow pnpm` and uses `catalogMode: strict`.
- The three-line config override (`TEST_DOM`, `TEST_POOL`), Dify pinned to a commit, and the two `window.happyDOM` helper swaps from the migration guide (or 72 expected failures).
- An expected-failure list of about 517 tests on threads, keyed by file and test name: 250 location, 170 accname, 34 MessageEvent, and smaller groups.
- realmPool excluded, or run with the 171 react-sortablejs files skipped, until the Vitest CJS interop issue is resolved.
- A shard (1/6 of the suite) for timing: the full suite takes about 21-24 minutes per DOM on 4 vCPU.

## Data (on wip/perf-2-t978, research/t978/)

| Path | Contents |
| --- | --- |
| `full/` | Full-run reports (gzipped Vitest JSON) and `times.jsonl` |
| `timing/`, `timing2/` | Timing runs |
| `full-compare.json`, `full-compare-realm.json` | Per-test differences |
| `classified.json`, `final-classes.json` | Classification |
| `realm-only-failures.json` | Failures under realmPool only |
| `rerun/` | Isolated reruns and the diagnostic setup file |
| `residual.md` | Subagent evidence for the single-test classes |
| `repro/` | Chromium and native-dom repros |
| `runm.py`, `full.sh`, `timing.sh`, `compare.py`, `classify.py`, `fails.py` | Tools |
| `dify-config.diff` | The Dify changes |
