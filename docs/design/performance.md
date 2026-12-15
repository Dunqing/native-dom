# Writing fast runtime code

Fewer allocations, less GC and less work per call on the runtime's hot paths are
a goal in themselves, not only for measured hot spots. The targets
are in `defaults.md` ("Performance targets"). These rules apply to
`packages/runtime/src`; each comes from a measured case.

## Hot paths

A hot path runs per node, per attribute, per listener or per event: tree
building and mutation, traversal getters, attribute access, listener
registration and dispatch, and everything a `Window` does per test file. Code
that runs once per module or per window may trade speed for clarity unless a
profile says otherwise.

## Rules

- **Count napi calls first.** A napi call costs about 50 ns before it does any
  work, more than most of the JavaScript around it (`parentNode` is about 85 ns,
  55 of them the call). Don't make one to learn something the code already
  knows: a deferred element (`pending-element-init.ts`) has no parent, so
  `#setAttribute` doesn't ask whether it is rendered. Several reads that always
  go together belong in one native call; that is native-core work, so keep the
  JavaScript side able to take it.
- **Read tree links from the shared mirror.** `parentNode`, `firstChild`,
  `lastChild`, `previousSibling`, `nextSibling` and `isConnected` read a
  `Uint32Array` over native-core's copy of every node's links
  (`tree-links.ts`, `document/link_mirror.rs`) instead of calling native:
  about 25 ns a read instead of 75-85 ns. The store writes the copy on every
  link change, so nothing is cached or invalidated. Chunks of 1024 nodes are
  allocated when the runtime first reads them and never move, so a typed
  array stays valid as the store grows; each array's finalizer owns its
  chunk. Without external buffers (Electron) `linkChunk` returns null and
  the getters call native as before. `isConnected` walks at most 12
  ancestors in JavaScript (about 7 ns each) and asks native past that.
- **Return one string, not an array, from a native call.** Building a
  JavaScript array costs about 130 ns per element: four computed values came
  back in 708 ns as an array and 497 ns as one NUL-separated string, split in
  JavaScript (`styloComputedValues`). An inline style write is one call that
  sets the property and returns the new `cssText` for the style attribute, and
  `checkVisibility` is one call that walks the flat tree natively.
- **Return fixed-size numbers through a shared typed array.** A layout box is
  26 numbers: `layoutBoxInto` writes them into the document's geometry buffer, a
  `Float64Array` over native memory handed out once (`layoutGeometryBuffer`),
  and returns a status number, and the runtime refills the element's cached box
  object in place. A box read after a change went from 862 to 192 B of JS heap
  and 2 to 0 Rust allocator calls, 2.6 to 1.0-1.4 µs (`clientWidth`, 304fd5a,
  release+layout). Without external buffers the runtime calls `layoutBox` as
  before.
- **Walk the tree in Rust, not through wrappers.** A JavaScript loop over
  `parentNode` or `getRootNode()` costs a napi call and a wrapper per
  ancestor. Insertion's host-including ancestor check is one
  `hostIncludingContains` call, and what an inserted subtree updates (window
  named properties, forms, and the elements whose insertion steps run) is one
  `connectedInsertedNodes` call, which also answers whether the parent is
  connected and returns null, allocating nothing, when the subtree has no ids,
  forms or elements with insertion or post-connection steps. Reuse its list
  for opt-in script evaluation. An insertion with no such elements can skip
  reading script settings entirely, and a connected subtree needs no second
  selector search for scripts.
- **Keep one live object per node for collection getters.** `attributes`,
  `children` and `childNodes` return the same object on every access, as the
  DOM Standard requires, and refill it only when the document's version (and,
  for attributes, the Attr-record counter in `attribute-nodes.ts`) says
  something changed. A collection that belongs to a node passes it as
  `owner`, so the collection follows the node when adoption gives it a new
  document and native id. The other collection getters (`table.rows`,
  `document.forms`, `map.areas` and the like) keep theirs on the node through
  `cachedCollection`; `getElementsBy*()` keep theirs per node and name only
  while something holds them (`weaklyCachedCollection`), as Chromium does, so
  a page that asks for many names doesn't keep a list for each. All lists
  share one proxy handler, and a named read (`list.then`, `"x" in list`) is
  answered from a name index built once per document version, not by reading
  every element's attributes.
- **No per-call option objects or closures.** Read the fields of an options
  argument directly instead of normalizing it into a new object, and loop
  instead of passing a closure to `some` or `findIndex`. `addEventListener`
  and `removeEventListener` do both.
- **Don't copy to iterate.** Copy a list only when callbacks can change it
  while it is iterated, and not when the copy can't differ: `_invoke` copies
  its listeners only when there is more than one.
