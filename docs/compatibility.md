# Compatibility

Chromium 158 is the reference. Where Chromium differs from the DOM Standard, native-dom generally follows Chromium. Find a failure's area in the [coverage table](#coverage), then check [known gaps](#known-gaps) and what is [unsupported by design](#unsupported-by-design). [Classify a failure](migration.md#classify-a-failure) maps error messages to their cause.

Failures from real projects are checked against Chromium 158 in Playwright ([compatibility suites](../CONTRIBUTING.md#compatibility-suites)).

## Coverage

Each area has one status:

- **Chromium:** matches Chromium 158. A test that fails here usually relied on another DOM's behavior: check it in Chromium.
- **Partial:** the row names what doesn't match. Those parts are [known gaps](#known-gaps) unless the row says "by design".
- **By design:** needs a real browser ([unsupported by design](#unsupported-by-design)). Not a bug to report.
- **Known gap:** should match Chromium and doesn't yet. [Report](agents.md#report-a-native-dom-gap) a failure in a real suite.

[Web-platform-tests](#web-platform-tests) and [real-world suites](#real-world-suites) give the evidence per area.

| Area                            | Status    | Summary                                                                                                                   | Details                                                                                          |
| ------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| HTML parsing and serialization  | Partial   | Parsing, `innerHTML`, `DOMParser` and `XMLSerializer` match. Missing: `setHTML()`, streaming insertion, legacy encodings. | [HTML parser](design/html-parser.md)                                                             |
| DOM nodes, ranges, traversal    | Chromium  | Four edge cases follow the DOM Standard instead.                                                                          | [Differences](#differences-from-chromium)                                                        |
| Events                          | Partial   | `on*` handlers on `<body>` and `<frameset>` don't forward to the window.                                                  | [Known gaps](#known-gaps)                                                                        |
| Event loop and timers           | Chromium  | Timers return Node `Timeout` objects outside browser mode.                                                                | [Timer handles](#differences-from-chromium)                                                      |
| Custom elements                 | Partial   | Declarative shadow roots ignore `shadowrootcustomelementregistry`.                                                        | [Custom elements](design/custom-elements.md)                                                     |
| Shadow DOM                      | Chromium  | Slots, declarative shadow DOM, retargeting, `:host` and `::slotted()`.                                                    | [Shadow DOM](design/shadow-dom.md)                                                               |
| Selectors                       | Partial   | Attribute case-sensitivity flags are missing. `::part()`, `:user-valid` and `:user-invalid` never match.                  | [Selector engine](design/selector-engine.md)                                                     |
| Cascade and computed style      | Partial   | Chromium's values and UA sheet. Stylo's Servo build drops some properties and at-rules.                                   | [CSS](#css)                                                                                      |
| CSSOM                           | Partial   | Missing: `CSSPageRule`, most of CSS Typed OM, `CSS.registerProperty()`.                                                   | [CSS](#css)                                                                                      |
| Layout                          | Partial   | Off by default. Not laid out: multi-column, vertical writing, subgrid, 3D transforms.                                     | [Without layout](migration.md#layout-is-off-by-default), [precision](design/layout-precision.md) |
| Text measurement                | Partial   | Built-in metrics for three font families. Exact metrics are by design.                                                    | [Text geometry](#text-geometry)                                                                  |
| Hit testing and scrolling       | Partial   | Needs layout. `clip-path` shapes don't clip hits; flex and grid items hit as blocks.                                      | [Without layout](migration.md#without-layout)                                                    |
| Focus                           | Chromium  | `focus()`, sequential navigation, focus fixup and `:focus-visible`.                                                       | [Editing](design/editing.md)                                                                     |
| Forms and validation            | Partial   | `<input type=color>` doesn't take CSS Color 4 syntax; `autocomplete` is missing.                                          | [Validation messages](migration.md#validation-messages)                                          |
| Editing and selection           | Chromium  | `contenteditable`, `execCommand()`, undo, `Selection` and caret movement.                                                 | [Editing](design/editing.md)                                                                     |
| Dialogs, popovers and top layer | Chromium  | `<dialog>`, popovers and light dismiss.                                                                                   | [Dialogs and popovers](design/dialog-popover.md)                                                 |
| Observers                       | Chromium  | Resize and intersection observers deliver at rendering steps and need layout for sizes.                                   | [Observers deliver](migration.md#resizeobserver-and-intersectionobserver-deliver)                |
| Animations and transitions      | Partial   | Pseudo-elements don't take `@starting-style`; zero-duration animations fire no events.                                    | [Two animation frames](migration.md#tests-that-wait-two-animation-frames-for-a-transition)       |
| Canvas 2D and WebGL             | Partial   | 2D draws through the optional `@napi-rs/canvas` (Skia). WebGL is by design.                                               | [Canvas](design/canvas.md)                                                                       |
| Images and linked resources     | Partial   | `data:` and `blob:` load; browser mode also loads what Vite serves. Network loading is by design.                         | [Image loading](design/image-loading.md), [resources](design/resources.md)                       |
| Media                           | By design | Elements keep state and fire events, but nothing plays.                                                                   | [Unsupported by design](#unsupported-by-design)                                                  |
| Navigation and history          | Partial   | History and fragments match. Loading a document is by design; `reload()` fires `beforeunload`, then throws.               | [Other documents](#unsupported-by-design), [navigation](migration.md#navigation)                 |
| Iframes and windows             | Partial   | In-process windows with empty or `srcdoc` documents. Loading a page is by design.                                         | [Navigation](migration.md#navigation)                                                            |
| Workers                         | By design | No `Worker`, `SharedWorker` or service workers.                                                                           | [Unsupported by design](#unsupported-by-design)                                                  |
| Scripts                         | Partial   | Browser mode runs inline classic scripts. External and module scripts are by design.                                      | [External scripts](migration.md#external-scripts-arent-loaded)                                   |
| Fetch and network               | Partial   | `fetch`, `Request` and `Response` are Node's; `FormData`, `Blob` and `File` are native-dom's. No `EventSource`.           | [Fetch](#fetch-and-network)                                                                      |
| Storage                         | Partial   | In-memory storage and cookies. No IndexedDB or Cache API.                                                                 | [Known gaps](#known-gaps)                                                                        |
| Clipboard                       | Chromium  | `navigator.clipboard` and `ClipboardItem` on an in-memory clipboard per window.                                           | [ClipboardItem exists](migration.md#clipboarditem-exists)                                        |
| Accessibility                   | Partial   | ARIA reflection and CSS `content` alternative text. No `computedRole`, `computedName` or accessibility tree.              | [ARIA reflection](migration.md#aria-reflection)                                                  |
| Other platform APIs             | Partial   | Missing: fullscreen, `Notification`, view transitions, speech synthesis. Device APIs are `null`.                          | [Known gaps](#known-gaps)                                                                        |
| Vitest browser mode             | Partial   | Locators, `userEvent` and three CDP methods. Screenshots and other CDP methods are by design.                             | [Browser mode](../packages/vitest/README.md#browser-mode)                                        |

### Fetch and network

`fetch()`, `Request`, `Response`, `Headers`, `WebSocket` and `BroadcastChannel` are Node's (undici), with page-relative URLs resolved against the document. `FormData`, `Blob`, `File` and `XMLHttpRequest` are native-dom's own. Neither `fetch()` nor `XMLHttpRequest` applies CORS. Two [known gaps](#known-gaps) sit where the two meet: a `FormData` body in Node's own `Request` and `Response` on Node 24 and later, and relative `Request` URLs on non-http(s) pages.

### Text geometry

Layout has no font files. Printable ASCII takes the advance widths of Arial, Times New Roman or Courier New, picked by family name (`Helvetica` takes Arial's), at regular and bold weight. Other characters take an average width, wide ones one em, and web fonts don't change the metrics. With layout on, such ASCII text matches Chromium 158 to the 1/64 px. Keep other scripts, emoji, kerning, `monospace` text and checks within a pixel of an edge on Chromium ([layout precision](design/layout-precision.md#known-differences)).

### Browser profiles

Only `browser: "chromium"` is available; `"firefox"` throws "not supported yet" ([browser profiles](design/browser-profiles.md)).

## Standards results

### web-platform-tests

In [main's full WPT run](https://github.com/Dunqing/native-dom/actions/runs/50011677485) at `05113c3` (3,154 files, layout off), native-dom passes 112,343 of 127,136 subtests (88.4%), with 0 unexpected failures. Two generated folders, `dom/ranges` and `selection`, hold about 78,800 of those subtests. 58 XHTML files are skipped because the test page needs an XML parser.

"0 unexpected" means every failure is classified: a `real-gap` (listed with a reason), `needs-layout`, `needs-navigation` (iframes, workers, other browsing contexts) or `harness-limitation` (testdriver.js input, module scripts).

| Folder                                   | Files | Passed                  | Needs layout | Needs navigation | Harness | Real gap |
| ---------------------------------------- | ----: | ----------------------- | -----------: | ---------------: | ------: | -------: |
| css/cssom                                |   271 | 1,832/2,133 (85.9%)     |            3 |               14 |       7 |      277 |
| css/selectors                            |   300 | 4,610/6,056 (76.1%)     |           48 |                0 |     116 |    1,282 |
| custom-elements                          |   204 | 4,344/4,837 (89.8%)     |            0 |               11 |      72 |      410 |
| dom/events                               |   182 | 660/841 (78.5%)         |           23 |               37 |      31 |       90 |
| dom/nodes                                |   369 | 9,191/10,799 (85.1%)    |            9 |              559 |      12 |    1,028 |
| dom/ranges                               |    68 | 40,342/44,722 (90.2%)   |            0 |            4,176 |       0 |      204 |
| dom/traversal                            |    18 | 1,607/1,610 (99.8%)     |            0 |                3 |       0 |        0 |
| domparsing                               |    91 | 661/3,685 (17.9%)       |            0 |               38 |       0 |    2,986 |
| html/browsers/history                    |   143 | 253/401 (63.1%)         |            0 |               89 |       1 |       58 |
| html/…/named-access-on-the-window-object |    19 | 70/97 (72.2%)           |            0 |               18 |       0 |        9 |
| html/interaction/focus                   |   206 | 209/836 (25.0%)         |           15 |               42 |     494 |       76 |
| html/semantics/document-metadata         |   128 | 132/418 (31.6%)         |            1 |              155 |      20 |      110 |
| html/semantics/forms                     |   522 | 3,890/5,039 (77.2%)     |           20 |               74 |     295 |      760 |
| html/syntax                              |   233 | 2,864/3,309 (86.6%)     |            9 |              285 |       1 |      150 |
| intersection-observer                    |   161 | 92/379 (24.3%)          |          172 |               65 |       0 |       50 |
| resize-observer                          |    36 | 14/62 (22.6%)           |           44 |                4 |       0 |        0 |
| screen-orientation                       |    15 | 2/16 (12.5%)            |            0 |                0 |      13 |        1 |
| selection                                |   132 | 33,847/34,119 (99.2%)   |            1 |               59 |     104 |      108 |
| shadow-dom/declarative                   |    56 | 7,723/7,777 (99.3%)     |            0 |                3 |       0 |       51 |
| total                                    | 3,154 | 112,343/127,136 (88.4%) |          345 |            5,632 |   1,166 |    7,650 |

`real-gap` includes features Chromium 158 doesn't ship, such as tentative tests. The largest: `domparsing`'s missing insertion and sanitizer methods (most of its 2,986), `css/selectors`' attribute case-sensitivity flags (about 860), `dom/nodes`' legacy encodings (about 640) and `html/semantics/forms`' `<input type=color>` values in CSS Color 4 syntax (177). Most `html/interaction/focus` failures need testdriver.js input.

#### Comparison with jsdom and happy-dom

The last comparison of the three DOMs, on the 2,140 files selected then, is older: native-dom at `b2a9dd4` passed 88.3% of subtests, jsdom 29.1.1 79.9% and happy-dom 20.9.0 11.0%. happy-dom lacks `createCDATASection()`, so its `dom/ranges` and `dom/traversal` files fail during setup. Per-folder figures are in the [WPT runner's README](../tests/compat/wpt/README.md#results).

### happy-dom's own tests

happy-dom's upstream tests (`cd6f87f`, 211 files) run against native-dom through a shim. At `943376a`, 5,066 of 5,463 pass, with 0 unexpected failures: 395 of the rest follow Chromium where happy-dom doesn't, and 2 leave a `rejects` assertion unawaited.

## Differences from Chromium

Each of these is deliberate. Where jsdom or happy-dom differ from Chromium and native-dom doesn't, see [classify a failure](migration.md#classify-a-failure).

- **Timer handles.** Timers return Node `Timeout` objects, as under Vitest's jsdom and happy-dom environments, because Node code in the same process calls `.unref()` on them. Browser mode returns Chromium's integer ids.
- **Layout is off by default.** Geometry is zero, as in jsdom, so suites written against it keep passing. Browser mode always lays out ([options](options.md)).
- **Test assignments to read-only members.** The test environments let a test assign `document.fonts`, `document.fullscreenElement`, an `InputEvent`'s `dataTransfer` and `navigator`'s attributes, and construct `CanvasRenderingContext2D`, so common mocks load ([read-only members](migration.md#assigning-read-only-members-in-tests)).
- **The DOM Standard over four Chromium quirks.** A NodeIterator whose reference is among children removed at once moves to the parent. A boundary point in a Text node emptied by `normalize()` moves to the previous Text node's end. `createNodeIterator(shadowRoot)` creates an iterator instead of throwing. `input.labels` in a detached tree finds the label around it.
- **Limits.** Selectors nesting functional pseudo-classes more than 256 deep are a `SyntaxError` (Chromium: 10,000). Canvas surfaces and pixel reads stop at 65,535 per side and 67,108,864 pixels. XML text past V8's longest string gives Chromium's parser limit error.
- **Relative `url()` values** in styles compute as written (`url("a.png")`), as in jsdom and happy-dom, so parsed sheets can be shared between documents at different URLs. Chromium resolves them.
- **Shared interfaces.** Every window in a worker shares one set of interface objects, where a browser makes them per realm.
- **The Vitest global isn't the window.** A listener added with `window.addEventListener` sees the runtime's `Window` as `event.target` and `this`.
- **Quirks mode applies in part.** Class and id selectors match case-insensitively and `style` takes unitless lengths. Other quirks are not applied. The test environments start with `<!DOCTYPE html>`.

## CSS

Styles come from Stylo built for Servo. Some CSS that Chromium supports exists in Stylo only for Gecko, and the Servo build drops it. What Stylo drops is either carried in Rust or unsupported:

- **Carried:** the Gecko-only properties real suites read, such as `scrollbar-gutter`, `content-visibility`, `scroll-margin`, `scroll-snap-*`, `resize` and `field-sizing`, and most media features, with Chromium 158's desktop values. Paged-media properties (`break-*`, `page`, `size`, …) parse and serialize as in Chromium; nothing paginates.
- **Dropped:** dozens of properties (`accent-color`, `container`, `column-rule`, `shape-outside`, `-webkit-line-clamp`, `text-wrap: balance`, ...), `background-clip: text`, `display: -webkit-box`, `@container`, `@page`, `@counter-style`, `::highlight()` and `:host-context()`. `CSS.supports()` answers false for them.
- **Other limits:** `lh` is 0 under `line-height: normal`, CSS Typed OM has only its value classes and `CSS.px()`-style factories, numbers in exponent form (`1e3px`) aren't taken everywhere, and media queries compare lengths as floats where Chromium rounds to 1/64 px.

Layout resolves container units such as `cqw`, and typed custom properties registered with `@property` can transition. The full register, with what each gap breaks: [Stylo's Servo build: gaps and workarounds](design/stylo-servo-gaps.md).

## Known gaps

These should match Chromium and don't yet. Real suites decide which get fixed: a gap that only web-platform-tests hit stays listed here with its reason.

- **Missing APIs.** IndexedDB and the Cache API (suites install `fake-indexeddb`), `EventSource`, `requestFullscreen()`, view transitions, `Notification`, `setHTML()` and the Sanitizer API, `computedRole` and `computedName`.
- **Layout.** Multi-column, vertical writing modes, subgrid, `content-visibility`, 3D transforms and `text-indent` aren't laid out, and tables use a simplified layout.
- **Table column widths.** `<col>`, `<colgroup>` and cell widths size columns as in Chromium, but a `visibility: collapse` column keeps its width. A table `height` taller than its rows doesn't grow them, and a table's `clientWidth` and `clientHeight` leave out its borders.
- **Pseudo-element boxes.** `::before` and `::after` have no layout boxes. `elementFromPoint()` doesn't return the element where only its pseudo-element paints, and `getComputedStyle(element, "::after").left` stays `auto` for `inset-inline-end: 0`, where Chromium gives the used value.
- **Scroll-driven animations.** `view-timeline` isn't supported (`CSS.supports("view-timeline-name: --a")` is false), so styles under `@supports (view-timeline-name: ...)`, such as Trilium's sticky table headers, don't apply.
- **Where a mouse press puts the caret.** Outside a text control, a left press puts the caret at the end of the pressed element's text, where Chromium puts it at the press point. A drag with the left button selects from the press point, as in Chromium.
- **`vi.mock` factories in browser mode.** A factory's exports are read when the mock is imported, so a getter that throws rejects the import, as in Chromium. After that, each read runs the getter again, and an export the factory leaves out throws Vitest's `No "name" export is defined on the mock` error. Chromium keeps the values read at import and gives `undefined` for an export the factory leaves out.
- **Dragging a text selection.** `userEvent.dragAndDrop()` from selected text in an element that isn't draggable fires no drag events. Chromium drags the selection and drops it into a text field.
- **Body and frameset event handlers.** `on*` attributes and properties on `<body>` and `<frameset>` don't forward to the window, and `document.body.onload` never fires. No real suite uses them.
- **Scoped custom elements.** Declarative shadow roots ignore `shadowrootcustomelementregistry` ([scoped registries](design/custom-elements.md#scoped-custom-element-registries)).
- **Namespaced attributes with an HTML name.** An attribute set in a namespace counts as the HTML attribute of its qualified name: after `setAttributeNS("urn:x", "open", "")`, a `<details>` is open and matches `[open]`. Chromium leaves it closed.
- **Custom highlights aren't rendered.** `Highlight` and `CSS.highlights` store ranges as in Chromium 158, but `::highlight()` rules are dropped and `highlightsFromPoint()` returns `[]`.
- **A `FormData` body in Node's own `Request` and `Response` on Node 24 and later.** Under `pool: "forks"` and `"threads"`, `new Request(url, { method: "POST", body: formData })` and `new Response(formData)` send the body as `[object FormData]` with `text/plain`, and `request.formData()` throws. `fetch()`, `XMLHttpRequest`, Jest, `realmPool()` and Vitest's VM pools send it as `multipart/form-data` ([One FormData](design/environments.md#one-formdata)).
- **Relative `Request` URLs on non-http(s) pages.** Outside realm mode, on a `file:` or `about:blank` page, `new Request("/x")` throws `Failed to parse URL`, while `fetch("/x")` resolves it (f505817).
- **Realm mode and host objects.** On vm pools, anything outside a finished realm that references it keeps it in memory. [`NATIVE_DOM_REALM_LEAK`](diagnostics.md#realms-that-stay-alive) warns when that costs memory. `pool: "forks"` is not affected.
- **Double-slash imports on Vitest's vm pools.** A Vitest bug, not native-dom's: in `vmThreads`, `vmForks` and `realmPool()`, a dependency's relative import written `.//index.js` (khroma's `dist/channels/reusable.js`) resolves wrong and fails with `Cannot find module`, with any environment. Inline the package (`test.server.deps.inline: ["khroma"]`), or use `pool: "forks"`.
- **Directus on vm pools:** four login tests' loaders reject after the file finishes, with every environment.
- **The realm-mode memory hint** `v8DisposeContext` is compiled out on Windows, where a heap cap stands in, and is not checked on macOS.

## Unsupported by design

native-dom runs one document per window in Node and doesn't paint. These need a real browser. A test that needs one belongs on a [Chromium project](migration.md#tests-that-stay-on-a-real-browser), and its failure is not a native-dom bug.

- **Pixels.** Screenshots, `toMatchScreenshot()`, WebGL and pixel-exact rendering. Canvas 2D draws, with Skia's text and image decoding.
- **Exact font metrics.** See [text geometry](#text-geometry).
- **Media.** Playback (media elements never load and `canPlayType()` returns `""`), `AudioContext`, `MediaSource`, WebRTC and capture devices.
- **Other documents.** Navigation that loads a page, `location.reload()` and `javascript:` URLs (both throw `NotSupportedError`; `reload()` fires `beforeunload` first), iframes that load a page and `<meta http-equiv="refresh">`. The URL changes, the document stays ([navigation](migration.md#navigation)). To test code that calls `location.reload()`, put the call behind a function the test can mock ([location can't be replaced](migration.md#windowlocation-cant-be-replaced)).
- **Workers.** `Worker`, `SharedWorker` and service workers.
- **External scripts.** A `<script src>` never loads, and modules and scripts parsed by `innerHTML` stay inert: evaluate the source in the test ([external scripts](migration.md#external-scripts-arent-loaded)). Browser mode runs [dynamically inserted inline classic scripts](design/environments.md#dynamically-inserted-scripts) with the Node worker's privileges.
- **Resources from the network.** Images and style sheets load from `data:`, `blob:` and same-origin `file:` URLs, and in browser mode from what Vite serves. Other URLs never load ([image loading](design/image-loading.md)).
- **Browser control in Vitest browser mode.** CDP methods other than the three supported ones, emulation such as `Emulation.setTouchEmulationEnabled`, and commands that drive the browser directly throw `NeedsBrowserError` ([browser mode](../packages/vitest/README.md#browser-mode)).
- **Other engines and whole applications.** Firefox and WebKit behavior, and end-to-end tests of the application.

## Real-world suites

The harness in [monitor-native-dom](https://github.com/Dunqing/monitor-native-dom) runs each suite's own tests at a pinned commit and fails on any failure its known-failure list doesn't name. Counts are the native-dom entries in those lists at `ef6783a` (Dec 15), with layout off (the default) and on (`--layout`).

| Suite                |  Off |   On | Main causes                                                    |
| -------------------- | ---: | ---: | -------------------------------------------------------------- |
| tanstack-react-query |    0 |    0 |                                                                |
| tanstack-solid-query |    0 |    0 |                                                                |
| gitbutler            |    0 |    0 | (15 files that fail to load everywhere are left out)           |
| tldraw-ui            |    0 |    4 | layout on: mocked geometry                                     |
| tanstack-lit-query   |    1 |    1 | relies on a jsdom bug                                          |
| reka-ui-core         |    3 |   42 | `nonce` set as a property; layout on: zero geometry            |
| radix-ui             |    5 |    4 | `inert` supported; one needs layout                            |
| vueuse               |    5 |    5 | `Element.animate` exists; detached computed style; fake timers |
| react-hook-form      |    7 |    7 | submit events stop at the target; one timing test              |
| tiptap               |   12 |   12 | CSSOM color and `border` serialization                         |
| mantine              |   20 |   20 | resolved computed styles, serialization                        |
| directus             |   30 |   30 | `location` redefined; CSSOM colors and transforms              |
| mattermost           |   52 |   52 | `hasFocus()`, `navigator.platform`, resolved computed styles   |
| element-plus         |   78 |  118 | detached computed style; frame order; layout on: zero geometry |
| chatwoot             |   94 |   94 | 41 fail on jsdom too after the Vitest 5 move; `location`       |
| ariakit              |   98 |   99 | `@ariakit/test` takes it for a browser; accessible names       |
| tldraw-editor        |  104 |  104 | `location` deleted or redefined                                |
| svelte               |  104 |  104 | `inert` reflected; CSSOM and computed values                   |
| element-web          |  129 |  129 | `location` (81); viewport size; style serialization            |
| n8n                  |  191 |  184 | `location` (150); accessible names                             |
| lexical              |  237 |  237 | inline style attribute order (228); 8 date-dependent tests     |
| mui-material         |  741 |   22 | layout off: MUI treats any non-jsdom agent as laid out         |
| nuxt-ui              | 1151 | 1152 | snapshots recorded with happy-dom's serialization              |

Most entries are Chromium-correct: the test relies on jsdom or happy-dom behavior that Chromium 158 lacks. Each suite's file in [the known failures](https://github.com/Dunqing/monitor-native-dom/tree/ef6783a/benchmarks/realworld-known-failures) gives the reasons.

### Browser mode

These earlier whole-project runs compare `nativeDomBrowser()` at `2ea2d75` with Playwright's Chromium 158. They predate Canvas 2D, container units and `@starting-style` support, which caused most of Vuetify's failures.

| Project       | Tests | Passed, native-dom | Passed, Chromium |
| ------------- | ----: | ------------------ | ---------------- |
| base-ui-solid | 10644 | 10163              | 10164-10166      |
| bits-ui       |  1620 | 1609-1610          | 1615-1618        |
| Bootstrap     |  1664 | 1657               | 1664             |
| Preact        |  1497 | 1485               | 1486             |
| Umbraco.UI    |  1122 | 1122               | 1122             |
| Vuetify       |  1491 | 1432-1433          | 1461             |
| VueUse        |   766 | 749                | 759              |

Actions resolve role names from `::before` and `::after` content as Playwright does in Chromium mode, reading alternative text, while `expect.element` keeps Vitest's own rule ([Locator names in actions](design/vitest-browser-mode.md#behavior-details)).

### Other projects

- **Vue core** at `0f0b83f`: `unit-jsdom` passes 492 of 498 tests, and the failures follow Chromium. The Transition browser tests pass 88 of 88.
- **Supabase Studio** at `0f0b83f`: 3,031 of 3,107 tests pass. The 76 failures replace `window.location` (60) or depend on jsdom lacking `ClipboardItem` (16), as Chromium would fail them.
- **VS Code** at `09aaeff`: 97.9% of the tests in the 1,661 browser test files that ran pass.

Speed and memory for all of these are in [benchmarks](benchmarks.md).
