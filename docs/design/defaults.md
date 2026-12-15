# Engine defaults and browser mode

The defaults native-dom ships with and why. Where browsers disagree, native-dom follows
Chromium ([browser profiles](browser-profiles.md)).

## Style engine

Stylo is the only style engine, built into every binding, with no TypeScript cascade
or CSSOM to fall back to. Properties Stylo's Servo build drops are carried in Rust where
real suites read them (as `pointer-events` keywords are); the rest are documented as
unsupported ([stylo-servo-gaps.md](stylo-servo-gaps.md)).

## Layout

Every binding includes Stylo and layout: neither is a Cargo feature (since 2026-12-14).
One build serves browser mode, the layout tests and timing.
The jsdom-style environments keep layout off by default:

```ts
// vitest.config.ts
export default defineConfig({
  test: {
    environment: "native-dom",
    environmentOptions: { nativeDom: { layout: true } } // default: false
  }
});
```

Why: with real layout, geometry follows Chromium, so tests written against
jsdom's zero geometry fail (an 8 px body margin, virtual lists that fit fewer
rows, `offsetWidth` no longer 0). Keeping it opt-in lets existing suites
migrate without changes. Turning it on is one line. Making it the default is
left for a later major version.

Without the option, element geometry is zero, as in jsdom: `offset*`,
`client*`, `scroll*` sizes, `getBoundingClientRect()` and `getClientRects()`
(one zero rect for a rendered element) ignore computed `width`, `height`, `left`
and `top`. The root element's `clientWidth`/`clientHeight` still report the
viewport. Sizes are not read from computed style: that mixes Chromium sizes with
zero positions and breaks comparisons that pass on jsdom.

### Selection.modify

`Selection.modify()` moves over a text model of the editing host or the body
(`packages/runtime/src/editing/selection-modify.ts`), not layout, even when layout is on:
rendered text with collapsible white space collapsed, and a break for each `<br>`,
preserved newline and block boundary. Character, word, line-boundary, paragraph-boundary
and document-boundary moves follow Chromium on that model. A line ends only at a hard
break, as on an infinitely wide page; `paragraph` and `sentence` moves do nothing, and
`left`/`right` move in logical order by the block's `direction`, not in visual order
across bidi text.

`line` moves need layout and do nothing without it. With layout they follow Chromium:
the caret goes to the caret position nearest its x on the next or previous laid-out line
(into the next block's lines, and into and out of inline-blocks), keeping that x across
consecutive line moves, and past the editing host's last (first) line to the end (start)
of its own line. Layout stores no line boxes and no map from text to atoms, so each move
asks native-core to rebuild the caret's inline formatting context with each atom's text
node and offset and break it into lines again (`layout/caret.rs`), which keeps nothing
afterwards. Positions over an image go before it, as Chromium's hit test places a point
above a replaced box shorter than the line.

## Browser mode

`@native-dom/vitest/browser` runs Vitest browser-mode suites (`vitest/browser`
`page`, `userEvent`, locators, `expect.element`, commands) in Node on
native-dom. Add `nativeDomBrowser()` to the browser project's plugins; it
turns `test.browser` off for that project (see the package README). Decisions:

- Layout is always on, and the package keeps Chromium's input semantics:
  pointer boundary-event order, clicks at the element hit at the action point,
  and clipboard paste through `ControlOrMeta+V`. Actions wait for Playwright's
  actionability checks and fail when the action times out, as in Chromium.
- Pointer actions aim where Playwright does in Chromium: the middle of the first
  content box clipped to the viewport (a wrapped link's first line; a `<label>`
  around a checkbox at the checkbox), with the hit checked against the enclosing
  button or link, and retries scroll with Playwright's alignments (none, `end`,
  `center`, `start`). The viewport is scrolled up front as Chromium's
  `scrollIntoViewIfNeeded` does (a partly visible box to the nearer edge, a hidden
  one centered); scroll containers inside it only after a hit test misses, so the
  common action walks no ancestors. A target that a nested scroller clips but whose
  middle is still visible is clicked without scrolling that scroller, where Chromium
  would scroll it.
- Worker reuse isn't offered: per-file isolation dominates small suites (on fate's 31
  browser-mode files the default took 5.2-5.5 s against Chromium's 4.2-4.3 s; a 2-run trial,
  fate `8b56e25`, main `be2f490`; `research/athena-crisis/fate/README.md` on
  `wip/athena-crisis-trial` at `3d2eb7fc`), but the reused-worker options changed which tests
  pass and were removed (see "Removed: the reused-worker options" below).