- **Prefer arrays to a `Map` for a few entries.** A `Map` is several objects,
  and iterating it allocates an iterator and an entry array per step. Pending
  attributes are two parallel arrays, which go to the native call as they are.
- **Give an object its shape up front.** Adding a property later changes the
  object's hidden class, and `Object.defineProperty` on an instance is slow.
  A class field set in the constructor (`EventTarget`'s `#listeners`) keeps
  every instance on one shape; a fallback covers objects that borrow the
  methods without the field, such as a `Proxy` of a node.
- **Keep a node's internal fields out of its own enumerable keys.** Chromium's
  nodes have none (a document has only `location`), and libraries walk nodes with
  `Object.keys` and `JSON.stringify` (Svelte's custom-renderer tests; a
  `_document` key led them into the document's cycles). A field every node has is
  keyed by a symbol from `internal-symbols.ts` (`NODE_DOCUMENT`, `NODE_ID`, ...),
  or private when only its class reads it: either costs what a string key does,
  where a prototype getter over a private field cost about 12 ns more per read in
  unoptimized code (a `Proxy` of the node can't read it either). Symbol keys are
  still enumerable, so a spread or `Object.getOwnPropertySymbols` sees them; a
  non-enumerable field takes a `defineProperty` per node, about 90 ns. A
  document's own internals (`_native`, `_associatedWindow`, `defaultView`, ...)
  are non-enumerable data properties, defined once per document in one order, so
  documents still share one fast shape. Interface constants (`HAVE_ENOUGH_DATA`)
  belong on the prototype, not in instance fields.
- **Add members to a prototype in dictionary mode.** V8 copies a fast-mode
  prototype's descriptor array on every new property, so a loop of `defineProperty`
  calls is quadratic. An installer calls `beginPrototypeSetup` (`prototype-setup.ts`)
  first, which defines and deletes one property; see [Runtime load](#runtime-load).
- **Put a declaration's CSS attributes on the prototype.** Chromium answers
  `style["margin-top"]` and `style.WebkitTransition` as named properties of each
  declaration, own and enumerable (`Object.keys(el.style)` lists about 1,000 names).
  native-dom defines every spelling (camelCase, the CSS name, and capital-W `Webkit` for
  -webkit- properties) as prototype accessors that share one getter and setter per
  property (`css/style-declaration.ts`), so a declaration holds no entries for them
  and its Proxy needs no `ownKeys` trap. `Object.keys` and own-property descriptors
  differ from Chromium; reads, writes and `in` match.
- **Keep Proxies to what scripts can see.** Every access through a `Proxy` runs
  its trap, about 4x a plain object's access. A declaration scripts read by
  index needs one, but the computed styles behind `getComputedStyle` are the
  runtime's own and skip it (`internalDeclaration`); a trap that hands out
  methods binds each once per object, not on every access.
- **Don't key short-lived objects in a WeakMap.** Adding an entry cost about
  0.4 us and leaves an ephemeron for every GC to trace, which was most of a
  `getComputedStyle` call (0.6 us on 126f186, release binding). The
  declaration Proxies it hands out keep their declaration in a private field of
  the Proxy instead (a private brand check runs no trap). That allocates about
  160 bytes against 40 for the entry, so the screen's `style` probe allocates
  12% more JS bytes per op, but its GC time falls by about 76%: the ephemerons
  cost the collector more than the bytes. Long-lived declarations
  (`element.style`, `rule.style`) keep the WeakMap, as the field would stay
  with them. Static node lists (`querySelectorAll`) do the same, and live
  lists, which a node keeps, keep the WeakMap. A `FinalizationRegistry`
  registration costs more still (about 650 ns, mostly in GC), so static lists
  made in one task at one mutation version share their pins' registration
  (`TreeLinks.pinForList`, [`node-lifetime.md`](node-lifetime.md#counted-pins)):
  a one-match `querySelectorAll` went from about 1.4 µs to 0.45 µs.
- **Iterate a collection behind its Proxy.** `Array.prototype.values` and
  `forEach` read every index through the Proxy's traps, which made iterating
  `childNodes` about 9x slower than the collection's own iterator, so
  NodeList keeps its own `values()`, `forEach()` and `@@iterator` and takes
  only `keys()` and `entries()` from `Array.prototype`. The methods it hands
  out are unbound and find the collection behind the Proxy themselves.
- **Cache derived strings.** Converting case allocates a new string on every
  call; `createElement` keeps the node name of each tag it has seen, bounded,
  since callers choose the names.
- **Read layout and styles for observers at the rendering step.** Resize and
  intersection observers mark targets on `observe()` and on style, class or id
  writes, and the window's rendering frame reads each marked target once, as
  Chromium gathers observations while it updates the rendering. Reading in
  `observe()` and on every write made a style write on an observed element
  about 28 µs (now 3 µs). Without native layout an intersection entry reads its
  rects only when asked: they cost a restyle, and callers mostly read the ratio.
  Observers find the frame through the document's runtime window, as test
  environments populate a global as `defaultView`.
- **Skip per-read work that can't change the answer.** A computed-style read moved
  the Stylo animation clock to `performance.now()` on every call, which only matters
  when something may animate: it now skips the clock while the document's CSS text,
  CSSOM and the engine (`styloMayAnimate`, memoized per style and CSS version) say
  nothing can, and a read whose sheet push finds out sets the clock before its
  restyle. `usedStyleValue` answers properties that never take a used value with one
  `Set` lookup. A cached `getComputedStyle(el).display` went from about 555 to 450 ns.
- **Cache failures callers probe for.** Libraries test support in a loop
  (Floating UI calls `matches()` in try/catch for top-layer pseudo-classes on
  every position update, which threw for `:modal` until native-dom supported
  it), so a selector that fails to compile is cached with its error like a
  handle.
- **Keep per-element state on the wrapper, not in a document map.** An element
  made by `createElement` or `createElementNS` (SVG and MathML with a lowercase
  name) keeps its namespace on the wrapper (`RECORDED_NAMESPACE`), and its local
  name is its node name in lowercase, so `Document`'s namespace and local-name
  maps hold only the elements that need them; a deferred element's pending
  attributes and text are a field on the node (`PENDING_INIT`), not a `WeakMap`
  entry, and applied inits are reused. A `createElement` + `setAttribute` +
  `appendChild` loop retains 287 instead of 344 bytes per element, and builds a
  row 25-30% faster. The insertion that applies a pending init passes its last
  attribute and its text as plain arguments (`appendChildWithTextInit`,
  `appendChildWithAttributeAndTextInit`), after a `setAttribute` call for each
  other attribute: converting the arrays costs napi calls per entry, and
  `appendChildWithElementInit` was 5-15% slower per element with 2 to 6
  attributes (raw binding, release `--features layout`, `23b0f92`).
- **Defer only what nothing can observe.** An element defers its attributes
  and text only while it has no parent, no children and no shadow root, so no
  selector run from another node reaches it (`y.closest(".a")` from a child
  sees the class set on its parent). React and Vue set an element's
  attributes after appending its children, so a non-leaf element applies them
  at once. Removals aren't deferred: an attribute removed and set again goes
  last, as the DOM Standard and Chromium order it, which an entry kept in
  place in the pending init can't express.
- **Skip type checks a lookup already implies.** `flushPendingElementInit`
  runs on every tree read; only elements get a pending init, so it reads the
  node's field without an `instanceof Element` first.

## Per-window setup

Each Vitest test file starts a fresh worker, so its window and globals are made
cold, once per file, and count in full towards own cost.

- **Don't touch Node's lazy globals.** Node defines `Headers`, `Request`,
  `Response`, `WebSocket`, `FormData`, `MessageEvent`, the web streams, the
  message ports and Web Crypto as lazy data properties: the first read, the
  first `Object.getOwnPropertyDescriptor` and any `Object.defineProperty` over
  one load its module, which `delete` does not. The undici ones share a load
  of about 20 ms, which was 58% of the environment's setup on TanStack Query;
  copying `globalThis.Headers` into a window field and Vitest's
  `populateGlobal`, which reads `FormData` and `WebSocket` to save them, each
  paid it. A window exposes these as accessors that read the host on first use
  (`host-globals.ts`). The Vitest environment installs globals itself, with
  `populateGlobal`'s keys and accessors, leaves a host class the window hasn't
  read on the global as it is, deletes a lazy global before replacing it, and
  restores only the globals it saved: teardown, which Vitest runs as the worker
  stops, deletes the lazy ones it replaced. In a cold worker Node's `Request`
  initially resolves relative URLs through undici's global origin
  (`Symbol.for("undici.globalOrigin.1")`). Reading `AbortController` in page
  code installs the window's `Request` for dependent signal ordering. This
  can load undici, so reads from Vitest's own timeout machinery are excluded.
  VM workers already read `Request` to track handles and install the window's
  constructor during setup. In a cold worker undici loads after setup has replaced `Event`, `EventTarget` and `File`, which it reads
  as it loads (its `MessageEvent` extends `Event`, and Node dispatches that
  event with its own `EventTarget`, as a `BroadcastChannel` message on VueUse
  showed): until undici has loaded, those three globals give Node's classes
  to a caller inside undici, found from a three-frame stack. Node 26 adds
  undici's `CloseEvent` and `ErrorEvent`, which windows also define, to the
  lazy globals: until `hostLazyGlobalNames` listed them, the first window's
  interface tagging read the host's `ErrorEvent` and loaded undici, about 21 ms
  per worker and 24% of Ariakit's environment time (its pnpm install runs Vitest
  on Node 26). Recheck the list against each new Node major.
- **Tag interfaces from lists.** The first window gives each of its
  interfaces' prototypes the `Symbol.toStringTag` Web IDL defines, where the
  class doesn't already report it. Finding those on the window (its ~430
  interface names, each prototype's current tag through
  `Object.prototype.toString`) took about 2 ms per test file, so
  `interface-tags.ts` keeps the result as three lists (tagged, exposed
  `EventTarget` interfaces, per-window classes), and `interface-tags.test.ts`
  finds them the old way and prints the lists when they no longer match (t533).
  Later windows check only their per-window classes.
- **Leave shared values as data properties.** The window's ECMAScript
  built-ins and the host classes it shares (`Math`, `Promise`, `Map`,
  `Reflect`, the typed arrays) are the global's own objects, so the
  environment leaves them as they are instead of installing a forwarding
  accessor: with one, every `Math.max` or `new Map` in test and app code ran a
  getter and a megamorphic load, 0.97 s (about 8% of DOM CPU) on nuxt-ui.
  Writes to those globals then no longer reach the window object, which
  doesn't read them.
- **Parse a stylesheet once per process.** Test files load the same framework
  CSS into each new window, and parsing is most of a large sheet's cost (733 KB
  of Vuetify CSS: about 25 ms and 7 MB of Rust per window). Sheets of the same
  text share one parsed `StylesheetContents`, as Chromium shares a
  StyleSheetContents (`stylo/sheets.rs`, `ContentsCache`): each sheet keeps its
  own Stylo sheet, media list and CSSOM state, and clones the contents onto its
  own lock before its first edit, a write through `rule.style` included. Reading
  `rule.style` copies nothing: the blocks handed out are recorded, and the clone
  points each one still held at its copy.
  The text is the whole key, because the URL data, origin, quirks mode and
  prefs are the same for every sheet; sheets with `@import` rules aren't
  shared. Short sheets are shared too, as Chromium caches a document's inline
  sheets by text whatever their size: Emotion writes a `<style>` per rule
  (about 200 bytes), and MUI's tests write the same rules again after each
  test's cleanup, so its suite parsed each text about five times per test file
  before (`#replaceRules` 1.0-1.35 s down to 0.44-0.60 s of DOM CPU). The cache is process-wide, because Vitest's threads pool runs
  each test file on a new thread, so the cached copy is held under Stylo's
  read-only lock, which any thread can read and none can write. Stylo's deep
  clone keeps a nested-declarations rule's block under its old lock, so those
  blocks are rewrapped before the clone. Contents no sheet holds are trimmed to
  2 MB, counting each entry's text plus 256 bytes; an eviction pass walks every
  entry, so it runs only on a miss, once per 512 KB of newly cached text. Nothing
  runs when sheets go away, so after a window with more than 2 MB of CSS closes,
  all of it stays cached until enough new text arrives: the bound is the largest
  set of sheets in use at once, plus 2 MB. Kept (decision D5 of the 2026-12-03
  audit): in a threads pool the next test file usually loads the same CSS, which
  then costs no parse. Stylo builds
  cascade data per document, so the stylist (1.5 MB
  for Vuetify) isn't shared.
- **Make CSSOM rule objects on demand.** `sheet.cssRules` is a live
  `CSSRuleList`, and a sheet makes a rule's object only when an index first
  reads it. CSS-in-JS libraries in speedy mode append with
  `insertRule(rule, sheet.cssRules.length)`; with a rule object per insert that
  kept 565-571 B of JS heap per rule, and now 0-6 B (t255 `nd-bench4.mjs`).

## Closing a window

`close()` drops the document's native style and layout engines
(`disposeRendering`), most of its native memory: a closed window still
referenced kept 18.9 MB of Rust for 10,000 nodes and 400 rules, 5.5 MB after.
As in Chromium, a document without a browsing context is not rendered, so
styles and geometry then fall back to the unrendered answers, and its nodes
stay usable for tasks that run after a Jest teardown. Dropping the engines
costs about 3.5 ms there, so the Vitest environment, whose teardown runs only
as the worker stops, closes with `_closeBeforeExit()` and leaves them to the
exit. Rendering keeps no strong reference to a document: the animation-time
memo used to hold the last one read, with all its native state, after every
reference to its window was gone (18.8 MB in the same probe, 0.3 MB now).

## Code caching

The runtime compiles its own bundle with a V8 code cache, and only its own
bundle. `vp pack` builds the ESM bundle, then `build/script-bundle.mjs` turns it
into `dist/index.script.js`, a classic script that takes `createRequire` and
the module URL and returns the exports, and replaces the bundle with a small
ESM module. With the package's three entries (`.`, `./register`, `./internal`)
the bundle is the chunk they share, so all three get one runtime instance from
the one script. That module's loader (`build/code-cache-loader.js`) compiles
the script with `vm.Script` and `cachedData`. Compiling the 1 MB bundle was
about a quarter of native-dom's own cost on TanStack Query's suites,
since Vitest runs every test file in a fresh worker.

- **Where.** `node_modules/.cache/native-dom/` of the outermost `node_modules`
  the package is installed in (in the workspace, the package's own
  `node_modules`), else `<tmpdir>/native-dom-<uid>/`. Cached data is
  executable code, so the temporary directory is used only when it is the
  user's own and writable by no one else.
- **Key and checks.** The key is the script's build hash, the Node and V8
  versions, the platform and architecture, `process.execArgv` and
  `NODE_OPTIONS`. The file name holds the build hash and a CRC-32 of the whole key,
  and the file's header holds the whole key, compared in full. V8 itself
  rejects data from another V8 version, flags or source length, but not
  damaged data: a flipped byte crashed the process in the deserializer, so the
  file also carries a CRC-32 of the data, checked before V8 sees it. The
  loader uses `node:zlib` for both rather than `node:crypto`: Vitest's workers
  haven't loaded either when the runtime loads, and loading `node:crypto` and
  hashing the 1.1 MB cache with SHA-1 cost about 2.6 ms per worker against
  about 1 ms (t533). Missing, damaged or rejected data is ignored and rewritten.
- **When.** A process without a usable cache writes one after the first
  `Window` is built (`code-cache-hook.ts`; the write runs on a timer after
  that), so the cache also holds the functions a window's construction
  compiles. It writes it again, synchronously, when a window closes (Vitest
  and Jest close it as the worker stops), so the cache also holds the DOM
  functions that file's tests compiled lazily; later workers would otherwise
  compile each of them again. The file is written to a temporary name and
  renamed into place, so concurrent workers read a whole file or none, and the
  last writer wins.
- **Effect of the write at close** (70eefa3, release binding, Node 22.23.5,
  Nuxt UI, 6 interleaved rounds, 12 profiled runs per side). Own cost fell
  from 19.25 s to 17.22 s, with DOM CPU 13.32 s to 11.34 s and DOM's share
  of worker CPU 5.8% to 5.0% in every round. The cache grew from 748 KB to
  949 KB, and with a warm cache environment time rose by 0.1-0.5 s from
  reading it. Wall time and peak PSS did not change.
- **Effect** (38230ac, release binding, Node 22.23.5, 5 interleaved rounds
  with an A/A control). Own cost on TanStack Query: react-query 1988 and
  1953 ms (A, A') to 1618 ms, 3.35x to 4.11x less than happy-dom; solid-query
  1009 and 1040 ms to 829 ms, 3.28x to 3.99x. Environment time falls by about
  400 ms and 120 ms. A fresh process's import fell from 37.6 to 23.4 ms and
  its first window from 7.7 to 4.9 ms; its PSS after both went from 57.8 MB
  to 55.6 MB, and worker peak PSS in the suites didn't change (120 and 57 MB).
- **Costs.** One 0.7 MB cache file per install, Node version and set of
  flags. Stack traces name `index.script.js`; Vitest maps them back to the
  sources through `index.script.js.map`, but Node's `--enable-source-maps`
  doesn't map `vm.Script` code on Node 22.

Node's own compile cache (`NODE_COMPILE_CACHE`, `module.enableCompileCache()`)
stays off: it is process-wide. Before V8 13.7, a class whose scope has more
than 75 context locals (for example 73 private names plus a static private
method) records its class variable as an offset into a name hash table. A code
cache read under a new random hash seed rehashes that table, so a call like
`C.#s()` resolves the wrong private name: usually a miscompile (`TypeError:
Receiver must be class #fN`), sometimes a segfault in `ClassScope`
deserialization. Node's compile cache and `vm.Script` `cachedData` both
trigger it. V8 fixed it in `aac159d7de4a` (V8 13.7, crbug 409512701). Node 22
(V8 12.4) and 24 (V8 13.6) are affected, and Node 25 and later contain the fix
(checked from source, not run). Enabling Node's cache from the runtime would
expose users' own classes on Node 22 and 24, for about 10 ms per worker. The
repro is on the research branch, in
`research/browser-mode/data/2026-11-28-compile-cache/`; a Node backport request
is drafted there but not filed.

The runtime's own classes keep out of that shape, for its code cache and for
users who set `NODE_COMPILE_CACHE`: `Document` has about 100 private names, so
its per-name window descriptor factory is a static private field holding an
arrow function, not a static private method. The build lists classes with a
static private method and more than 58 private names in
`dist/code-cache-hazards.json`; with any listed, the loader doesn't use the
cache on V8 before 13.7, and `runtime-compile-cache.test.ts` fails, so such a
class is changed before it lands. The test also loads the runtime from a warm
cache five times, damages and swaps cache files, and starts concurrent writers.

## Runtime load

Isolated workers load the runtime per file. Managed workers reuse the process but
evaluate the runtime in a fresh realm per file. In both cases the top level is per-file cost
(about 13-15 ms of a 30 ms import on 50c5d3e, release binding). Most of it defines
observable members: classes are exports and window globals, and their prototypes'
own keys can be read as soon as the class can, so they can't be built on first use.
A split of the bundle into chunks loaded on first use was measured in t539 and not
made: emptying every function an import and `setup()` never call (1 MB of 1.6 MB)
saved at most 3.6 ms per worker before any cost of loading chunks. What the top level
keeps out instead:

- **Native binding.** `native-binding.ts` loads native-core once for the runtime and
  requires the platform's `.node` file itself, trying the files napi-rs's generated
  loader (native-core's `index.js`) would, in its order. That loader cost about 1.2 ms
  per worker to compile and run; binding load fell from about 3.3 to 2 ms. It falls back
  to the loader when the loader's choice could differ: a `NAPI_RS_*` override, a
  platform or libc it doesn't list, or no binary found. `native-binding.test.ts` checks
  that both load the same binary.
- **Work for features a file may not use.** Built on first use, such as editing's
  Unicode word-character regex (0.3 ms to create).
- **The bundle's exports.** The script returns them as an array, which the ESM wrapper
  destructures by position; a 700-key object literal cost about 0.4 ms and 90 KB.
- **Builtin namespaces.** `code-cache-loader.js` takes its builtins from
  `process.getBuiltinModule`: an ESM import of a builtin builds a namespace of all its
  exports (node:fs's reads its lazy `promises`, which loads fs/promises, streams and
  readline). A Vitest worker has already imported most of them; node:os and node:zlib
  it hasn't, and the loader's import fell from 1.10 to 0.92 ms there (t545, against
  59b7b5d).
- **Prototype property tables.** V8 keeps a class prototype in fast mode and copies its
  property table on every property added, about 24 bytes per member already there, so
  installing members one by one on an interface (ARIA reflection on Element, legacy
  reflected attributes, event handler attributes, SVG members) allocated hundreds of
  KB of copies. The installers call `beginPrototypeSetup` (`prototype-setup.ts`), which
  switches the prototype to dictionary mode first, as V8 itself does for a prototype a
  subclass extends. V8 makes it fast again once a property access site has used it a
  few times, so hot lookups are unchanged; an interface a file never uses stays in
  dictionary mode. The property is defined, not assigned: an assignment's inline cache
  makes a dictionary-mode prototype fast. Import allocation fell from 7.50 to 6.96 MB
  and the top level by about 0.6 ms (t545, against 59b7b5d, release binding with
  layout); creating and using one element of each tag afterwards allocates no more.
  Own keys, their order and descriptors are the same either way.

### Per-file setup allocations

Look for work repeated across hundreds of keys during startup, before V8 has
optimized the loop. Commit `0232f4362` illustrates three ways to reduce that work.

- **Filter before inspecting descriptors.** In `isUntouchedHostGlobal`, check
  the lazy host property table first. Only matching names need a descriptor
  lookup to verify the getter. Reading the property itself can load a module.
- **Avoid temporary tables.** Install HTML forwarders directly. For each SVG
  constant, pass one descriptor to both `defineProperty` calls. Preserve key order,
  descriptor flags and aliases. Keep prototypes and accessor functions local to
  each realm so a test can patch them without affecting another file.
- **Keep the original descriptors.** SVG interfaces share some members within
  a realm. Collect their descriptors once and install them in each interface's
  order. Defining the members on a temporary object and reading them back
  allocates a second descriptor per member.
- **Share names only.** The Vitest environment merges its extra names with
  Vitest's list once per worker, in installation order. Each window still
  contributes its own keys. Teardown deletes every installed key, so it only
  needs descriptors for existing host properties. When setup replaces a key
  twice, as it does for `dispatchEvent`, it checks the installed keys so it
  doesn't save the first replacement as the original host property.
- **Measure the specific loop.** In `populateWindowGlobals`, profiling showed
  that `for...of` allocated iterator results when walking large arrays and sets.
  These loops visit every key, so `forEach` worked here. Keep early exits and
  custom iterator behavior when other loops depend on them.

Run the [measurement screen](#measurement-screen) against two built checkouts.
For a quick check, set `BASE` to the parent checkout and run this command from the candidate.

```sh
pnpm --filter @native-dom/bench screen -- --sides="base=$BASE,head=$PWD" --probes=import-runtime,env-setup --runs=3
```

On Linux x64 with Node 26.15.0, the combined changes against `cb172b848`
reduced `import-runtime/jsAllocatedBytes` by 2.9% and `env-setup/jsBytesPerFile`
by 16.0%. Check retained bytes separately. The setup retention change was
within measurement spread, and Preact and Base UI Solid utilities runs did
not establish a consistent reduction in peak process memory.

## Garbage collection

In real suites, most GC time is scavenges (83% on Nuxt UI), and scavenge time
grows with the objects that survive, not with garbage: dead objects cost
nothing, so cutting short-lived allocation does not lower GC time (cutting a
microbenchmark's allocation by 29% changed no GC time). Profiled with only the
objects that outlived a scavenge (`HEAP_SAMPLE_SURVIVORS=1`), Nuxt UI's
survivors are 58% Node's module loading, 22% app and test code, 6% Vitest and
about 6% native-dom, most of that per-window setup and the runtime's module
evaluation. So:

- What helps is allocating less that lives: per-object side tables (a
  `WeakMap` or `WeakSet` entry per node, listener or callback) survive as
  ephemerons, and their backing stores grow by copying. `addEventListener`
  scans short listener lists and keeps a `WeakSet` of callbacks only for lists
  of 32 or more.
- Runtime methods on the element interfaces (EventTarget, Node, Element, HTMLElement and
  the HTML element classes) don't read members through `super`; they call the parent's
  implementation or accessor directly. TurboFan checks the map of a `super` read's home
  object, and test files patch these shared prototypes (user-event's `focus`), so the
  embedded map holds a finished file's functions and V8 keeps it, and the file's context
  ("Jest map retention" in `defaults.md`).
- Each document reports its node store to V8 as external memory, so major GCs
  that free detached trees come as native memory grows; a call that creates
  nodes adds one N-API call only when the estimate moved by 256 KB
  (`node-lifetime.md`, "Reporting native memory to V8").
- Young-generation sizing is an opt-in, `nativeDom({ youngGeneration: true })`
  (`@native-dom/vitest/config`; off by default, see "Young generation" in `defaults.md`):
  `--min-semi-space-size=32
  --max-semi-space-size=64`, about 90-130 MB more peak heap per worker (93 MB on
  nuxt-ui, 130 MB on Ariakit, forked workers, f093fc7; Ariakit wasn't measured
  on threads). It
  can't be part of the environment, because the environment loads inside a
  worker that has already started, and V8 reads these flags only when an
  isolate starts (`v8.setFlagsFromString` in a running worker changes
  nothing). Process pools get the flags through `test.execArgv`, after the
  user's own, written into the root and each inline project (Vitest reads
  `execArgv` per project, and an extending project starts from the root
  options as written, before plugins); thread pools get them through
  `v8.setFlagsFromString` in the main process, which new worker isolates read. Measurements are in
  `research/browser-mode/data/2026-11-29-gc/` (hand-set flags) and
  `2026-11-29-semi-space-default/` (the plugin, including a threads-pool run)
  on the research branch.

## Browser-mode modules

`@native-dom/vitest/dist/browser/` runs through Vite, not Node (`inlineDependencies` in
`browser/index.ts`: its modules import the `vitest/browser` alias). A worker runs one test
file, so each file fetches every module its setup imports from the main process, and the
main process's peak PSS grows with those bytes: on Preact's browser suite (86 files, 4
workers), 19 KB more in the eagerly imported commands chunk, even as a comment, raised the
main process's peak by about 30 MB with forks and the whole run's by 20 to 30 MB with
threads, while each worker's own memory stayed the same (`2026-12-03-t243/` on the
research branch). So code that only some tests reach loads on first use: the keyboard
(`commands/keys.ts` loads `keyboard-session.ts` and `input/keyboard.ts` on the first
keyboard action) keeps its key tables and default actions out of files that never press
a key. Capture timers that lazy modules need in an eager module (`commands/support.ts`),
before a test's fake timers can replace them.

## Measuring

Measure an allocation change with `scripts/perf/heap-sample.cjs` on the
research branch (`research/browser-mode-on-native-dom`): it keeps samples of
collected objects, which `node --heap-prof` drops. Time with interleaved runs
of a release binding, as `AGENTS.md` describes, and report a microbenchmark as
one, not as an end-to-end result.

### Measurement screen

`pnpm --filter @native-dom/bench screen` answers in about a minute whether a
change moved a cost, before any suite is timed. Each side is a built checkout
(a worktree with `pnpm -w build` or the package builds and a binding); each
probe runs in its own `node --expose-gc` process, rotating sides:

```sh
pnpm --filter @native-dom/bench screen -- --sides=base=/path/to/base,head=$PWD --runs=3 --json=/tmp/screen.json
```

It reports counters, which repeat exactly or within about 1%:

- `dist`: bytes a browser-mode worker fetches through Vite (the static import
  closure of `@native-dom/vitest/browser`'s entries, and the source maps they name)
  and the runtime's dist.
- `import-runtime`: JS bytes allocated and retained by loading the runtime,
  which a worker pays when it loads the environment.
- `env-setup`: the Vitest environment's setup and teardown, first file and per
  file after it.
- `jest-file-cycle`: Jest files that leave mocks on shared interface members;
  a file kept alive shows as live contexts and retained bytes per file.
- `create-element`, `parse`, `style`, `layout`, `events`: JS bytes per call
  over a fixed call count. JS bytes allocated are heap growth plus what every GC
  freed, so they don't depend on when GCs run.

With `--sides=label=path@binding.node`, a binding built with
`--features layout,alloc-counter` adds Rust allocator calls per probe, which
are exact. Times (`cpuMs`, `nsPerOp`, ...) are printed too, but they vary 15-130%
between processes (JIT decisions make them bimodal), so the screen resolves only
large time changes. A row is CHANGED when the sides' ranges don't overlap and the
change exceeds twice the larger side's spread, and at least 1%.

In CI the screen runs on every push to `main` (tier 1 of
[`regression-ci.md`](regression-ci.md)): `screen:side` builds each side from a commit
in its own worktree, with a `layout,alloc-counter` binding, and `--fail-on-changed`
fails the run when a counter row (never a time row) is CHANGED by more than
`--threshold` percent (2 by default). `--markdown=<file>` writes the changed rows
for the job summary, and `--json` lists the blocking rows under `blocking`.

On the changes timed this week, measured on release `--features layout`
bindings with 3 runs per side and an A/A without a CHANGED row:

| Change            | What the screen shows                                                    | Long-run finding                  |
| ----------------- | ------------------------------------------------------------------------ | --------------------------------- |
| 20c3769 + 2fa7a8a | `import-runtime` JS allocated +8.2% then +9.8% (+18.8%), retained +10.2% | env setup +20%                    |
| cec90fc           | browser closure +12.7 KB (+22.5%)                                        | Preact peak PSS +4-7%             |
| afd1983           | browser closure -18.8 KB (-25.2%)                                        | Preact peak PSS back              |
| 3f35001           | per Jest file: live contexts 8 to 2, 8.4 MB to 22 KB external retained   | Mattermost peak PSS -12%          |
| dcde128..136cce1  | nothing above +2.1%                                                      | Vuetify files mode +7.7% peak PSS |

The screen is enough to tell whether a change touched a cost it counts and how
much, and to bisect one: a side takes about 12 s to build when native-core is
unchanged. It doesn't replace timing when a task claims a time or memory
change, when the cost lies in what Vite transforms or serves in the main process
(the Vuetify case), or when the effect is a time change under 20%: then time the
slice t263 names for the regression type, then the suite.

### Native profiling

A binding built with the `native-profiler` cargo feature samples its whole
process with pprof-rs, driven by `setitimer(ITIMER_PROF)` and SIGPROF, so it
needs no `perf_event` access. The feature is off by default and is never part
of a published binding. When the binding loads with
`NATIVE_DOM_NATIVE_PROF_DIR` set, each process writes
`native-<pid>.folded` there as it exits (folded stacks, root first):

```sh
(cd packages/native-core && pnpm exec napi build --platform --release --features native-profiler)
pnpm --filter @native-dom/bench bench:real:install
pnpm --filter @native-dom/bench bench:real:raw -- --suite=nuxt-ui --dom=native-dom --runs=1 --warmup=0 \
  --env=NATIVE_DOM_NATIVE_PROF_DIR=/tmp/native-prof \
  --env=NODE_OPTIONS=--require=$PWD/packages/bench/src/realworld-cpu-prof-exit.cjs
```

The preload makes Vitest's workers exit on SIGTERM, so they write their
files. Don't combine the feature with `--cpu-prof`, since V8's profiler also
uses SIGPROF. The kernel delivers at most one SIGPROF per tick, so the sampling
rate is `CONFIG_HZ` (250 Hz on the cloud machines) whatever
`NATIVE_DOM_NATIVE_PROF_HZ` asks for. JavaScript frames have no unwind info,
so a sample taken in JavaScript has no frames, and one taken in Rust stops at
the napi entry point. The research branch's `scripts/perf/t80/rank-native.mjs`
splits the samples into Rust, JS execution, compilers, GC and other V8 work,
and ranks the binding's entry points. On Nuxt UI and Ariakit at 70eefa3, Rust
was 1.1% and 3.2% of the worker processes' CPU, so own cost there is mostly
the runtime's JavaScript and V8's per-worker compile
(`research/browser-mode/data/2026-11-30-t80-nuxt-ui/`).
