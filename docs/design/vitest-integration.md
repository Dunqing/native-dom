# Vitest integration

Run ids in parentheses (v01-v15, t62) are measurements summarized, with every number's
commit and build, in `research/vitest/README.md` on the `research/browser-mode-on-native-dom`
branch.

Under Vitest 5, the module graph is most of a suite's cost. Every test file starts a fresh
worker with an empty graph, so loading modules takes 62-74% of worker CPU under native-dom,
and 97-99% of that repeats work an earlier file already did (v01, main 1eb1fe0, release
binding). native-dom's own environment costs about 75 ms per file, against happy-dom's ~316 ms
and jsdom's ~898 ms (v05, 38230ac). So making the DOM faster does little for wall time, and
the levers that matter belong to the suite's configuration, Node or Vitest. The sections below
say which of them native-dom sets, which it recommends, and which are upstream's.

## What native-dom sets by default

- `nativeDomBrowser()` keeps `pool: "threads"`. On bits-ui it ties forks on wall time (0.93-1.06
  against an A/A spread of 0.90-1.01) and uses less memory (v03). Forks wait longer on module
  fetch because a process pipe costs 2-3x a `MessagePort` per reply. That is Node's cost of
  process isolation, not a Vitest bug.
- Node's compile cache is not turned on. It saves 3-10% of wall time (v04, t62), but on Node 22
  and 24 it can miscompile classes with many private names, and the cache is process-wide (see
  "Code caching" in `performance.md`). It also raised Vuetify's PSS by 5-7% (t62).
- The environment keeps its globals restored at teardown. Vitest 5 tears an environment down
  only when the worker stops: per file with `isolate: true`, once per worker with
  `isolate: false`. Nothing runs after teardown, so leaving Node's lazy globals deleted can't be
  observed (v02).

- `location` is unforgeable, as in Chromium (v08). v07 found that two
  tldraw-editor files replace `window.location` and, in a reused worker, the replacement
  breaks the files after them. The runtime's `Window` has `window`, `document`, `location` and
  `top` as own, non-configurable accessors (WebIDL `[LegacyUnforgeable]`), each document has
  its own `location`, and each `Location` has its own members, `valueOf` and
  `@@toPrimitive`. Assigning `location` navigates (`[PutForwards=href]`). On Vitest's global,
  which is Node's global and not the window, only `location` is non-configurable. Suites delete
  or stub `window` and `document` to run code as it runs on a server
  (`vi.stubGlobal("window", undefined)`, `delete globalThis.document`), which no browser can do,
  so those two stay replaceable there. Tests that redefine, delete or `vi.stubGlobal` the
  location fail, as they do in Chromium; the real-world known failures list them. Teardown
  can't remove a non-configurable property, so the global keeps the accessor, reading
  `undefined`, and a later setup on the same global points it at its own window. The
  environment uses `@native-dom/runtime/register`'s accessor and state, so the two can take
  turns on one global (v23).

- A listener added with `window.addEventListener` sees the runtime's `Window` as
  `event.target`, `event.currentTarget` and `this`, not `window`: on Vitest's global, `window`
  is Node's global, and the window's methods are bound to the `Window` (in Chromium all three
  are `window`). Jest's environment behaves the same way. Left as it is for now (t258 decision
  D8, the default "no change now"): making the global the event target would change what
  existing suites see.

- `@native-dom/vitest`'s `dist/browser` is built without source maps (t350, t258 finding I10).
  In browser mode those modules reach the worker through Vite, which reads the map a module
  names and keeps it, with its `sourcesContent`, in the transform result and the fs module cache
  entry the worker reads for each file: 140 KB of maps beside 64 KB of code in the static
  closure of the browser entries (the screen's `browser:entries-closure-maps`, on main
  84847cd). The loss: a stack frame inside this package's browser code (a command or the
  setup file) points at the line in `dist/browser/*.js`, which is unminified, instead of at
  `src/browser/*.ts`; frames in the suite's own code map as before. The `.d.ts` maps go too:
  tsdown turns JavaScript maps on whenever declaration maps are, so the build passes
  `--no-sourcemap --no-dts.sourcemap`, and those maps pointed into `src/`, which the package
  doesn't publish. The package's Node entries keep their maps: Node loads them without Vite and
  reads a map only under `--enable-source-maps`.

