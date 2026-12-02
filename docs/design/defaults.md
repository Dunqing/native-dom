# Engine defaults and browser mode

Status: decided, not all implemented yet.

## Style engine

Stylo is the only style engine, built into every binding, once it passes every
realworld suite with no unexplained failures and no wall-time regression (the
step-10 flip). The TypeScript cascade and CSSOM are deleted at the flip, with no
fallback. Properties Stylo's Servo build drops are carried in Rust where real
suites read them (as `pointer-events` keywords are); the rest are documented as
unsupported.

## Layout

Published bindings include layout, but the jsdom-style environments keep it off
by default:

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
viewport. An earlier stub read sizes from computed style, which mixed Chromium
sizes with zero positions and broke comparisons that pass on jsdom
(2026-12-01, t142).

### Selection.modify

`Selection.modify()` does not use layout, even when it is on
(`packages/runtime/src/selection-modify.ts`). It moves over a text model of the
editing host or the body: rendered text with collapsible white space
collapsed, and a break for each `<br>`, preserved newline and block boundary.
Character, word, line-boundary, paragraph-boundary and document-boundary moves
follow Chromium on that model. A line ends only at a hard break, as on an
infinitely wide page; `line`, `paragraph` and `sentence` moves do nothing, and
`left`/`right` move in logical order by the block's `direction`, not in visual
order across bidi text (2026-11-29, t42).

## Browser mode

`@native-dom/vitest/browser` runs Vitest browser-mode suites (`vitest/browser`
`page`, `userEvent`, locators, `expect.element`, commands) in Node on
native-dom. Add `nativeDomBrowser()` to the browser project's plugins; it
turns `test.browser` off for that project (see the package README). Decided
2026-11-29 (t58, from the research shim on `research/browser-mode-on-native-dom`):

- Layout is always on, and the package keeps Chromium's input semantics:
  pointer boundary-event order, clicks at the element hit at the action point,
  and clipboard paste through `ControlOrMeta+V`. Actions wait for Playwright's
  actionability checks and fail when the action times out, as in Chromium (t107).
