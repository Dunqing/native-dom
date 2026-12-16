# Changelog

## 0.0.12 (draft)

All published packages move to 0.0.12: `@native-dom/native-core` and its platform packages, `@native-dom/runtime`, `@native-dom/vitest`, `vitest-environment-native-dom` and `@native-dom/jest-environment`. No breaking API changes since 0.0.11.

### Upgrade notes

- **More `realmPool()` workers by default.** When you don't set `maxWorkers`, the plugins no longer cap Vitest's choice at four. The limit is now the smallest of the CPUs minus one, the performance cores and a quarter of memory at 600 MiB per worker (12 on a 16-core, 64 GiB M4 Max; 3 on a 4-CPU, 16 GiB runner). Suites run faster on large machines and use more peak memory (Directus about 2x faster with about 2x the peak). Set `test.maxWorkers` to keep the old count (`1c9d82a`).
- **`isolate: false` keeps Vitest's `forks` pool.** When you set `isolate: false` and no pool, `nativeDom()` no longer switches the project to `realmPool()`, which still gives each file a fresh realm and its setup cost. On React Query, Solid Query and Radix UI, `realmPool()` took 1.09-1.88x the wall time of `forks` with `isolate: false`. Add `@native-dom/vitest/reset` to the setup files; a `NATIVE_DOM_REALM_ISOLATE` warning fires once when it is missing, and once when you choose `realmPool()` together with `isolate: false` (`cb87878`).
- **Inline `realmPool()` projects reuse workers.** Inline projects sharing the root's Vite server no longer fall back to `isolate: true` (`cd8b2b4`).
- **Snapshots may change** where native-dom now matches Chromium 158: the `background` shorthand serializes like Chromium (`315bf91`), and `createElementNS(svg, "clippath")` is a plain `SVGElement` that keeps its name (`943376a`).
- **`selectionDirection` is `"forward"` outside macOS.** A selection set without a direction reads `"forward"` on Linux and Windows, as in Chromium 158, so a helper that lets the first Shift+Arrow choose the direction when it reads `"none"` (such as `@ariakit/test`'s `press()`) extends the selection the other way (`58eec0a`).
- **`<img>` with a `data:` or `blob:` source loads by itself.** It fires `load` or `error` one or two timer tasks after insertion, as Chromium does. Tests that dispatch `load` or `error` by hand, assuming images never load as in jsdom and happy-dom, can see the real event first (`b72e402`).
- **Element names keep their case outside HTML.** `createElementNS` with a mixed-case SVG, MathML or other non-HTML name serializes with that case (`<fooBar>`, not `<foobar>`), and a parsed lowercase `clippath` in an XML document stays `clippath`, as in Chromium 158 (`1f9b70c`, `7242352`).
- **Managed forks trade a little wall time for memory.** A managed fork now runs one synchronous full GC at each file's teardown instead of incremental marking. On Umbraco.UI and VueUse, peak RSS fell 15-34% and wall time rose up to 3% (`6e686c6`). On large heaps the fork collects only past a margin of 64 MB or a quarter of the live heap, and backs off when a collection frees no realm; on Element Web at 4 workers this cut fork starts from 13.5 to 9 per run and `NATIVE_DOM_REALM_LEAK` warnings from 27.5 to 16, with wall time within noise (`86e5f47`).
- **`realmPool()` keeps its realm forks across node-environment files.** A node file between two realm files no longer stops the realm fork. On Lexical (190 of 506 files select node), realm fork starts fell from 118-124 to 12-13 per run and median wall time from 137.2 s to 126.6 s (`692735c`).

### Features

- Vitest: a `NATIVE_DOM_REALM_ENVIRONMENT` warning names the happy-dom or jsdom files `realmPool()` runs in a VM realm (`3cded53`).
- Vitest: a `NATIVE_DOM_REALM_LEFTOVER` warning reports process listeners and replaced `process`/`fs` functions a realm-mode file leaves on its worker (`bbeedad`).
- Runtime: `<img>` with a `data:` or `blob:` source fires `load` or `error` outside browser mode, with `complete`, `naturalWidth` and `decode()` as in Chromium 158 (`b72e402`).
- Browser mode: arrow, page, Home and End keys scroll (`d8b9b3b`); input actions queue as Chromium does (`8e1a1f3`); microtasks run between a mouse move's events (`b48036e`).

### Fixes

- Vitest: the environment keeps working after a page replaces `process` (`44c1d2a`).
- Vitest: managed forks use the realm GC hints (`3925078`).
- Runtime: a realm's `fetch` rejects with the realm's `TypeError`, and the worker's errors and cloned `Request`s match the realm (`7625976`, `64e996e`).
- Runtime: a microtask checkpoint runs between a traversal's `popstate` listeners (`5b659c5`).
- Runtime: replacing children no longer goes through the live `childNodes` list (`19d4b60`).
- Layout: a space before an absolutely positioned box at a line's end hangs (`18d7f52`).

### Performance

- Native strings: ASCII strings return as Latin-1 and string arguments skip zeroing (`c371fa8`).
- `matches()` shares its result table between documents (`a5447b3`); `:focus-visible` toggles skip a focus list copy (`537cb88`).
- Event listeners are read with one load per target, so adding and removing listeners across element classes is 20-25% faster (`f529ff3`).
- HTML element wrappers find their interface in a `Map` instead of an 81-case `switch` (`d79bb92`).

### Docs

- The README and getting started lead with measured results against happy-dom and jsdom, from monitor-native-dom's full run 49610150164 over 26 open-source projects' test suites (`660e630`, `6ad46fe`, `b2740c2`).
- The quick start shows the `nativeDom()` plugin (`f531073`).
- `docs/agents.md` has one migration flow; comparing pools is opt-in and its script moved out (`449250e`).

### Native bindings

- The Linux x64 glibc binding builds against glibc 2.17, so it loads on older distributions; 0.0.11's needed glibc 2.43 (`54d80d6`).
- Windows bindings link the C runtime statically apart from the Universal CRT, so they no longer need `VCRUNTIME140.dll` (`b8ec2d6`).
- Each binding is smoke-tested on its build runner and its platform floor is checked before publishing (`6a7e64c`, `6294897`).
- Platform packages declare native-core's Node range (`f840613`).
- Published builds abort on panic, shrinking the binding from 10.5 to 9.5 MB (`946a5b0`).