- `nativeDomBrowser()` makes the client optimizer bundle `@testing-library/dom` from the ESM
  build its `module` field names (v13), a temporary workaround for a Vitest bug v10 found.
  Outside browser mode Vitest resolves with `mainFields: []` and without the `module`
  condition (`getDefaultResolveOptions` in Vitest 5.1.1), and the client optimizer inherits
  that. `@testing-library/dom` has no `exports` field, so it is bundled from its CommonJS main,
  and an ESM bundle can't re-export a CommonJS module's names: `@solidjs/testing-library` 0.8.10,
  which does `export * from "@testing-library/dom"`, loses all 78 of its names. The workaround
  is a `resolveId` plugin in the client environment's
  `optimizeDeps.rolldownOptions.plugins`, appended after the project's, mapping exactly
  `@testing-library/dom`; the module runner resolves it as Vitest configures it. Remove it when
  the peer range's lowest Vitest has the fix: the range is `>=5.0.0 <6`, so that means raising
  its floor to the first fixed release, since 5.0.0 never gets the fix. Upstream issue: not
  filed yet; like the warm-modules issue below, it is filed once native-dom is public.

- `nativeDomBrowser()` inlines a dependency that Vitest would leave to Node when Node would
  load a second copy of a package it uses (t228). Vitest externalizes the ESM files of
  `node_modules` packages, and Node resolves their imports without the project's
  `resolve.alias` and `resolve.dedupe`, the client optimizer's pre-bundles and the client
  environment's export conditions. The test files get Vite's copy and the dependency gets
  Node's: Preact's `preact-render-to-string` and `@preact/signals` loaded `node_modules/preact`
  while Preact's config aliases `preact` to its source (8 tests), `@solidjs/testing-library`
  loaded Solid's server build while Solid's plugin adds `browser` to the client conditions
  (base-ui-solid inlined it by hand; without that 2327 of 4823 tests fail), and Vuetify's `vue`
  alias (`vue.esm-bundler.js`) left `vue-router` and `@vuetify/v0` on Node's Vue. A browser
  serves every module through Vite, so there is one copy. The plugin adds a pattern to
  `test.server.deps.inline` (`dependency-copies.ts`) that matches a package's ES module
  files when one of its dependencies, peer or optional dependencies is aliased, deduplicated to
  another directory, pre-bundled, or resolves to another file under the client's conditions
  and main fields than under Node's (`node`, `import`, `module-sync` and the `--conditions`
  Vitest gives its workers). It reads `package.json` files, not imports, and caches per
  package. Vitest, Vite and pre-bundled files stay in Node, and so do CommonJS
  files: an inlined CommonJS module still loads its dependencies with Node's `require()`, so
  inlining it only evaluates it again for every test file. The first version inlined VueUse's
  `@vue/test-utils`, which Vitest's conditions resolve to its CommonJS build: 1.6 MB per file,
  +50 MB peak PSS (two installs each side), and Vue still loaded twice. Inlining everything
  (`server.deps.inline: true`) would also give one copy, but Vite would transform every
  dependency per file, which cost Vuetify about 1 s for Testing Library alone. Wall time and
  peak PSS stayed within the A/A spread on base-ui-solid, Preact, Vuetify, bits-ui, VueUse and
  Umbraco.UI.

- The browser path's worker reads the modules Vitest's fs module cache answers itself (t265,
  `readCachedModule()` in `vitest-internals.ts`, in the `rpc` wrapper below), when the file
  keeps the source map after the code (`//# vitestSourceMap=`, Vitest 5.1.2): the result it
  gives the module runner reads the code from the file each time it is asked for, and the map
  the first time. Vitest's own path reads the whole file into one string and slices the code
  and the map out of it, and the runner keeps the result (`module.meta`) for as long as the
  module is evaluated, so the whole file stayed alive in every worker: the transformed code,
  its map and the map's `sourcesContent`, a two-byte string as soon as the module has one
  non-Latin-1 character. The runner reads the code once to evaluate the module (V8 keeps the
  evaluated source itself); Vitest reads the map to map a stack trace, for every frame, so it
  is kept once read, and stack traces map as before. Files without a map after the code (Vitest
  5.1.0 inlines it into the code) are left to Vitest. When the `vue` alias made the pattern
  above inline `@vuetify/v0` and `vue-router` (8e608a0), each Vuetify worker kept 4.7 MB for
  v0's 521 KB components chunk alone, and Vuetify browser mode in files mode (t161 list,
  `--maxWorkers=4`) rose 8.6% in peak PSS against 8e608a0's parent. With this, its peak PSS is
  back at dcde128's (+0.3%; 8 rounds) and 6.1% below main 3f35001's, and wall time is 2.9%
  below main's (2.5% above dcde128's, within the run's spread). A version that kept the map in
  memory as its own string recovered only 4 of the 7 points (research
  `data/2026-12-03-t265/` on the research branch). Remove it if Vitest stops retaining the
  whole file (upstream issue: TODO, not filed yet).

