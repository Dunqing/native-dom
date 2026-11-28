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

Without the option, geometry APIs behave as they do today.

## Browser mode

The research shim on `research/browser-mode-on-native-dom` runs Vitest
browser-mode suites (`@vitest/browser` `page`, `userEvent`, commands) on
native-dom with layout on. With it, 79% of Vuetify's and 97% of bits-ui's
Chromium-passing browser tests pass in Node.

It becomes a package once the Stylo flip lands and layout's scrolling work is
in. Layout is always on there. The package keeps Chromium's input semantics:
pointer boundary-event order, clicks at the hit element, and clipboard paste.

## Default document

The Vitest and Jest environments start every test with a `<!DOCTYPE html>`
document, so `document.compatMode` is `"CSS1Compat"` and `document.doctype`
is an `html` doctype, as on the app pages tests stand in for and as in
Vitest's jsdom environment. A `new Window()` given no markup, or markup without
a doctype, is in quirks mode (`"BackCompat"`), as Chromium puts a page without
a doctype; documents created by script (`createHTMLDocument()`,
`createDocument()`, `new Document()`) are in no-quirks mode.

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
so its event waits for that. `@import` in a linked sheet doesn't load.

## Performance targets

Set on 2026-11-28; the real-world target was restated the same day. Measured with a release binding as `AGENTS.md` describes:

- Real-world suites: native-dom's own cost is at least 2x lower than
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