- Timers return integer ids, as in Chromium (an internal mode, not a user option), not the Node
  `Timeout` objects of the other test environments ([Timer handles](#timer-handles)):
  browser-mode tests are written against a browser, and bits-ui's pin-input test counts
  only `typeof id === "number"` handles as cleared. The window's `fetch()` then uses a
  timer-free undici Agent, so browser mode has no fetch timeouts.
- Vitest's browser-mode defaults, which it picks from `browser.enabled` (turned off for
  the project): 15 s per test and 30 s per hook unless the project sets them, and an
  action without a timeout of its own (and no `providerOptions.actionTimeout`) gets what
  is left of the test's, read from the deadline Vitest's runner sets, not a 5 s provider
  default. A click on a button enabled after 6.5 s in a 20 s test passes, as in Chromium.
- The plugin adds its own files and Vitest's browser client files to `server.fs.allow`, as
  `nativeDom()` adds its setup files: Vite serves them through the module runner, and an
  install outside the workspace root (pnpm's global virtual store) failed every file.
  The consumer test installs the browser project's packages outside its workspace root.
- `realmPool()` unless the project sets a pool (user decision 2026-12-14; see
  [Realm mode](realm-mode.md)). It was `pool: "threads"`, as fast as forks or faster with
  less memory and the same pass counts.
- No young-generation flags (`nativeDom({ youngGeneration: true })` from
  `@native-dom/vitest/config`, off by default everywhere; see "Young generation"):
  on Vuetify's suite they raised peak PSS from 1279 to 1619 MB with the same
  wall time.
- Testing Library is not inlined: Vite transforming it per file cost Vuetify
  about 1 s of wall time; only packages that import `vitest/browser` are, and
  dependencies Node would load a second copy for: one that uses a package Vite
  aliases, deduplicates, pre-bundles or picks with other export conditions
  (Preact's `preact-render-to-string`, `@solidjs/testing-library`). A browser
  loads one copy; see `vitest-integration.md`.
- Vitest's client dependency optimizer is on unless the project sets it
  (`test.deps.optimizer.client.enabled`): a browser loads the dependencies
  Vite pre-bundles, and in Node the optimizer bundles those
  `optimizeDeps.include` lists the same way. bits-ui (svelte's entries, from
  SvelteKit's plugin) went from 1.32-1.43x to 1.55-1.68x Chromium with 15-20%
  less CPU and no more memory; Vuetify, which lists none, is unchanged.
  The plugin keeps `vitest`, `vitest/browser` and the packages it inlines out
  of the bundle.
- Browser mode doesn't use `@testing-library/user-event`: keys go
  through `keyboard.ts`, clicks and hovers through `pointer.ts`, and the
  clipboard shortcuts, `selectOptions()` and `upload()` through `commands.ts`
  and the runtime's editing, so a project doesn't install it, and its second
  `@testing-library/dom` and aria-query (about 0.1 s of each Vuetify file's
  setup) aren't loaded.
- `cdp()` returns an in-process session for the CDP methods tests use to drive input
  and memory: `Input.dispatchMouseEvent` and `Input.dispatchTouchEvent` go through
  `pointer.ts` and `touch.ts` at the element hit at the point, and
  `HeapProfiler.collectGarbage` runs a full collection (Node's `gc()`, taken through
  `--expose-gc` set for the moment it takes). Any other method throws
  `NeedsBrowserError`; there is no CDP connection to forward it to. CDP input is
  dispatched trusted, through the runtime's user-event hook, because tests send it to
  get trusted events (base-ui-solid waits for a trusted `click`); the provider's own
  actions stay untrusted, as before, and reach focus-visible and light dismiss through
  the user-input hook. Touch follows Chromium's gesture handling (touch slop, the
  browser's `pointercancel` when touch-action lets it pan, the tap's mouse events and
  click), but every touch event is cancelable: the package can't see whether a page's
  listeners are passive.
- Mouse input follows what Chromium 158 does with Playwright's mouse (`input/pointer.ts`,
  `test/browser-fixture/pointer-events.test.ts`): a press or release whose target an
  earlier handler removed or replaced hit-tests its point again; a mouse event goes
  to its pointer event's target or, once a handler removed it, the nearest connected
  ancestor; no click without the pointerdown target; a cancelled pointerdown holds back
  `mousemove` and `mouseup`; pressure 0.5 while a button is down, button -1 on moves and
  boundary events, whole pixels on mouse events, `click` and `contextmenu`; a press on a
  button, link or select keeps the page's selection. Mouse events' `offsetX`/`offsetY`
  are computed from the whole-pixel position (Chromium rounds the fractional one, so they
  can differ by one).
- Pointer capture state lives in the runtime (`events/pointer-capture.ts`): one target per
  pointer id and document, which `setPointerCapture()` makes pending and the input layer
  processes before each event of the mouse pointer through the user-input hook, firing
  `gotpointercapture` and `lostpointercapture` and sending the pointer and mouse events
  (and the click) to the capture target. Without input, capture is only that state, so
  jsdom-style suites that fire synthetic pointer events see `hasPointerCapture()` as
  before; native-dom doesn't throw for pointer ids that aren't active. Touch pointers keep
  `touch.ts`'s implicit capture, which doesn't consult this state yet.
- No "stable" wait before pointer actions (decision D7 of the 2026-12-03 audit, its
  default): Playwright waits for the same box on two animation frames, so an action on an
  element in a transition lands after it; here it lands mid-transition. Adding it costs
  about a frame per action while anything animates and needs measuring on Vuetify and
  bits-ui first. Without it, a press or release goes to its target while that is
  connected, where Chromium hit-tests each input event: otherwise the release of a click on
  a popup that floating-ui is still positioning (base-ui-solid's Menubar submenus) lands
  where the popup moved from. So a layout shift on mousedown doesn't move the release here,
  as it does in Chromium.
- `userEvent.dragAndDrop` runs Playwright's `dragTo` (press on the source, move to the
  target, release), with HTML drag and drop from a draggable source in Chromium's order
  (`input/drag.ts`). The `DataTransfer` has no protected or read-only modes.
- `isolate: false` with `@native-dom/vitest/reset` stays optional (see
  "Reused workers").
- Only Vitest 5 is supported.
- Projects' own `test.browser.commands` run in Vitest's main process over a
  local socket, as Chromium mode runs them next to the provider: one copy of
  their state per run instead of per worker. base-ui-solid's `renderOnServer`
  started a Vite SSR server in each worker that used it; in the main process
  its suite took 5% less wall time. Commands that act on the page need
  in-process versions registered with `registerCommands()`, which take
  precedence. Vitest's built-in `readFile`, `writeFile` and `removeFile` run
  there too, with Vitest's semantics (the project's root, the `server.fs` check,
  `api.allowWrite`).

Through the package with the release layout binding, 1431 of Vuetify's 1491 browser
tests pass, against 1461 in Chromium 158 (Vitest 5.1.2, main `e5495283`), and 98.0% of
bits-ui's Chromium-passing tests (1580 of 1613, main `ad002d7`). On the files that pass in both, native-dom is 1.25x (Vuetify) and 1.59x (bits-ui) as
fast as Chromium at 134257f, with 2.1x and 1.3x less peak PSS; the README's benchmark
section has the other projects.

## Default document

The Vitest and Jest environments start every test with a `<!DOCTYPE html>`
document, so `document.compatMode` is `"CSS1Compat"` and `document.doctype`
is an `html` doctype, as on the app pages tests stand in for and as in
Vitest's jsdom environment. A `new Window()` given no markup, or markup without
a doctype, is in quirks mode (`"BackCompat"`), as Chromium puts a page without
a doctype; documents created by script (`createHTMLDocument()`,
`createDocument()`, `new Document()`) are in no-quirks mode.

Quirks mode applies only in part. As in Chromium, class and ID selectors match
case-insensitively (style rules, `querySelector()`, `matches()`, `closest()`),
and a `style` attribute accepts unitless lengths and hex colors without `#`.
Not yet applied: those parsing quirks in style sheets and in CSSOM setters
(`element.style.width = "100"`), case-insensitive `getElementsByClassName()`,
Chromium's quirks UA rules, and layout quirks (such as `body` filling the
viewport's height).

## Timer handles

`setTimeout()` and `setInterval()` return Node's `Timeout` objects by default, not the
integer ids Chromium returns: a deliberate deviation from Chromium. Test environments make
the window's timers the globals, and Node code in a test process calls `.unref()`,
`.ref()` or `.refresh()` on what they return: Node's bundled undici (behind `fetch()`),
undici from npm, database clients, `ws`. Vitest's jsdom and happy-dom environments leave
Node's timers in place, so suites moving from them expect `Timeout` objects. Integer ids
broke real suites (vueuse, reka-ui-core: undici's `this.timeout.unref is not a function`),
and keeping them took an undici-specific timer-free Agent behind the window's `fetch()`,
which dropped undici's connect, headers and body timeouts, kept-alive connections and
HTTP/2. The window still tracks a `Timeout` it returns and clears it on close. Integer
ids, as Chromium returns, are an internal mode only `@native-dom/vitest/browser` selects
([Browser mode](#browser-mode)); with it, the window's `fetch()` keeps the timer-free Agent.
There is no user option for integer ids: Node `Timeout` objects are the only user-facing
mode.

Callbacks of undici's own timers (Node's bundled copy and npm's) still get a Node
`Timeout` the window doesn't track: a closed window skips the callbacks of its timers,
which would stop undici's shared timer tick for every later window in the worker, and
happy-dom's `whenAsyncComplete()` would wait for undici's keep-alive timers.

## Focus in the Vitest browser plugin

Vitest runs a browser file in an iframe. In Chromium 158 the tester document
starts without focus. Hovering a control leaves it unfocused. Calling
`window.focus()` blurs a focused parent input and moves window focus into the
tester. The parent's active element becomes the iframe without firing a focus
event on that element. The pointer stays over the control throughout.

The browser plugin gives the test global a same-origin parent. The first read
of `parent`, `top` or `frameElement` creates the parent window and attaches
the existing tester to an iframe. If the tester already gained focus, the
parent reflects that state without replaying events. This keeps the extra
window and document out of files that never observe the parent. File reset
and teardown close the parent and its timers. The parent provides a focus
context, without the runner UI, cross-origin isolation or viewport scaling.

The runtime uses the same focus steps for ordinary frames and the tester.
The tester's global and the backing window share listener lists, so a window
focus listener can compare its event target with the public `window`. Plain
DOM environments continue to start in a focused top-level window.

## Dynamically inserted scripts

The Vitest browser plugin enables inline classic scripts created through
`document.createElement("script")` in the test document. Base UI Solid's
TabsIndicator inserts such a script after the indicator. It looks up the
indicator through `document.currentScript` and starts observing its size before
hydration. The script runs synchronously on connection, once per element.
The runtime restores the previous script after a nested insertion, and reports
exceptions to the window. A script in a shadow tree sees a null current script.

The native insertion walk already collects elements with post-connection steps.
It now includes HTML scripts, so a detached subtree can connect without a second
selector search. Only scripts created by the enabled document are eligible.
Moving markup parsed by `innerHTML` into a live document does not enable its
scripts. External scripts, modules and parser execution are outside this mode.
Once a nonempty module or an external script connects, removing its attributes
and reinserting it cannot turn its text into a classic script. A data block can
still become executable if its type changes before reinsertion.

The evaluator uses indirect `eval`. Top-level `let` and `const` declarations
do not persist across script elements as they do in Chromium.

The test worker evaluates the code with its own privileges. Use trusted scripts.
The plain DOM environments retain their default of no script execution, including
when layout is on. The separate happy-dom evaluation flag stays off in browser mode.

## Linked style sheets

`<link rel="stylesheet">` gets a sheet, as in Chromium: `link.sheet` exists
and joins `document.styleSheets` (or its shadow tree's sheets) once the link is
connected to a document with a browsing context. A change of `href`, `rel` or
`type`, or removal, drops the old sheet, and `load` or `error` fires in a task.
`media`, `title`, alternate sheets (which need a title and start disabled) and
the `disabled` attribute behave as in Chromium.

native-dom loads only what it can read without the network, and reads it
synchronously, so styles never wait on the `load` event:

- `data:` URLs.
- `file:` URLs in a `file:` document (same origin).
- As in Chromium's no-quirks mode, a resource that isn't CSS (a `data:` URL
  without `text/css`, a file without a `.css` extension) is refused.

Anything else, including every `http:` and `https:` URL, gets no sheet and
fires `error`; happy-dom's `disableCSSFileLoading` turns off all loading and
`handleDisabledFileLoadingAsSuccess` fires `load` instead. There is no network
fetching. Adding it is the user's decision and would be opt-in: jsdom fetches
only with `resources: "usable"`; happy-dom fetches by default.

Known gaps: a link inside an inserted subtree (rather than inserted itself or
present in the initial markup) loads when the document's sheets are next read,
so its event waits for that.

`@import` rules in style and link element sheets are `CSSImportRule`s, and
their sheets load like a link's: `data:` and `file:` URLs, synchronously,
relative to the importing sheet's URL (a style element's is the document base
URL), up to 16 levels deep. Anything else leaves the imported sheet empty; no
`load` or `error` event waits on it. Constructed sheets drop or refuse
`@import`, as the CSSOM requires.

## Reused workers

### Removed: the reused-worker options

`nativeDom({ reuseWorkers, isolatedFiles, maxFilesPerWorker })` were removed on 2026-12-11, by
the user's decision, without waiting for their replacement and without a compatibility shim:
the plugin now throws for them as for any unknown option. Reusing a worker and resetting the
project's modules can't match a fresh worker's isolation: what Node loads, globals and the
window stay shared, and suites failed tests a fresh worker passes (Vuetify, base-ui-solid,
n8n's CLI; see below), with failures that `isolatedFiles` didn't fix. The user also declined to
propose the design upstream for those failures. The replacement under study is realm-per-file
isolation: a fresh realm with its own JS runtime per test file in a kept worker, as Chromium
gives each file a fresh iframe (research tasks t556 and t557; not shipped). Plain
`isolate: false` with `@native-dom/vitest/reset` stays, as does the rest of this section as the
record of what the options did and measured. Removed with them: the reuse pool, the Testing
Library cleanup setup file, the browser path's per-file reset of this package's modules and its
inlining of pre-bundled deps, the reset's removal of CSS-import `<style>` elements (which only
ran on a reuse-pool worker), and `bench:browser`'s `base-ui-solid-reuse` project.

Recommended only where it is safe. Vitest's `isolate: false` keeps a worker's modules and
environment from one test file to the next. Native-dom's part is
`@native-dom/vitest/reset`, a setup file that resets the window's own state after each
file: the document (keeping the `document`, `<html>`, `<head>` and `<body>` objects and the
style sheets in `<head>`, then putting back the `environmentOptions.nativeDom.html` markup,
as the next file would start in a fresh worker), the URL and history, storage, cookies, focus, scroll and
viewport, and fake timers. It reports pending timers, frames and idle callbacks
(`NATIVE_DOM_VITEST_LEFTOVERS=1`) and leaves them, listeners, observers and globals alone
(under the removed `reuseWorkers` it also dropped the file's CSS imports; see below):
libraries set those up lazily from module state that the worker keeps, and undoing them
broke later files (a cancelled timer hung Ariakit, a disconnected observer broke tldraw's
command palette, restoring `fetch` undid vueuse's mock server).

The docs recommend `isolate: false` only where it passed the same tests as the default.
Of the measured configurations, that is one: Vuetify's browser-mode suite on the research
shim with `pool: "threads"` and the reset, 423/423 in 3 of 3 rounds, at 1.87x Chromium
(1.15x by default). bits-ui reached 1.99x but failed four focus tests in 1 run of 3, and
none of the real-world suites (tldraw-editor, tldraw-ui, nuxt-ui, MUI, VueUse, Ariakit;
Lexical had no direct default run to compare) matched, even with Testing Library's
cleanup registered again. Their remaining failures come from module state the suites
share across files, not from the window. The package README lists those leaks and the
Vitest settings for them. `deps.optimizer.client.enabled` is recommended outright in
browser mode, where `nativeDomBrowser()` turns it on: it changed no result in the measured
browser-mode suites and cut bits-ui's run by 12–13%. Data:
`research/browser-mode/data/2026-11-29-reused-workers/` on the research branch. Not for
`environment: "native-dom"`: there it changed nothing on tldraw-editor or VueUse and loaded
Solid twice in solid-query, failing more than 20 tests (v04, main 1eb1fe0; see
`vitest-integration.md`).

`nativeDom({ reuseWorkers: true })` shipped opt-in, in
`@native-dom/vitest/config`, until its removal (above). It reused workers but evaluates the project's modules again for
each file through a pool that wraps Vitest's `threads` or `forks` worker, renames it to the
pool's name (Vitest's `isEqualRunner`) and starts it with `isolate: true`, so the worker runs
its per-file `resetModules()`. Without a Vitest patch, it cut native-dom's real-world
suites to 0.23–0.83x the default's wall time, with the default's pass counts on five of
ten. Vitest 5 only; the vm pools are refused (no `setupVM`); no worker recycling, since
plain `isolate: false` grows memory the same way and Vitest recycles only vm pools; a
warning at the end of a run that started a worker per file catches a Vitest change to
either internal. Testing Library's cleanup is registered again per file by calling the
`cleanup` of the adapter modules in the worker's module graph, not by importing the
adapters: an import from the package resolves from where it is installed, which can be
another copy or build (Preact and Solid ship separate `import` and `require` builds). Data:
`research/vitest/data/2026-11-30-v09/` on the research branch.

Files that still leak go in `nativeDom({ reuseWorkers: true, isolatedFiles })` (v14, main
fc32079), which gives each listed file a worker no other file uses instead of a second
project. Through the plugin, VueUse ran at 0.25x the default's wall time and tldraw-editor at
0.32x, with the default's pass counts in 3 of 3 rounds and about 1.5x its peak RSS; neither
needs a list any more (c43bdf2, same source as fc32079, release binding 16,641,176 B). Data:
`research/vitest/data/2026-12-02-v14/` on the research branch. The package README's
"Recommended settings" points suites at it. In browser mode it first broke suites: with
`nativeDomBrowser()`, bits-ui failed 119–154 of 792 tests and base-ui-solid hung (v17, main
d0bc51ae, release `--features layout` binding), because the plugin's browser modules aren't
reset per file and its setup files run once per worker. Data:
`research/vitest/data/2026-12-02-v17/`. v20, v21 and t239 fixed that (below); since v22 the README
recommends it in browser mode on the same terms (see "Reused workers in browser mode" below).

What the reset drops under `reuseWorkers` (v21): the `<style data-vite-dev-id>` elements that
Vite's module evaluator inserted for CSS imports, on top of the window's own state above. The
worker evaluates the CSS module again where a later file imports it, and Vitest's `updateStyle`
finds its element by that attribute and keeps no state, so the sheet comes back for files that
use it; left in place, it applied to files that never imported it. bits-ui's
`dismissible-layer/outside-click-timing` imports Tailwind (`app.css`) through its Combobox
fixture, and with that sheet `alert-dialog`'s four focus tests timed out in the next file; on one
reused worker with a fresh module cache, bits-ui went from 779 to 792 of 792. The reset keeps
everything else under `reuseWorkers` too, as under `isolate: false`: other style sheets (a
CSS-in-JS library that Node loads keeps its module state), listeners, observers, timers and
globals. v17 suspected listeners and globals that earlier files' module instances leave (its
cause 4); v21 ruled them out for bits-ui and found no evidence for them in base-ui-solid. Removing the listeners earlier
files left on the window, document, `<html>`, `<head>` and `<body>` (Svelte's delegated
handlers) and bits-ui's layer registries on `globalThis` didn't fix bits-ui, and neither that
nor clearing the window's timers stopped base-ui-solid's `_$HY is not defined` errors, which
need its hydrating test files (v21 found no pair that reproduced it; v24 did, below). The reset
can tell the two modes apart because the reuse pool starts its workers with `isolate: true`.
Data: `research/vitest/data/2026-12-02-v21/` on the research branch.

Vite's pre-bundled deps are evaluated again for every file under `reuseWorkers` in browser mode
(v24, t239). v21 assumed the worker's per-file `resetModules()` covered them; it doesn't. Vitest
externalizes everything under Vite's `cacheDir` (`node_modules/.vite/vitest/<hash>/deps/`), so
Node's ESM cache loads them once per worker and resetting their module-runner nodes changes
nothing: a reused worker kept one `solid-js` and one `@solidjs/web` for all of its files.
Chromium, and native-dom's default mode, give each file fresh instances. That was the
`_$HY is not defined` error: a hydration without delegated events in one file left Solid's
`sharedConfig.events` set, the next file's first evented render queued Solid's
`runHydrationEvents()`, and it wrote to `_$HY`, which base-ui-solid's test helper had already
deleted (Solid and the helper share the bug; Chromium only hides it by giving each file a fresh
Solid). `useIsHydrating.test.tsx` then `FieldControl.port.test.tsx` on one reused worker
reproduces it. With `reuseWorkers`, `nativeDomBrowser()` adds `<cacheDir>/deps/` (and the
`deps_<environment>/` directories) to `test.server.deps.inline` in `configResolved`, so the module
runner evaluates them per file; the default mode still leaves them to Node, loaded once per
worker. On base-ui-solid (v17's 324 files, `--maxWorkers=4`, main 8e608a0, release `--features layout`
binding), reuse went from 2 unhandled `_$HY` errors and exit 1 in each of 3 runs to none,
at 0.48x the default's wall time instead of 0.42x (37.4 s against 33.2 s, means of 3
interleaved rounds; the default took 78.3 s), with the same peak PSS (3353 against 3305 MB,
rounds 3122-3398). On bits-ui and Vuetify reuse stayed within the A/A spread (14.9 against
14.5 s, 10.6 against 10.9 s; peak PSS 1950 against 2109 MB and 1772 against 1782 MB), and the
default mode didn't change. Data: `research/vitest/data/2026-12-02-v24/` and
`research/vitest/data/2026-12-02-t239/` on the research branch.

### Reused workers in browser mode

Removed with the option (above). It was recommended on the same terms as outside browser mode,
opt-in (v22): the package README recommended `nativeDom({ reuseWorkers: true })` next to
`nativeDomBrowser()` for suites that pass the same tests with it as by default over six or more
runs. Of the three measured suites only bits-ui does, so it is not the default; it also costs
memory.

Timing, on main fe25d54 (release `--features layout` binding, 17,583,920 B, `--maxWorkers=4`, a
warmup and 4 rounds rotating Chromium, the default, an A/A copy and reuse, v17's lists of files
that pass on both sides): reuse took 0.50x the default's wall time on base-ui-solid (56.6
against 114.2 s), 0.82x on bits-ui (23.7 against 28.8 s) and 0.64x on Vuetify (17.8 against
27.7 s), with the A/A copy within 0.5%. Chromium took 111.6, 46.7 and 32.2 s, so reuse ran
1.97x, 1.97x and 1.81x faster than Chromium, against 0.98x, 1.62x and 1.16x by default. Peak PSS
was 2.71x, 1.39x and 1.52x the default's (3403 against 1256 MB, 2164 against 1552 MB, 1809
against 1191 MB), within or above v17's 1.2-2.4x.

Pass counts. On those file lists, bits-ui (792) and Vuetify (408 of 423, its 15 pre-existing
failures, Chromium included) matched in every run, and base-ui-solid failed 1-5 of the same 5
focus tests (PreviewCard's positioner and trigger, Tooltip's trigger) in 17 of 25 reuse runs,
against none of 16 default runs. The file lists hide the rest. On the whole browser projects
(warmup and 3 rounds, default and reuse): bits-ui matched (1605-1606 of 1620 both ways, pin-input
flakes on both sides; 0.83x wall, 1.43x peak PSS); Vuetify lost one test, `VDivider` "accepts
custom margin", in 6 of 6 reuse runs (1400-1401 against 1400-1402 of 1491; 0.90x wall, 1.92x
peak PSS); base-ui-solid, through `bench:browser`, failed 199-214 of 10644 against the default's
62, a different extra set in each of 2 runs (main 3a06bf7 with this change, single runs, about
0.78x wall). No run had base-ui-solid's `_$HY` error.