- The browser path fetches a test file's modules ahead of Vitest's module runner (t197, t537;
  `refreshWarmModulesAfterEntry()` in `browser/vitest-internals.ts` wraps the worker state's
  `rpc`). The runner fetches a module, evaluates it and only then fetches its first import, so
  each module it doesn't have is one round trip to Vitest's main process after the other.
  - Every module the server returns as code has its static imports (`__vite_ssr_import__`)
    fetched at once, in parallel; the runner's own fetch of one is answered with that request.
  - A first setup file, `browser/fetch-ahead.ts`, resolves and fetches the later setup files
    and the test file as soon as it runs, so the server's transform of the test file overlaps
    the setup files instead of following them. Vitest's vm pools prewarm the same graph during
    environment setup (`prewarmModuleGraph`); the threads pool doesn't. The environment can't
    start it: a worker sets up its environment before it is told its test file.
  - Once the test file has been fetched, the warm-modules snapshot (`fetchWarmModules`,
    vitest#10708) is requested again and answers later fetches. Vitest requests it at the first
    dependency fetch, which comes from the setup files, so it covers only their graph. It holds
    only modules on disk (the fs module cache, off by default) and externals: Preact's holds
    nothing it can use.

  Preact browser mode (release `--features layout` binding, warmup + 6 interleaved rounds with
  an A/A install): on main 251ebfe, fetch wait 80.4 → 49.7 ms per file (A/A 80.5), wall 13.68 →
  13.37 s (A/A 13.93 s), Chromium/native 0.811 → 0.830; on main c23f490, fetch wait 89.5 →
  55.7 ms, wall 15.71 → 14.92 s (A/A 16.28 s), faster in all 6 paired rounds.
  base-ui-solid: fetch wait 48.5 → 40.5 ms per file (A/A 50.7), wall within the run's spread
  (3 rounds). The snapshot alone took base-ui-solid's fetch wait from 89 to 30 ms per file,
  wall −4.6% (bdd7af5). Peak PSS within the A/A spread on both. Data on the
  `wip/perf-2-t537` branch. A module fetched ahead that the runner never asks for (mocked by a
  module other than its importer, or after an import that threw) costs the server the
  transforms of it and the static imports under it, which the runner would have skipped.

  The Node path has no workaround: a suite whose own setup files import local code pays the
  snapshot's cost under any environment (n8n, jsdom-style: fixing it saved 10-12% of wall time).
  Remove the snapshot request once Vitest makes it after the test file's entry (upstream
  issue: drafted, to file once native-dom is public; reproduction
  https://stackblitz.com/edit/xwadyg6h; draft, prototype and measurements in
  `research/vitest/data/2026-12-02-warm-snapshot/` on the research branch).

- With `nativeDom({ reuseWorkers: true })`, the browser path's first setup file
  (`browser/reuse.ts`, 7db5e621) resets the module nodes under this package's `dist` before
  each file, as Vitest's `resetModules` does. Vitest skips ids matching `/\/vitest\/dist\//`,
  meant for its own `dist`, and that also matches `@native-dom/vitest/dist/`. Without the reset,
  this package's browser modules keep the first file's instances: a locator from the first
  file's `Locator` class fails the next file's `instanceof` checks (v17). Remove it once
  Vitest's pattern no longer matches scoped packages (upstream issue: drafted, to file once
  native-dom is public; reproduction https://stackblitz.com/edit/nluxmhtt; same research
  directory).

## What native-dom recommends

- Young-generation sizing, as an opt-in for suites whose profiles show heavy startup GC:
  `nativeDom({ youngGeneration: true })` (`@native-dom/vitest/config`) sets
  `--min-semi-space-size=32 --max-semi-space-size=64`, as "Garbage collection" in
  `performance.md` describes. Off by default ("Young generation" in `defaults.md`). Only a
  plugin can set them: the environment can't, because V8 reads them only when an isolate
  starts, and `NODE_OPTIONS` refuses `--min-semi-space-size` (v02).
