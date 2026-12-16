# Architecture

native-dom is a DOM for tests that run in Node: a Vitest or Jest environment, and a stand-in for a real browser in Vitest's browser mode. The DOM's interfaces are TypeScript, the tree and the engines behind it are Rust, and the test-runner integrations are thin packages around one runtime.

## Packages

| Package                                                         | What it does                                                                                                                                                                                                               |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@native-dom/runtime` (`packages/runtime`)                      | The DOM: `Window`, every interface, events, CSSOM, forms, editing, observers, the browser profiles. Also `./register`, which installs a window's globals on Node's global for runners without an environment of their own. |
| `@native-dom/native-core` (`packages/native-core`)              | The Rust binding (napi-rs): the node store, the HTML parser, selector matching, serialization, Stylo and Taffy layout. Internal: only the runtime calls it.                                                                |
| `@native-dom/vitest` (`packages/vitest`)                        | The Vitest environment, the `nativeDom()` plugin (`./config`), the reset setup file (`./reset`), and browser mode (`./browser`: `nativeDomBrowser()` and `realmPool()`).                                                   |
| `vitest-environment-native-dom` (`packages/vitest-environment`) | One line that re-exports `@native-dom/vitest`, because Vitest resolves `environment: "native-dom"` as this package name.                                                                                                   |
| `@native-dom/jest-environment` (`packages/jest-environment`)    | The Jest environment.                                                                                                                                                                                                      |
| `@native-dom/bench` (`packages/bench`, private)                 | Microbenchmarks against happy-dom and jsdom, the WPT and happy-dom compatibility runners and the measurement screen. The real-world comparison and its harness are in monitor-native-dom.                                  |
| `@native-dom/oxlint-plugin` (`packages/oxlint-plugin`, private) | Oxlint rules that keep test suites fast and their tests meaningful.                                                                                                                                                        |

What each package exports, and why the surface is that small: [Public API](public-api.md).

## The JavaScript and Rust split

The runtime implements every interface in TypeScript: wrappers, attributes as IDL properties, events and dispatch, timers, observers, forms, editing, CSSOM objects and the window. A JavaScript object for each node it hands out wraps a numeric id into native-core's store. native-core keeps the tree and does the work that is cheaper in Rust and needs no JavaScript objects: parsing HTML (html5ever), parsing and matching selectors, serializing, computing styles (Stylo) and laying out (Taffy).

The runtime sends whole operations to Rust. One native call handles an `innerHTML` assignment, a `querySelectorAll()` search, an `outerHTML` read or a computed style lookup.

A napi call costs about 50 ns before it does any work. The runtime reads tree links, per-node flags, held-node marks and document-wide status words directly from shared typed arrays, receives fixed-size results in a shared buffer and batches related reads. See [Writing fast runtime code](performance.md).

On Nuxt UI and Ariakit (70eefa3), Rust accounted for 1.1% and 3.2% of worker CPU. Most of native-dom's cost came from the runtime's JavaScript and V8 compilation in each worker.

The runtime evaluates the `pattern` attribute with V8's `RegExp` and caches it for the native side, because a Rust regex crate would add 1.34 MB to the binding.

The DOM Standard and Chromium 158 decide behavior. Where browsers differ, native-dom follows Chromium and labels the Chromium-specific behavior so a second profile can replace it ([Browser profiles](browser-profiles.md)).

### Node store and link mirror

Each document has its own `DocumentStore`: an arena of 80-byte node records, with names as atoms, short strings inline, and id, class and tag indexes. The tree links are stored again in a link mirror, chunks of `u32` links, child counts and node flags the runtime reads as `Uint32Array`s, so `parentNode` and its siblings cost a typed-array read. The store frees removed subtrees once no wrapper, pin, range or iterator reaches them, and reports its native memory to V8 so collections come as it grows. Layout, lifetime and the reasoning: [Node storage and lifetime](memory.md).

### Style

Stylo, the style engine Servo and Firefox share, handles the cascade. It passed 112 of 114 style probes against 23 for the TypeScript cascade it replaced and restyled 7x faster (411344f).

Each document has a Stylo `StyleEngine` synced from the store (`stylo/engine/`). The runtime's CSSOM objects are views over Stylo's sheets and declaration blocks. Sheets with the same text share parsed contents within a process (`stylo/sheets.rs`). A flush [restyles only what changed](incremental-restyle.md).

Stylo's Servo build drops some properties and features Gecko has. native-core carries the ones real suites read and records the rest ([Stylo's Servo build: gaps and workarounds](stylo-servo-gaps.md)). Chromium's computed-value serialization and resolved values are patches in `stylo/profile/chromium.rs`, and the user-agent sheet is `stylo/ua.css`. Its Chromium-derived rules are written from the HTML Standard's rendering section (CC BY 4.0), not copied from Chromium's LGPL `html.css`. Where Chromium deliberately differs from the standard, native-dom writes its own rules (63bdef3).

### Layout

Taffy lays out a box tree that native-core builds from the styled tree (`layout/`). Native-core handles inline text, tables, form controls and replaced elements. Every binding includes Stylo and layout. Layout adds about 650 KB, and a single build covers browser mode, layout tests and benchmarks (2bac56b).

Browser mode always enables layout. The plain environments default to zero geometry because real layout can break assumptions in jsdom suites. An 8 px body margin can change how many rows fit in a virtual list (cc8a07c).

With layout off, computed CSS still works. Taking sizes from computed styles while leaving positions at zero would give inconsistent geometry. Instead, the runtime follows these rules.

- Element sizes (`offset*`, `client*`, `scroll*`) and bounding boxes ignore computed dimensions and positions. The root's `clientWidth` and `clientHeight` still report the viewport.
- `getClientRects()` returns one zero rect for a rendered element. A range's `getClientRects()` is empty, and its `getBoundingClientRect()` is a zero rect.
- `caretPositionFromPoint()` and `caretRangeFromPoint()` return `null`.
- `elementFromPoint()` returns `null` and `elementsFromPoint()` returns `[]` so input handlers can handle a miss.

With layout on, geometry follows Chromium: Taffy's `f32` results are snapped to Chromium's 1/64 px layout units ([Layout precision](layout-precision.md)), and a relayout rebuilds only the boxes that changed and reuses Taffy's results for the rest ([Incremental layout](incremental-layout.md)).

### Selectors and the parser

Selectors are parsed once, by Servo's parser, and matched by two matchers translated from that parse: indexed chains for the common shapes and Servo's matcher for the rest ([Selector engine](selector-engine.md)). The HTML parser keeps html5ever's tree as built, and adds the scripting flag, parser form owners and declarative shadow roots ([HTML parser](html-parser.md)). Scripts in markup don't run by default (happy-dom's `enableJavaScriptEvaluation` setting turns inline scripts on), and an external `<script src>` is never loaded.

## How a Window is created and closed

The runtime ships as a classic script compiled with a V8 code cache, so a worker's import costs a cache read rather than a compile of the bundle ([Code caching](performance.md#code-caching)). It loads native-core once per process (`native-binding.ts`).

`new Window(options)` checks its options, fixes the process's browser profile (the first window sets it, a later one asking for another throws), defines the window's own members from shared descriptor maps, and creates its `Document`, which parses the initial markup into a new store in one native call. A style engine starts when the document is first styled, and layout runs only when the window has layout on and a geometry read needs it. Observers, animation frames and the rendering step are driven from the window's tasks on Node's event loop.

`close()` marks the window closed, clears its timers, frames and idle callbacks, disconnects its mutation observers, releases layout observers and animations, aborts image loads, and drops the document's native style and layout engines (`disposeRendering`), most of its native memory. A closed window's nodes stay usable for code that runs after a teardown. `_closeBeforeExit()`, which the Vitest environment uses because its teardown runs only as the worker stops, does the same but leaves the engines to the exit ([Closing a window](performance.md#closing-a-window)).

## Test environments

How each environment puts a window behind the test's globals, and what it adds for tests: [Environments and the test global](environments.md).

- **Vitest.** `environment: "native-dom"` loads `@native-dom/vitest` and keeps Vitest's pool. The environment installs window members on the test global, leaves Node's lazy globals untouched until read and restores replaced members at teardown. See [Vitest integration](vitest-integration.md).
- **Jest.** `@native-dom/jest-environment` makes the window Jest's global, as jest-environment-jsdom does. Jest runs each file in a vm context in a long-lived worker, so its teardown restores the shared interfaces a file patched.
- **Browser mode.** [`nativeDomBrowser()`](vitest-integration.md#browser-mode) turns off Vitest's browser runner and implements its APIs in Node. It enables layout, integer timer ids, [image loading](image-loading.md), [tester focus](environments.md#focus-in-vitest-browser-mode) and [inline scripts](environments.md#dynamically-inserted-scripts).
- **Realm mode.** `nativeDom()` and `nativeDomBrowser()` select [`realmPool()`](realm-mode.md) unless the project specifies a pool. Each native-dom file gets its own runtime instance over the shared native core. Files selecting Vitest's `node` environment get a fresh process.

## Where code lives

```
packages/runtime/src/
  index.ts             the export list; register.ts and internal.ts are the other entries
  dom/                 Node, Document, Element, character data, fragments, shadow roots,
                       serialization, the XML parser
  html/                HTMLElement and the element groups (forms, media, table, embedded,
                       canvas, dialog and popover, scripting, resource and image loading)
  svg/, mathml/        SVG and MathML elements and SVG's value types
  css/                 CSSOM, CSSStyleDeclaration, typed OM, font loading
  events/              Event, EventTarget and dispatch, the event interfaces, pointer capture
  editing/             editing commands, Selection.modify, formatting
  animations/          Web Animations
  layout/              geometry, scrolling, observers, the rendering step, visual viewport
  window/              Window, timers, structured clone, media queries
  platform/            navigator, cookies, XMLHttpRequest, File, FileReader, FormData
  profile/             the Chromium and Firefox profiles (navigator values, browser choice)
  *.ts                 shared modules: tree links, wrapper groups, mutation, ranges,
                       traversal, collections, custom elements, register-globals