Two kinds of failure, both open. Order-dependent leaks: base-ui-solid's whole-project extras
move from file to file between runs, as v17's cause 4 did, and need bisecting with a fixed order.
Failures that leaks don't explain: `VDivider`'s test and base-ui-solid's 5 focus tests also fail
on a worker of their own (`isolatedFiles`) while the rest of the suite runs under reuse, still
fail with `--maxWorkers=3`, and pass when their files run alone under reuse. `bench:browser` ran
base-ui-solid both ways (`base-ui-solid` and `base-ui-solid-reuse`) until the removal;
`benchmarks/realworld-baselines.json` keeps the default and Chromium numbers under
`browserMode`. Data: `research/vitest/data/2026-12-03-v22/` on the research branch.

## Young generation

Off by default, in browser mode and outside it (t542, 2026-12-09): `nativeDom()` sizes the
workers' young generation (`--min-semi-space-size=32 --max-semi-space-size=64`) only with
`youngGeneration: true`. Until then the plugin turned it on by default, and
`nativeDomBrowser()` left the plugin out. The flags are V8 flags for the whole process (with
thread pools they are set in Vitest's main process), and they spend memory to save GC time:
about 90-130 MB more peak heap per worker for about 32% less GC time on Nuxt UI (forked
workers, f093fc7), and about a quarter more peak memory at the same wall time on Vuetify's
browser-mode suite. How much memory a suite may spend is the user's call, so native-dom
doesn't size V8's heap unless asked; the package README presents the option as an opt-in
for suites whose profiles show heavy startup GC.

Smaller sizes in browser mode, set by hand on the `node` command (thread-pool workers already
start with 4 MB semi-spaces, the main thread with 1 MB): 4-8 MB took about 3.5% off
base-ui-solid's wall time with no peak PSS change beyond the A/A spread (126f186, t518), and
8-16 MB took 1-4% off Umbraco.UI's for 23-34 MB more peak PSS, within the A/A spread
(21efe7a, t517). Neither was made a default; neither measured Vuetify's peak memory at
those sizes.

## happy-dom's window API

A native-dom window has no `window.happyDOM`. Chromium has none,
and libraries that find one assume happy-dom and work around bugs native-dom
doesn't have. The settings, virtual console and viewport helpers a `Window`
keeps for happy-dom's options live under an internal symbol; the happy-dom
upstream comparison's shim (`scripts/happy-dom-upstream-compat.mjs`) exposes
them as `window.happyDOM`.

This makes Ariakit's suite slower and adds known failures. `@ariakit/test`
takes any environment that is neither jsdom (by user agent) nor happy-dom (by
`window.happyDOM`) for a real browser: it then skips its `getClientRects` and
focus shims, so with native-dom's default (no layout) elements look hidden, and
waits 150 ms instead of 4 ms after each interaction. On ariakit 5ad09adb this
added 37 known failures and took the summed test time from 685 s to 1,579 s
(wall 290 s to 640 s against happy-dom's 387 s), so compare Ariakit timings only with
runs from after `window.happyDOM` was removed.

## Options

One timer mode (Node `Timeout` objects; integer ids only inside browser mode, set internally,
so no `timers` option), `url` and `html` as environment options, and no A/B switches for
settled features or compatibility switches a setup file can replace. Removed options aren't
kept as errors naming their replacement: the project had no outside users when they went. Kept, after checking: the Window's happy-dom `settings` object (the happy-dom
upstream comparison passes happy-dom's settings through it, and the runtime reads its
script and style sheet flags), with its `viewport`. Not
made the default: the leftover report of reused workers, which printed a line for most files
(83-110 of VueUse's 131 and 18-19 of TanStack React Query's 24, mostly one pending
timeout), at no measurable cost. Every
option and variable: [`docs/options.md`](../options.md).

## Nesting limits

Page script and markup can nest without bound, and the native code recurses per level, so
a limit turns what would overflow the native stack (and kill the worker) into a defined
result. A selector that nests functional pseudo-classes (`:not(`, `:is(`, `:has(` ...)
more than 256 deep is a `SyntaxError` (`MAX_SELECTOR_NESTING` in `query/parser.rs`).
Chromium has no such limit (it answers at 10,000 levels), so this differs from it only on
generated inputs. The HTML parser follows Chromium's `kMaximumHTMLParserDOMTreeDepth`:
past 512 open elements it attaches an element or comment to its parent's parent
(`MAX_PARSER_TREE_DEPTH` in `parser/sink.rs`, labeled Chromium), so markup alone builds no
deeper tree. Trees script builds node by node have no limit.

## Window named properties

A test environment's global (Vitest's, Jest's, `register`'s) is not the window,
so it gets the window's named properties from a named properties object put
between the global and its prototype. The object has an accessor for each name
an element of the document has had as an id or exposed name, and for each frame
index, added when the document first sees the name. The accessor looks the name
up in the tree when it is read: the window of the first frame with that name,
otherwise the elements with that id or with that name on an HTML embed, form,
img or object element, in tree order, outside shadow trees, as Chromium does.
Bare identifiers then follow insertion by any path, removal and renaming.
Inserting an element adds its id or name to a set, and a name new to the
document also adds an accessor. When the last element with a name goes (it
leaves the tree, or its id or name changes or is removed), the accessor goes too,
so `"name" in window` is false again, as in Chromium: once the document has a
name, native-core records the names connected elements lose
(`document/window_names.rs`) and raises a flag in a one-word buffer, which the
runtime reads after each mutation (a typed-array read when nothing was lost) and
then looks each recorded name up. The object isn't a Proxy, which could answer
`in` without that: V8 doesn't call a `has` trap in the global's prototype
chain for an assignment to an undeclared name, so with a Proxy there strict code
creates a global instead of throwing a ReferenceError. The global's own
properties shadow named ones. The `Window` object itself gets an own accessor
per name, dropped the same way, which costs about 300 B per name while it has
an element. The
accessor pairs are shared by every window through a process-wide cache of 1024
names, cleared when full, so generated ids (`useId`, uuid labels) don't keep a pair
each for the life of a worker. A named properties object in the `Window`'s own
prototype chain would drop the per-name accessor, but its two places both cost: above
`Window.prototype`, which every window shares, a proxy's `has` trap gets no receiver,
so `"name" in window` can't find the window; below it, every read of a
`Window.prototype` member (`getComputedStyle`) goes through the proxy.

