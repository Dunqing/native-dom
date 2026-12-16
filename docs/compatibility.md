# Compatibility

## What native-dom matches

Chromium 158 is the reference for HTML parsing and serialization, DOM APIs, event order, computed styles, CSSOM, focus, editing and layout. When Chromium differs from the DOM Standard, native-dom generally follows Chromium. See [deliberate differences](#differences-from-chromium), [known gaps](#known-gaps) and [unsupported APIs](migration.md#errors-for-unsupported-apis).

We check failures from real projects against Chromium 158 in Playwright. Regressions and differences that affect a suite or common library take priority. See [how to run the compatibility suites](../CONTRIBUTING.md#compatibility-suites).

### Browser profiles

Only `browser: "chromium"` is available. The first window sets the process's profile because all windows share Stylo preferences and parsed style sheets. Selecting another profile in that process throws.

The `browser` option's type includes `"firefox"`, but passing it throws "not supported yet". In separate probes, 14,382 of 15,414 computed style and CSSOM values matched Playwright's Firefox 157. Form-control sizing, fonts, browser-mode input and a Firefox web-platform-test run are still pending. See [browser profiles](design/browser-profiles.md) for the Gecko style sheet, CSS and `navigator` settings.

## Standards results

### web-platform-tests

On the full selection (3,011 files) in [main's WPT run](https://github.com/Dunqing/native-dom/actions/runs/49681309606) at `6e686c6`, with layout off, native-dom passes 111,370 of 126,684 subtests (87.9%), with 0 unexpected failures. Two generated folders, `dom/ranges` and `selection`, hold about 78,800 of those subtests. A full run takes about 27 minutes on 4 cores.

"0 unexpected" means every failure is classified, not that there are none. Each failing subtest is a `real-gap` (a native-dom gap, listed with a reason), `needs-layout`, `needs-navigation` (iframes, workers, other browsing contexts) or `harness-limitation` (testdriver.js input, module scripts). A recorded passing subtest that stops passing or running counts as unexpected whatever its category.

The last comparison of the three DOMs, with native-dom at `b2a9dd4`, jsdom 29.1.1 and happy-dom 20.9.0 on the 2,140 files selected then:

| Folder                 | Files | native-dom          | jsdom               | happy-dom          |
| ---------------------- | ----: | ------------------- | ------------------- | ------------------ |
| css/cssom              |   271 | 1565/2093 (74.8%)   | 1483/2099 (70.7%)   | 1046/2099 (49.8%)  |
| css/selectors          |   300 | 4681/5951 (78.7%)   | 1930/7435 (26.0%)   | 943/5959 (15.8%)   |
| custom-elements        |   204 | 3865/4876 (79.3%)   | 3421/4878 (70.1%)   | 745/4879 (15.3%)   |
| dom/events             |   182 | 445/873 (51.0%)     | 461/878 (52.5%)     | 260/878 (29.6%)    |
| dom/nodes              |   369 | 8143/10795 (75.4%)  | 7045/10795 (65.3%)  | 2435/10795 (22.6%) |
| dom/ranges             |    68 | 40326/40548 (99.5%) | 39300/40548 (96.9%) | 141/40548 (0.3%)   |
| dom/traversal          |    18 | 1603/1610 (99.6%)   | 1582/1610 (98.3%)   | 36/1610 (2.2%)     |
| html/interaction/focus |   206 | 195/829 (23.5%)     | 231/867 (26.6%)     | 200/860 (23.3%)    |
| html/semantics/forms   |   522 | 2942/4646 (63.3%)   | 3455/4647 (74.3%)   | 2149/4647 (46.2%)  |
| total                  |  2140 | 63765/72221 (88.3%) | 58908/73757 (79.9%) | 7955/72275 (11.0%) |

Totals differ between the DOMs because a file's subtest count is the union of the names each DOM ran. happy-dom lacks `createCDATASection()`, so its `dom/ranges` and `dom/traversal` files fail during setup. native-dom passes more now in most folders.

### happy-dom's own tests

happy-dom's upstream tests (happy-dom `cd6f87f`, 21 areas, 211 files) run against native-dom through a shim. At `943376a`, 5,066 of 5,463 tests pass, with 0 unexpected failures. The 397 expected failures are 395 deliberate differences, where native-dom follows Chromium and happy-dom doesn't, and 2 known gaps, both upstream tests that leave a `rejects` assertion unawaited. A change to runtime DOM APIs lands only with 0 unexpected failures here and in WPT.

## Differences from Chromium

Each of these is deliberate.

- **Timer handles.** `setTimeout()` and `setInterval()` return Node `Timeout` objects in the Vitest and Jest environments, `register()` and `new Window()`, where Chromium returns integers. Node code in the same process calls `.unref()` or `.refresh()` on them (undici behind `fetch()`, database clients, `ws`), and Vitest's jsdom and happy-dom environments leave Node's timers in place. Browser mode (`nativeDomBrowser()`) returns integer ids, as Chromium does, since its tests are written against a browser. There is no option to pick.
- **Layout is off by default.** Without `layout: true`, element geometry is zero, as in jsdom: `offset*`, `client*` and `scroll*` sizes, `getBoundingClientRect()` and `getClientRects()`. The root element's `clientWidth` and `clientHeight` still report the viewport, and `elementFromPoint()` returns `null`. Suites written against jsdom's zero geometry would fail under real geometry (the body's 8 px margin, virtual lists that fit fewer rows). Browser mode always lays out. See [options](options.md).
- **Test assignments to read-only members.** In the Vitest and Jest environments a test can assign `document.fonts`, `document.fullscreenElement` and `InputEvent.prototype.dataTransfer`, which are getter-only in Chromium. Real suites mock them by assignment (tldraw, Element Web). `register()`, the WPT runner and a `new Window()` outside the environments keep Chromium's behavior. `navigator`'s attributes are writable everywhere for the same reason, and `CanvasRenderingContext2D` is constructible in the environments so canvas mocks can use it.
- **The DOM Standard over four Chromium quirks.** A NodeIterator whose reference is among children removed at once (`innerHTML`, `textContent`, `replaceChildren()`) moves to the parent. A boundary point in an empty Text node after `normalize()` ends at the end of the previous Text node. `createNodeIterator(shadowRoot)` creates an iterator instead of throwing. `input.labels` in a detached tree finds the label around it. Chromium's results leave a reference outside its tree or come from a Chromium-only check. One case goes the other way: `classList.add()` with no tokens sets the attribute to `""`, as Chromium does.
- **Limits.** A selector that nests functional pseudo-classes more than 256 deep is a `SyntaxError` (Chromium answers at 10,000 levels), so that native recursion can't overflow the stack. Past 512 open elements the HTML parser attaches to the grandparent, as Chromium's parser does. A canvas surface or pixel read is limited to 65,535 per side and 67,108,864 pixels (256 MiB of RGBA): an oversized surface has no pixels and an oversized read throws a `RangeError`. `DOMParser` ends an XML document with Chromium's limit error (`This document is larger/more complex than allowed by the parser's configuration`) when one text or attribute value passes 536,870,888 UTF-16 code units, the longest string V8 holds. Chromium allows 2^30 UTF-8 bytes. Its Text node can hold more than V8 can: an entity of 1,000,000 characters referenced 9 times in another, referenced 70 times, gives Chromium 158 a Text node whose `length` is 630,000,000, while its `data`, the root's `textContent` and `XMLSerializer` return empty strings.
- **Relative `url()` values** in styles compute as written (`url("a.png")`), as in jsdom and happy-dom, where Chromium resolves them against the document's URL. Resolving them would put the URL in the cache key of parsed sheets, so documents at different URLs would stop sharing them. Fragment URLs (`url(#c)`) read back as Chromium gives them.
- **Shared interfaces.** Every window in a worker shares one set of interface objects, where a browser makes them per realm. A method called with a `null` `this` runs on the latest test window, and an error thrown by a listener on a target with no window is reported at the test window.
- **The Vitest global isn't the window.** On Vitest's global, a listener added with `window.addEventListener` sees the runtime's `Window` as `event.target` and `this`, not `window`. Making the global the target would change what existing suites see.
- **Quirks mode applies in part.** Class and id selectors match case-insensitively and a `style` attribute takes unitless lengths and hex colors without `#`. Quirks parsing in style sheets and CSSOM setters, quirks UA rules and layout quirks are not applied. The test environments start every test with a `<!DOCTYPE html>` document, so suites rarely see this.

### Where native-dom matches Chromium and jsdom or happy-dom don't

Suites moving from jsdom or happy-dom hit these most:

- **`location` is unforgeable**, as Chromium's `[LegacyUnforgeable]` `window.location`. Tests that redefine, delete or `vi.stubGlobal` it throw, as they do in Chromium. On Vitest's global only `location` is non-configurable, so code can still stub `window` and `document` to run as on a server. Under the Jest environment the global is the window, so `window`, `document`, `location` and `top` are all non-configurable, as with jest-environment-jsdom. A replaced location in a reused worker broke the files after it (4683989).
- **No `window.happyDOM`.** Chromium has none, and libraries that find one apply happy-dom-specific workarounds that native-dom doesn't need. The happy-dom upstream comparison's shim adds it. `@ariakit/test` then takes native-dom for a real browser and waits 150 ms instead of 4 ms after each interaction, which makes Ariakit's suite slower ([Ariakit](migration.md#ariakit)) and causes known failures (3b35f0d).
- **`:focus-visible` ignores dispatched pointer events,** as Chromium 158 does: untrusted pointer and mouse events don't count as pointer input.
- **Touch follows desktop Chromium.** There are no `ontouch*` handlers, and `TouchEvent` and `maxTouchPoints` are as on desktop Chromium 158.
- **Computed styles resolve** `rem`, `calc()` and `var()`, colors read back as `rgb()`, shorthands fold, and an element outside a document has no computed style. Snapshots and `toHaveStyle()` expectations recorded under jsdom or happy-dom can differ.
- **Malformed XML in `DOMParser`** gives Chromium 158's error document: the nodes parsed before the first error and an XHTML `<parsererror>` with the message and position Chromium reports (`error on line 1 at column 49: …`). The block goes first in the root element. Without a root element, or with an SVG root, it goes in the `<body>` of a new XHTML `<html>`, and the SVG root moves after it. jsdom 31.3.0 returns a document whose root is a `<parsererror>` in Firefox's namespace, and happy-dom 21.0.4 puts the block inside an SVG root.
- **Navigation changes only the URL.** Setting `location.href`, `assign()` or `replace()` to a URL updates it without loading another document, as happy-dom does, instead of throwing. Only loading another document is unsupported.

## CSS

Styles come from Stylo built for Servo. Some CSS that Chromium supports exists in Stylo only for Gecko, and the Servo build drops it. There is no fallback cascade: what Stylo drops is either carried in Rust or unsupported. Summary:

- **Carried:** the Gecko-only properties real suites read, such as `scrollbar-gutter`, `content-visibility`, `scroll-margin`, `scroll-padding`, `scroll-snap-*`, `resize`, `field-sizing`, `contain-intrinsic-size` and `stop-opacity`, as well as the SVG keywords of `pointer-events`, `:dir()` and most media features, which take Chromium 158's desktop values.
- **Paged-media properties:** `break-*`, `page-break-*`, `page`, `size`, `widows`, `orphans` and `print-color-adjust` parse and serialize as in Chromium 158 through a [vendored Stylo patch](design/stylo-servo-gaps.md#paged-media-properties). Nothing paginates.
- **Dropped:** dozens of properties (`accent-color`, `container`, `column-rule`, `shape-outside`, `-webkit-line-clamp`, `text-wrap` with `balance` and `pretty`, ...), `background-clip: text`, `display: -webkit-box`, `@container`, `@page`, `@counter-style` and `:host-context()`. `CSS.supports()` answers false for them.
- **Container units and transitions.** Layout resolves [container units](design/stylo-servo-gaps.md#container-lengths) such as `cqw`. Elements can transition from `@starting-style` on first rendering, but pseudo-elements can't. Compatible values of typed custom properties registered with `@property` can transition. `CSS.registerProperty()` is missing.
- **Parsed but inert.** `::part()`, `:user-valid` and `:user-invalid` never match, and zero-duration animations fire no events.
- **Other limits:** `lh` is 0 under `line-height: normal`, there is no CSS Typed OM, and media queries compare lengths as floats where Chromium rounds to 1/64 px.

The full register, with what each gap breaks and what it would take: [Stylo's Servo build: gaps and workarounds](design/stylo-servo-gaps.md).

## Known gaps

- **Scripts.** External scripts never load. In Vitest browser mode, [dynamically inserted inline classic scripts](design/environments.md#dynamically-inserted-scripts) run with the Node worker's privileges. Modules and scripts parsed by `innerHTML` stay inert. The plain environments leave scripts inert by default.
- **Scoped custom elements.** [Scoped registries](design/custom-elements.md#scoped-custom-element-registries) support creation, initialization and upgrades. Declarative shadow roots still ignore `shadowrootcustomelementregistry`.
- **`document.body.onload` never fires.** WPT files that wait for it time out.
- **Custom highlights aren't rendered.** `Highlight` and `CSS.highlights` store ranges as in Chromium 158, but `::highlight()` rules are dropped ([Stylo gaps](design/stylo-servo-gaps.md)) and `CSS.highlights.highlightsFromPoint()` returns `[]`. jsdom 31.3.0 and happy-dom 21.0.4 have neither interface.
- **CSS numbers in exponent form** (`1e3px`) aren't supported everywhere Chromium takes them.
- **Relative `Request` URLs on non-http(s) pages.** Outside realm mode the page gets Node's `Request`, which resolves relative URLs through undici's global origin, and native-dom sets that origin only for an http(s) page URL. On a `file:` or `about:blank` page, `new Request("/x")` throws `Failed to parse URL`, while `fetch("/x")` and realm mode's `Request` resolve it (`file:///x` on a `file:` page). Setting the origin to a `file:` URL would fix `Request` but make Node's `fetch` send `Origin: null` (f505817).
- **One document per window.** No iframes that load documents, no navigation to another document, no workers. Tests that need them are out of scope.
- **Realm mode and host objects.** With Vitest's vm pools, a realm is freed only when nothing outside it keeps it alive. msw opens a `BroadcastChannel` at import, and undici's `Request` registers its controller with the parent signal, so on Supabase Studio no realm was freed and workers grew to several GB (`0f0b83f`). Native-dom now closes those channels and removes those listeners at teardown (bda5712), and warns with `NATIVE_DOM_REALM_LEAK` when a finished realm stays in memory. Other retainers can still keep realms alive. `pool: "forks"` is not affected.
- **Directus on vm pools:** four login tests pass, but their loaders reject after the file finishes, which fails the run. The same happens with the node, happy-dom and jsdom environments on Vitest's vm pools.
- **Element Web:** some tooltip and timing-sensitive tests fail in some runs.
- **The realm-mode memory hint** `v8DisposeContext` is compiled out on Windows, where a heap cap stands in, and is not checked on macOS.

## Real-world suites

The harness in [monitor-native-dom](https://github.com/Dunqing/monitor-native-dom) runs each suite's own tests at a pinned commit and fails on any failure that its known-failure list doesn't name, so the lists are the whole set of expected native-dom failures at each pin. Counts are the native-dom entries in monitor-native-dom's lists at `ef6783a` (Dec 15), with layout off (the default) and on (`--layout`). Entries scoped to happy-dom or jsdom only are left out. Mantine's one shared pattern covers several tests.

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

Most entries are Chromium-correct: the test relies on a jsdom or happy-dom behavior that Chromium 158 doesn't have, and the entry's reason says what Chromium does. The largest kinds are `location` replacement, CSSOM and computed-value serialization (nuxt-ui's snapshots alone are about 1,150), accessible names that join inline children, `inert`, and geometry: tests that need layout, or that assume jsdom's zero geometry and fail once layout is on. The rest are test or environment issues (date-dependent tests, mocks Vitest 5 rejects) and a few timing cases. A suite's `.json` file in [monitor-native-dom's known failures](https://github.com/Dunqing/monitor-native-dom/tree/ef6783a/benchmarks/realworld-known-failures) gives each group's reason.

### Browser mode

These earlier whole-project runs compare `nativeDomBrowser()` at `2ea2d75` with Playwright's Chromium 158. The [Node 26 benchmarks](benchmarks.md#browser-mode-vs-chromium) use different builds and test selections. Their pass counts apply only to the timed files.

| Project       | Tests | Passed, native-dom | Passed, Chromium |
| ------------- | ----: | ------------------ | ---------------- |
| base-ui-solid | 10644 | 10163              | 10164-10166      |
| bits-ui       |  1620 | 1609-1610          | 1615-1618        |
| Bootstrap     |  1664 | 1657               | 1664             |
| Preact        |  1497 | 1485               | 1486             |
| Umbraco.UI    |  1122 | 1122               | 1122             |
| Vuetify       |  1491 | 1432-1433          | 1461             |
| VueUse        |   766 | 749                | 759              |

These runs predate Canvas 2D, container units, transitions of typed custom properties and `@starting-style` support. Vuetify failures involved those features and Web Audio. Bootstrap failures included entry transitions and a `:hover` state shared across tests. Its `collapse.spec.js` was excluded after a stack overflow.

### Other projects

- **Vue core** at `0f0b83f`: the `unit-jsdom` project passes 492 of 498 tests (jsdom 498). The 11 files that pick jsdom pass 549 of 549, and the Transition and TransitionGroup browser tests pass 88 of 88. The unit failures follow Chromium (`video.srcObject = {}` throws, a detached element's computed style is empty) or follow from such a failure earlier in the same file.
- **Supabase Studio** at `0f0b83f` (its 492 DOM test files): 3,031 of 3,107 tests pass. All 76 failures are test quirks: 60 replace `window.location`, which throws in Chromium too, and 16 depend on jsdom lacking `ClipboardItem`, which Chromium has.
- **VS Code** at `09aaeff`: 97.9% of the tests in the 1,661 browser test files that ran pass.

Speed and memory for all of these are in [benchmarks](benchmarks.md).