packages/runtime/build/
  script-bundle.mjs, code-cache-loader.js   the classic-script bundle and its loader
packages/native-core/src/
  lib.rs               module list, init, the browser profile record
  napi/                the #[napi] surface by area: document, tree, query, state, cssom,
                       style, layout, lifetime
  document.rs, document/  DocumentStore, link mirror, freeing, ranges, iterators, slots
  node.rs              the node record
  parser.rs, parser/   the html5ever sink and the parse cache
  query.rs, query/     selector parsing and the two matchers
  serializer.rs        HTML and XML serialization
  stylo/               the Stylo engine (engine/), sheets, declarations, UA sheets,
                       profile/ (chromium.rs, firefox.rs)
  layout/              box tree, Taffy, inline text, tables, replaced elements, hit testing
  v8_hints.rs          the V8 memory hints realm mode uses
packages/vitest/src/
  index.ts, config.ts  the environment entry and nativeDom()
  reset.ts, internal.ts
  node/                the environment, file reset, realm mode
  browser/             nativeDomBrowser(), realmPool(), the command table (commands.ts and
                       commands/), input/ (pointer, touch, drag, keyboard, caret), fetch-ahead
packages/jest-environment/src/index.ts
tests/compat/          WPT and happy-dom upstream expectations
benchmarks/            setup-budget baseline and microbenchmark history
```

The runtime's modules form no import cycle except through `index.ts`. A module imports a class it extends, and any helper it uses, from that class's module. It takes every other DOM class from `index.ts` and uses it only inside functions. So every base class loads before its subclasses. A module that must not be imported by a module it imports installs its function in it at load (a setter next to the variable) rather than importing it back. Statements that run at load time and touch classes from several element modules run in `html/legacy-reflection.ts`, which `index.ts` loads last, so each prototype keeps the order of its properties. `Document` stays one class in `dom/document.ts`: most of its methods use its private members, which can't be reached outside the class body without an accessor call on hot paths.

In native-core, the order of the `mod` declarations in `napi/mod.rs` decides the order of a class's members in the generated `index.d.ts`, so each `mod` stands alone and a new napi module goes where its members should appear.

## Other design docs

- [Node storage and lifetime](memory.md), [Writing fast runtime code](performance.md).
- [Environments and the test global](environments.md), [Vitest integration](vitest-integration.md), [Realm mode](realm-mode.md), [Public API](public-api.md).
- [Browser profiles](browser-profiles.md), [Stylo's Servo build](stylo-servo-gaps.md), [Incremental restyle](incremental-restyle.md), [Incremental layout](incremental-layout.md), [Layout precision](layout-precision.md).
- [Selector engine](selector-engine.md), [HTML parser](html-parser.md), [Custom elements](custom-elements.md), [Shadow DOM](shadow-dom.md), [Internal state](internal-state.md), [Editing](editing.md), [Dialogs and popovers](dialog-popover.md).
- [Image loading](image-loading.md), [Style sheets and media without the network](resources.md), [Canvas](canvas.md).