## Unforgeable location

Extending the choice for Vitest's global ([vitest-integration.md](vitest-integration.md)), `location` is an own, non-configurable
accessor on every test global, as Chromium's `[LegacyUnforgeable]` `window.location`, and
assigning it navigates (`[PutForwards=href]`).

- `@native-dom/jest-environment`: the Jest global is the window, so `window`, `document`,
  `location` and `top` are all non-configurable, as on Chromium's window and on
  jest-environment-jsdom's. The server-imitation reason that keeps `window` and `document`
  replaceable on Vitest's global doesn't apply: a Jest suite that imitates a server
  switches to `@jest-environment node`, since jsdom never allowed deleting them. `self`,
  `parent` and `frames` stay configurable (`[Replaceable]`). Jest makes a new global per
  test file, so teardown leaves them as they are.
- `@native-dom/runtime/register`: the global is Node's, as with Vitest, so only `location`
  is non-configurable. `unregister()` can't remove it: the global keeps the accessor,
  reading `undefined`, and the next `register()` points it at its own window. Its state is
  looked up as an own property only, as v08 found for Vitest.

Mantine, the only Jest suite in the real-world harness, never replaces `location`; no
real-world suite uses `register`.

## Same-document history

Chromium checks a traversal against the active entry's bounds before applying its
delta to any pending destination. A synchronous `pushState()` starts a new sequence
of requests. An earlier `back()` can still reach its destination and report the
length from when it was requested. Keep the entries separate from that visible
length so a later `forward()` can reveal the pushed entry again.