- Timers return integer ids, as in Chromium (an internal mode, not a user option), not the Node
  `Timeout` objects of the other test environments ([Timer handles](#timer-handles)):
  browser-mode tests are written against a browser, and bits-ui's pin-input test counts
  only `typeof id === "number"` handles as cleared. The window's `fetch()` keeps the
  timer-free undici Agent, so browser mode has no fetch timeouts, as before t115.
  Decided 2026-11-30 (t126).
- `pool: "threads"` unless the project sets a pool: as fast as forks or faster
  with less memory and the same pass counts (t36).
- No young-generation flags (`nativeDom()` from `@native-dom/vitest/config`):
  on Vuetify's suite they raised peak PSS from 1279 to 1619 MB with the same
  wall time.
- Testing Library is not inlined: Vite transforming it per file cost Vuetify
  about 1 s of wall time; only packages that import `vitest/browser` are.
- Vitest's client dependency optimizer is on unless the project sets it
  (`test.deps.optimizer.client.enabled`): a browser loads the dependencies
  Vite pre-bundles, and in Node the optimizer bundles those
  `optimizeDeps.include` lists the same way. bits-ui (svelte's entries, from
  SvelteKit's plugin) went from 1.32-1.43x to 1.55-1.68x Chromium with 15-20%
  less CPU and no more memory; Vuetify, which lists none, is unchanged (t62).
  The plugin keeps `vitest`, `vitest/browser` and the packages it inlines out
  of the bundle.
- Browser mode doesn't use `@testing-library/user-event` (t189): keys go
  through `keyboard.ts`, clicks and hovers through `pointer.ts`, and the
  clipboard shortcuts, `selectOptions()` and `upload()` through `commands.ts`
  and the runtime's editing, so a project doesn't install it, and its second
  `@testing-library/dom` and aria-query (about 0.1 s of each Vuetify file's
  setup, t62) aren't loaded.
- `isolate: false` with `@native-dom/vitest/reset` stays optional (see
  "Reused workers").
- Only Vitest 5 is supported.
- Projects' own `test.browser.commands` run in Vitest's main process over a
  local socket, as Chromium mode runs them next to the provider: one copy of
  their state per run instead of per worker. base-ui-solid's `renderOnServer`
  started a Vite SSR server in each worker that used it; in the main process
  its suite took 5% less wall time (t155). Commands that act on the page need
  in-process versions registered with `registerCommands()`, which take
  precedence.

Through the package with the release layout binding, 95.2% of Vuetify's
Chromium-passing browser tests pass (1390 of 1460, on Vitest 5.1.2, main
eda6740), and 98.0% of bits-ui's (1580 of 1613, main ad002d7). On the timed file
sets native-dom is 1.20x (Vuetify, eda6740) and 1.33x (bits-ui, ad002d7) faster
than Chromium, and uses 2.3x and 1.18x less peak PSS.

## Compare command (removed)

`native-dom compare` (`@native-dom/cli`, decided 2026-11-29 in t67) ran a
project's Vitest suite under its current environment and under native-dom and
grouped the differing tests by cause. It was never published, and nothing in
the repository's harnesses used it. Removed 2026-12-01 (t183): the user prefers
that the runtime report unsupported cases itself, with errors at the point of
use, over a separate migration tool. See `docs/design/public-api.md`.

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
The `timers: "window"` user option was removed (t117, the user's decision of 2026-11-30
~15:49): Node `Timeout` objects are the only user-facing mode.

Callbacks of undici's own timers (Node's bundled copy and npm's) still get a Node
`Timeout` the window doesn't track: a closed window skips the callbacks of its timers,
which would stop undici's shared timer tick for every later window in the worker, and
happy-dom's `whenAsyncComplete()` would wait for undici's keep-alive timers.

Decided 2026-11-30 (t115, the user's answer "d" to t109's options), reversing `a6cbfb7`
(t90) and `32b379f` (t93), which made integers the default.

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

Decided 2026-11-29 (the user: "If we can make native-dom more safe to use this option,
we then can recommend it"). Vitest's `isolate: false` keeps a worker's modules and
environment from one test file to the next. Native-dom's part is
`@native-dom/vitest/reset`, a setup file that resets the window's own state after each
file: the document (keeping the `document`, `<html>`, `<head>` and `<body>` objects and the
style sheets in `<head>`), the URL and history, storage, cookies, focus, scroll and
viewport, and fake timers. It reports pending timers, frames and idle callbacks
(`NATIVE_DOM_VITEST_LEFTOVERS=1`) and leaves them, listeners, observers and globals alone:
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
Vitest settings for them. `deps.optimizer.client.enabled` is recommended outright: it
changed no result in t09's runs and cut bits-ui's run by 12–13%. Data:
`research/browser-mode/data/2026-11-29-reused-workers/` on the research branch.

Decided 2026-11-30: ship `nativeDom({ reuseWorkers: true })`, opt-in, in
`@native-dom/vitest/config`. It reuses workers but evaluates the project's modules again for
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

## happy-dom's window API

A native-dom window has no `window.happyDOM` (2026-11-29). Chromium has none,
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
(wall 290 s to 640 s against happy-dom's 387 s), so compare Ariakit timings only with runs from after
this change.

## Options

Decided 2026-11-30 (t117, the user's "Verify and queue" to the options cleanup): one
user-facing timer mode (Node `Timeout` objects; integer ids only inside browser mode), `url` and `html` as environment options, and no
A/B switches for settled features (`NATIVE_DOM_CODE_CACHE`, `NATIVE_DOM_SHARE_SHEETS`) or
compatibility switches a setup file can replace (`NATIVE_DOM_VITEST_DISABLE_MATCH_MEDIA`,
`_DISABLE_RESIZE_OBSERVER`). Removed options throw with their replacement rather than
being ignored. Kept, after checking: the Window's happy-dom `settings` object (the happy-dom
upstream comparison passes happy-dom's settings through it, and the runtime reads its
script and style sheet flags), with its `viewport`; and
`NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT`, developer-only, since the gate's `pnpm -w test`, CI's
check job and the consumer smoke test run on the default binding without layout. Not
made the default: the leftover report of reused workers, which printed a line for most files
(83-110 of VueUse's 131 and 18-19 of TanStack React Query's 24, mostly one pending
timeout), at no measurable cost. Every
option and variable: [`docs/options.md`](../options.md).

## Window named properties

A test environment's global (Vitest's, Jest's, `register`'s) is not the window,
so it gets the window's named properties from a named properties object put
between the global and its prototype (2026-11-29, t50). The object looks each
name up in the tree when it is read: the window of the first frame with that
name, otherwise the elements with that id or with that name on an HTML embed,
form, img or object element, in tree order, outside shadow trees, as Chromium
does. Bare identifiers and `"name" in window` then follow insertion by any
path, removal and renaming. Inserting an element only adds its id or name to a
set, and a lookup of a name no element has had is one set lookup. The global's
own properties shadow named ones. The `Window` object itself still gets an own
accessor per name, which stays after its last element goes (it then reads
undefined).

## Unforgeable location

Decided 2026-12-02 (v12, the user's "yes" to extending v08's choice for Vitest, recorded
in [vitest-integration.md](vitest-integration.md)): `location` is an own, non-configurable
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

## Performance targets

Set on 2026-11-28; the real-world target was restated the same day and raised
from 2x to 4x on 2026-11-29, after the turbo-dom comparison (research branch,
`data/2026-11-29-turbo-dom/`) showed a lighter DOM reaching about 4x on the
suites it runs. Measured with a release binding as `AGENTS.md` describes:

- Real-world suites: native-dom's own cost is at least 4x lower than
  happy-dom's on every suite in `benchmarks/realworld-baselines.json`. Own
  cost is Vitest's environment setup time plus the on-CPU time the library
  spends itself (samples whose nearest JavaScript frame is the library's,
  with the native code it calls, not the test callbacks it runs), summed over
  workers. Wall time is not the
  target: in these suites Vitest's module loading is 45–63% of CPU under both
  libraries, which caps the wall-time ratio near 1.2–1.35x however fast
  native-dom gets (research branch,
  `research/browser-mode/data/2026-11-28-timing-d8e3211/`). The wall-time
  budgets in `realworld-baselines.json` still guard against regressions.
  The harness measures own cost with `--own-cost`, and `bench:real:guard`
  prints each suite's gap to the target without failing on it (see
  `packages/bench/README.md`, "Own cost").
- Browser mode: native-dom with layout is at least 1.5x faster than Chromium
  on the Vuetify and bits-ui suites, timed by the interleaved method in the
  research branch's `research/browser-mode/data/*-timing/`.