- Reused workers, through `nativeDom({ reuseWorkers: true, isolatedFiles })` (see "Reused
  workers" in `defaults.md` for the pool). With plain `isolate: false`, the reset, a Testing
  Library cleanup and the files that leak module state split into a second project,
  tldraw-editor, VueUse and solid-query passed the same tests as the default in every round, at
  0.47x, 0.22x and 0.59x of its wall time and up to 33% more RSS (v04, 1eb1fe0). The plugin's
  pool resets the project's modules per file, so module state no longer needs the split; what
  still does (a dependency's state, a replaced global) goes in `isolatedFiles`. Recommend it
  only where it passes the same tests as the default. A suite's list can depend on test order,
  so confirm it over six or more runs. The list is the suite's to keep, so this stays opt-in.
  - `isolatedFiles` (v14) keeps the listed files in the reuse pool and
    gives each a worker of its own through the worker's `canReuse`, which Vitest 5's pool asks
    before reusing a worker (public `PoolWorker` API). Not a second project, as v04's split
    was: an `extends: true` project concatenates `include` with the root's, so an isolated
    copy would run every file, and with several inline projects on one root a listed file would
    run once per copy. Matching the files against each project's own root avoids both. Vitest
    batches a project's files into one worker when `maxWorkers` is 1, so the plugin warns
    there instead. Through the plugin (c43bdf2, release binding), VueUse ran at 0.25x the
    default's wall time and tldraw-editor at 0.32x, with the default's pass counts in 3 of 3
    rounds and about 1.5x its peak RSS; neither needs a list any more. Listing two files cost
    tldraw-editor 0.07x of the default's wall time. Data:
    `research/vitest/data/2026-12-02-v14/` on the research branch.
  - `maxFilesPerWorker` bounds reuse in the Node pools. The worker counts files as
    Vitest dispatches them and uses `canReuse` to turn down a batch that would
    exceed the limit. Vitest then retires the worker through its usual pool
    teardown. Keeping batches intact preserves Vitest's scheduling, including
    its single batch per project with `maxWorkers: 1`.
  - In browser mode too (v22), next to `nativeDomBrowser()` and with `youngGeneration: false`,
    on the same terms. On main fe25d54 (release `--features layout` binding) it took 0.50x the
    default's wall time on base-ui-solid, 0.82x on bits-ui and 0.64x on Vuetify (files that pass
    on both sides), 1.8-2.0x faster than Chromium, at 1.4-2.7x the default's peak PSS. Only
    bits-ui passed the same tests on its whole project: Vuetify lost one test in every reuse run
    and base-ui-solid 137-152, and `isolatedFiles` didn't fix Vuetify's. Numbers and data:
    "Reused workers in browser mode" in `defaults.md`.
- `NODE_COMPILE_CACHE`, set by the project, on Node 25 or later, or on Node 22/24 when its own
  code doesn't hit the V8 bug.
- Keep `fsModuleCache` on (Vitest 5.1's default). Turning it off costs 5-49% (v04).
- Keep native-dom external: no `server.deps.inline` for it, which made VueUse 1.20x slower
  (v04).
- Keep Vitest's default pool (forks) for jsdom-style suites. Threads doesn't change wall time,
  makes react-query's tests about 10% slower (v03), and breaks suites that set `TZ` per process.
- `maxWorkers` above the core count only for small suites (solid-query, 6 workers on 4 cores:
  0.88x).
- Don't use `deps.optimizer` for jsdom-style suites. It changed nothing on tldraw-editor or
  VueUse and loaded Solid twice (v04).

## What belongs upstream

- Vitest gives each file an empty module graph, and every environment pays for it. This is the
  limit on the happy-dom/native-dom wall-time ratio: 1.23-1.34x measured, and at most about
  1.37-1.52x with native-dom's own cost at zero (v01). A V8 code cache for the module runner's
  `vm.Script` would save an estimated 2-4%. No issue has been drafted.
- Vitest gives an environment no way to add worker `execArgv` (v02).
- `populateGlobal` reading descriptors loads Node's undici in Vitest's own environments, about
  15 ms per file (v02). native-dom installs its globals itself and doesn't pay it. The user
  handles this with Vitest directly.
- Vitest 5's `fsModuleCache` key covers plugin names but not their output. This is documented
  behavior: a plugin whose output varies must call `defineCacheKeyGenerator`. `nativeDomBrowser()`
  adds its install (package directory, version and the Vitest browser dist it resolves) to the key
  (v03, v15).