Traversal and `hashchange` run in separate window tasks. Closing the window cancels
both. Resetting a reused window keeps timers alive, so it invalidates the old
history and any queued fragment events, including a `hashchange` still pending
after `popstate`.

## Window members on the global

A window's operations (`setTimeout`, `matchMedia`, `requestIdleCallback`, ...) are its own
configurable properties, as WebIDL's `[Global]` and Chromium have them, so
`delete window.requestIdleCallback` removes one; `EventTarget`'s methods stay on
`EventTarget.prototype`. Every window defines them, and its other own accessors
(`scrollX`, `origin`, the bar props, ...), from one shared descriptor map: the same
functions keep windows on one hidden class, and accessor pairs live in that class, so they
cost a window no bytes.

`register()` installs the rest of the window's own and inherited members after its fixed
list, as `@native-dom/jest-environment` does: operations bound to the window, interfaces as
themselves, other members forwarded to it. Node's own globals that the window doesn't
replace (`fetch`, `URL`, `console`) stay. Two choices from the t258 audit (D8) keep
`register()` as it was: it still saves the Node lazy globals it replaces (`Event`,
`Headers`, ...) by reading them, which loads undici once per process (about 14 ms and
4 MB), as the Vitest environment's call-site guard isn't worth it for a runner without
per-file setup; and `unregister()` doesn't close the window, so the caller closes it to
stop its timers (README). indexedDB stays out of scope: jsdom and happy-dom ship none, and
suites bring fake-indexeddb.

## Test assignments to read-only members

Chromium makes some members test setups mock by assignment getter-only, or has no
constructor for them, so strict code that assigns to them throws. jsdom and happy-dom lack
these members or define them as plain properties, so the assignment works there. The
Vitest and Jest environments (`@native-dom/vitest`, `vitest-environment-native-dom`,
`@native-dom/jest-environment`, and `nativeDomBrowser()`, which runs the Vitest
environment) let tests do it; `register()`, the web-platform-tests runner and code that
makes its own `Window` outside them keep Chromium's behavior. The user chose this over
strict Chromium with known failures (2026-12-08, t477). `navigator`'s attributes are
writable everywhere for the same reason (migration.md, "Assigning navigator properties").

The members are an explicit list in `register-globals.ts` (`testAssignableMembers`), each
found in a real suite:

- `document.fonts`: tldraw's `setupVitest.js` assigns a mock font set (every file of
  tldraw-editor and tldraw-ui).
- `document.fullscreenElement`: Element Web's `LegacyCallView` test.
- `InputEvent.prototype.dataTransfer`: Element Web's wysiwyg composer test assigns it with
  `Object.assign`.

`allowTestAssignments()` gives each of these accessors a setter: the assignment defines the
value as an own data property of the object assigned to (writable, enumerable,
configurable, as a plain assignment makes), so later reads of that object return it and
other objects read the runtime's value. The getter is unchanged; assigning on the
interface's prototype itself, or to a member not on the list, still throws. The prototypes
are shared, so the setters go on once per process and stay for every window in the worker,
including one a test makes with `new Window()`. Under Jest they go on before the interface
baseline is recorded, so teardown keeps them; under reused Vitest workers the file reset
removes the values a file assigned on the document.

`CanvasRenderingContext2D` is constructible in the environments: `new
CanvasRenderingContext2D(canvas)` makes a context for `canvas`. vitest-canvas-mock and
jest-canvas-mock install their own class only when the window has none, and their
`getContext` constructs whichever global `CanvasRenderingContext2D` there is, which is
theirs under jsdom and happy-dom; Element Web's tests that import vitest-canvas-mock (28)
failed with Illegal constructor. The environment's window and global name one shared
function whose fixed `prototype` is the runtime's, and contexts' `constructor` names it, so
contexts from `getContext` are instances of it and subclasses work; calling it without
`new` throws, as Chromium's does. The mocks' own class still isn't installed, so tests that
read its recorded draw calls (`__getDrawCalls`) stay known failures, as in Chromium. Windows
the runtime makes for frames keep the runtime's class.

## Canvas bitmaps

A 2D context keeps its native-dom identity and owns a private Skia drawing surface.
The runtime loads the optional `@napi-rs/canvas` package through Node on first use.
Creating a window, a canvas element or a 2D context alone leaves the addon unloaded.
The package manager still downloads a platform binary on supported hosts.
A worker shares the addon and its font cache across realms. Each realm owns
its DOM prototypes and wraps paths, paints, image data, matrices and text
metrics locally.

The public entry of `@napi-rs/canvas` scans the installed fonts on import.
For version 1.2.1 the adapter starts with the package's internal
`js-binding.js` loader for paths, shapes and pixels. It loads the public
entry when setting a font, measuring or drawing text, or converting a
canvas to a Blob. The public entry installs the Blob wrappers on the same
prototypes, so a context keeps its pixels and drawing state through the
switch. The runtime leaves the process environment alone. When the public
entry is already loaded, the package version differs or its internal path
is unavailable, the adapter uses the public API directly.

On a backend upgrade, check overloads, pixel data, transforms, paths, paints
and Blob encoding before enabling the internal loader for the new version.
Exercise both import orders and a switch to text on a live context. The
public entry can change how it wraps native methods between releases.

Setting a canvas dimension, even to the same value, discards the bitmap, drawing
state and saved states. The attribute change step covers both reflected properties
and direct attribute changes. The next operation creates a surface of the new size.
The context keeps the same element. Nothing registers the canvas in a worker-wide
list. Discarded surfaces become collectible when their last reference goes away.
This does not guarantee that the allocator returns memory to the OS immediately.

The adapter bounds each native surface and pixel read to 65,535 per side and
67,108,864 pixels (256 MiB for RGBA8). This is a runtime resource limit.
An oversized surface has no backing pixels. An oversized read throws a RangeError.
On platforms without the optional binding the runtime preserves the previous
non-painting behavior. Pixel tests require a supported platform and optional
dependencies. The benchmark installer includes those dependencies and supplies
the checkout's own native-core binary separately.

## The global of shared interfaces

Every window shares the runtime's interface objects, where a browser makes them per
realm, so an operation can't tell which window's global it belongs to. Three places where
Chromium relies on the realm use the test environment's window instead:

- An `EventTarget` method called with an undefined or null `this` (a detached
  `document.body.removeEventListener`) runs on the global object, as WebIDL's operations
  do. The global is the latest window created with `uncaughtErrors: "host"`, which every
  test environment uses; without one, the call throws Chromium's "Illegal invocation"
  TypeError. Mattermost's post components (41 tests) call them detached.
- Under `@native-dom/jest-environment`, `DOMException` is Node's, whose prototype inherits
  from the worker's `Error.prototype`, not the test file's. Setup points it at the file's
  `Error.prototype`, as a browser's inherits from its window's, so `new DOMException()
  instanceof Error` holds in a test; teardown puts the worker's back, so the prototype
  doesn't keep the file's context alive. Under Vitest the tests run in the worker's realm.
- An exception thrown by a listener of a target with no window of its own (a plain or
  subclassed `EventTarget`, a node of a document without a browsing context) is reported,
  as Chromium reports it at the listener's global: an `error` event at the global
  `document`'s window, else the window whose globals a test environment installed, else the
  newest open window with a browsing context. With none, Node sees it as uncaught, as with
  Node's own `EventTarget`. Either way the dispatch goes on to the next listener.

`Window` has `reportError()`, but the Vitest environment doesn't install it as a global
(the global is `window` there, so `window.reportError` is absent too), although Window's
operations are the window's own properties and the environment installs the others.
Vitest's jsdom environment doesn't have it either, and React's default error reporting and
VueUse's `useAsyncState` call a global `reportError` when there is one (React falls back to
an `error` event and `console.error`), so installing it would change which errors fail a
test: with it, VueUse's `useAsyncState` tests report four unhandled errors, as they do in
Vitest's browser mode in Chromium 158. The Jest environment and `register()` install every
window member, `reportError` included; the Jest environment has done so since before the
operations became own properties.

## One Blob

The window's `Blob` and `File` extend Node's classes. Node converts the parts as
Chromium does, Node APIs accept the instances, and `name` and `lastModified` stay
on the prototype. The window constructors make Node's internal symbols
non-enumerable. Otherwise object spread and deep comparisons expose private state,
including the timestamps that made React Hook Form's `toEqual` fail on two files
created milliseconds apart. The symbols remain visible to reflection.
`Object.getPrototypeOf(File)` is Node's `File`, so a patch to the window's
`Blob.prototype` doesn't reach Files.

Node still hands out its own: `Response` and `Request` (Node's) return Node's Blob from
`blob()`, and `formData()` and Node's `File` constructor give Node's File. So the window's
`Blob` and `File` count Node's as instances (`Symbol.hasInstance`; a subclass of them
keeps the ordinary check), which makes `instanceof`, `expect.any(Blob)`, `FileReader` and
`XMLHttpRequest` take them, and `FormData` stores them as the window's `File`, as Chromium
stores a File. Every environment installs the window's `Blob` and `File` as globals (the
Vitest environment already did; the Jest environment and `register()` since t488), so a
test's own Blobs are the window's. Wrapping Node's `Response` to return the window's Blob
was not done: it would also have to cover `fetch()` results, `clone()` and the static
methods, which undici builds, so `blob().constructor` is still Node's Blob and
`toStrictEqual` against a window Blob fails. Structured cloning a File returns a Blob in Node
22.24 and a File in Node 24.19, Node 26.15 and Chromium.

## Local PCM media

Audio and video elements can load a WAV from a Node blob URL, set directly or
through an inserted `source`. The runtime reads at most 64 KiB to find the RIFF
format, the data chunk and a complete first frame. For mono or stereo 8- or
16-bit integer PCM, every frame has the same size. The declared data must fit
in the blob and contain a whole number of frames. That gives a duration and a
seekable interval without decoding or copying the rest of the file.

As in Chromium, changing a selected child source takes effect on `load()`,
while setting the element's `src` starts selection again. Each request owns
its pending load and seek events. Replacing it, even from a metadata listener,
prevents the old request from reporting data for the new one. This is local
resource loading, not a playback clock, a network loader or Web Audio.

## Jest map retention

`@native-dom/jest-environment` turns off V8's map retention (`--retain-maps-for-n-gc=0`)
once per worker, unless Node's command line sets a value (`node --retain-maps-for-n-gc=2
node_modules/jest/bin/jest.js`, which Jest's workers inherit; Node refuses the flag in
`NODE_OPTIONS`). 5f93e0a added the flag; t478 fixed the runtime code that made retention
costly and kept the flag as a backstop after a same-container comparison (below). The
user's decision (2026-12-09): "keep the flag as a backstop".

V8 keeps a map that optimized code embeds alive while the map's constructor lives, and
doesn't age it out while the map's prototype is alive either. The interface objects are
shared by every test file in a worker, and test libraries patch them per file:
`@testing-library/user-event` redefines `focus` and `blur` on `HTMLElement.prototype`, with
a marker symbol that is new in each file. Each patch gives the shared prototype a new map
whose descriptors hold the file's functions; the environment's teardown removes the patch
(the interface baseline in `packages/jest-environment/src/index.ts`), but not that map. When
optimized runtime code had embedded it, the map kept the finished file's whole context
alive until a memory-reducing collection. Runtime code embedded it through `super`:
TurboFan specializes `super.dispatchEvent(event)` on the home object's map (here the
patched prototype) and checks it, where an ordinary property read on an element depends on
the prototype chain without holding its maps. HTMLElement's `dispatchEvent` (input modality,
a user edit's mark, a keydown's default actions) and `focus` read through `super` on every
event and focus, and 3c1c32e (t338) made `dispatchEvent` small enough to optimize and
inline everywhere, which raised it from about 11-15 to 25-32 finished files per worker.
Those steps now run from `EventTarget.dispatchEvent` (`setElementDispatchSteps`), the
pass-through `dispatchEvent` and `tabIndex` overrides are gone (Chromium has neither on
these prototypes), and the remaining overrides on the element interfaces call the parent's method or accessor
directly (`nodeTextContent`, `focusWithOptions`, Node's `_isIsolated`, EventTarget's
`dispatchEvent` for `readystatechange`); HTMLAreaElement's URL accessors are copies of
HTMLAnchorElement's. Runtime methods on the element
interfaces don't read members through `super` (`docs/design/performance.md`).

The fix alone: on t464's Mattermost worker probe (300 files, `--maxWorkers=2`, release
binding without layout; live heap after a major collection per worker, then finished files'
contexts alive after one), 883379f without the flag 1583/1611 MB and 28/26 contexts, with
the flag 939/804 MB and 18/16; the fix without the flag 1204/1053 and 1041/959 MB (two runs)
and 13-24 contexts, the fix with the flag 865/976 MB. Most contexts the fixed build still
keeps were held by nock's patches of Node's shared `http` and `https` modules, with or
without the flag; teardown now undoes those ("Jest built-in module restore").

Full suites, one container and one install of 74c55c4 (main 1e80a60 plus t478), default
workers (3 on 4 cores), the flag preloaded with `v8.setFlagsFromString` on one side, runs
alternated after a discarded warmup; peak tree PSS, largest process, wall:

- Mattermost (18537/18605 on every run): without the flag 5749 and 5358 MB, 1937 and
  1885 MB, 570 and 587 s; with it 5241 and 4999 MB, 1974 and 1806 MB, 553 and 568 s. The
  flag still saves about 430 MB (8%) and 2% of wall time.
- Mantine (15351/17275 on every run, as on main): without the flag 2065, 1938 and 2147 MB,
  100, 97 and 98 s; with it 2086, 2017 and 2011 MB, 99, 93 and 99 s. No difference.

Vitest isn't affected: its native-dom environment runs test files in the runtime's realm,
and the retention needs the patch's functions to belong to another native context, as
Jest's vm contexts make them. A probe of 12 files patching `HTMLElement.prototype` as
user-event does kept none alive after major collections under `isolate: false` and
`reuseWorkers`, on main and with the fix.

A full `gc()` and a heap snapshot don't retain maps, so neither shows this; a snapshot
written by `--heap-snapshot-on-gc=N` (N counts major collections; settable at run time)
keeps the heap as a regular collection left it. The Jest test of this path
(`packages/jest-environment/src/index.test.ts`) didn't reproduce the retention on Node 22.23
or 24.22, so `html-element.test.ts` also checks that the element prototypes have no own
`dispatchEvent`, as in Chromium.

## Jest built-in module restore

`@native-dom/jest-environment` adds Node's `http` and `https` module objects to the
baseline its teardown restores (the interface baseline in
`packages/jest-environment/src/index.ts`): a member a file replaced goes back, one it
added is removed, one it deleted comes back. Jest gives each file a new module registry,
but `require("http")` returns the worker's one module in every file. nock replaces
`http.ClientRequest`, `request` and `get` and `https.request` and `get` in each file that
loads it, and its replacements call the members they found, so each file's nock kept the
previous file's, and the chain kept every such file's context. After the restore, each
file's nock starts from Node's own. jest-environment-jsdom doesn't do this (Node's
modules are shared under it too); it goes beyond parity for memory, and only undoes what a
finished file left behind. Taken in t482 on the user's request ("yes, file the built-in
modules restore as a board task").

What files patch, from a probe environment that diffs the own property descriptors of
every built-in module (and its exported classes' prototypes) at each teardown
(`research/t482` on `wip/perf-2-t482`): on t464's 300-file Mattermost slice, in workers and
in band, files change only nock's five members, through 7 nock installs (2 and 5 per
worker with two workers); no file changes `fs`, which t478's snapshot attributed contexts
to through graceful-fs. The worker's `process`
gets `emit`, `cwd` and `chdir` from Jest's own modules, not from files (a file sees a copy
of `process`). Full Mantine: no file changes a built-in. So other modules aren't covered;
add one when a suite's files are measured patching it. Not covered either: a setter that
keeps its value inside Node (`http.globalAgent = agent`), changes inside a member
(`http.globalAgent.maxSockets`), and a patch a file of another environment left in the same
worker before the first native-dom file, which the baseline then records.

Numbers, release binding without layout, Node 22.23, main 1420438 against it plus the
change (one container, packed once per side and installed before each run):

- Slice, two workers, a full `gc()` after each file's teardown (the probe's), mean over
  files per worker: native contexts alive 7.7 and 8.4 without, 5.4 and 5.0 with; live heap
  517 and 476 MB without, 390 and 324 MB with. Pass counts equal (4480 passed, the 2 known
  `file_actions` failures).
- Full Mattermost, default workers (3 on 4 cores), alternated after a discarded warmup;
  peak tree PSS, largest process, wall: without 5347 and 5271 MB, 2211 and 2027 MB, 547 and
  459 s; with 3947 and 4082 MB, 1407 and 1497 MB, 508 and 470 s. About 1.3 GB (25%) less
  peak PSS, wall within noise; 18537/18605 on every run, the same AppsForm test failing on
  both sides.
- Full Mantine, three alternated pairs: without 2065, 2071 and 1964 MB, 94, 88 and 107 s;
  with 1937, 2083 and 2037 MB, 87, 86 and 92 s. No difference; 15351/17275 on every run.

## Jest export conditions

`@native-dom/jest-environment` resolves packages with `customExportConditions`
`["browser"]`, as jest-environment-jsdom does, not jest-environment-node's `["node",
"node-addons"]`, which it extends. A suite moving from jsdom then loads the builds it
loaded before (a package's `browser` build where it has one), and native-dom stands in
for a browser, as its user agent does. `testEnvironmentOptions.customExportConditions`
replaces the default. Taken as t258's decision D8 on the condition that Mantine and
Mattermost pass the same tests: on shard 1/8 run in band, both conditions pass the same
tests (Mantine 1788, Mattermost 2220) with the same failures.

## Performance targets

The real-world target is 4x, set after the turbo-dom comparison (research branch,
`data/2026-11-29-turbo-dom/`) showed a lighter DOM reaching about 4x on the suites it
runs. Measured with a release binding as `AGENTS.md` describes:

- Real-world suites: native-dom's own cost is at least 4x lower than
  happy-dom's on every suite in `benchmarks/realworld-baselines.json`. Own
  cost is Vitest's environment setup time plus the on-CPU time the library
  spends itself (samples whose nearest JavaScript frame is the library's,
  with the native code it calls, not the test callbacks it runs), summed over
  workers. Wall time is not the
  target: in these suites Vitest's module loading is 62–74% of worker CPU
  under native-dom and 68–79% under happy-dom, so the happy-dom/native-dom
  wall-time ratio is 1.23–1.34x and would be at most about 1.37–1.52x with
  native-dom's own cost at zero (v01, main 1eb1fe0, release binding; research
  branch, `research/vitest/data/2026-11-29-v01/`). The wall-time
  budgets in `realworld-baselines.json` still guard against regressions.
  The harness measures own cost with `--own-cost`, and `bench:real:guard`
  prints each suite's gap to the target without failing on it (see
  `packages/bench/README.md`, "Own cost").
- Browser mode: native-dom with layout is at least 1.5x faster than Chromium
  on the Vuetify and bits-ui suites, timed by the interleaved method in the
  research branch's `research/browser-mode/data/*-timing/`.
  The default reached 1.62x on bits-ui and 1.16x on Vuetify (main fe25d54, the files
  that pass on both sides). The removed `reuseWorkers` met it there (1.97x and 1.81x) but
  changed which tests pass (see "Reused workers in browser mode").
