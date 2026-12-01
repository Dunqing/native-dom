# happy-dom Compatibility Checklist

Tracking target: `happy-dom@20.9.0`, pinned upstream commit
`cd6f87ff6bcf9636294272e49c8265d12d8439ec`.

Status key:

- `[x]` Covered by the selected compatibility subset.
- `[ ]` Missing, incomplete, or not yet proven against upstream tests.
- `[~]` Partially covered; more edge cases or upstream folders still need work.
- `[o]` Intentionally out of current scope.

## Deliberate Differences From happy-dom

Where happy-dom and browsers disagree on serialized output, native-dom follows
browsers. Snapshots recorded under happy-dom can need a one-time update for
these:

- [o] Attribute values escape `<` and `>` as `&lt;` and `&gt;`, per the HTML
  Standard and Chromium. happy-dom writes them as-is, so class names such
  as Tailwind's `has-[>a]:x` serialize differently.
- [o] Hex colors in color properties of inline styles (`color`,
  `background-color`, the border and outline colors, `fill`, `stroke`, and
  others) serialize as `rgb()` or `rgba()`, as in Chromium and jsdom.
  happy-dom keeps them as written. Values containing `var()` or `env()`,
  named colors, and shorthands such as `box-shadow` are unchanged.
- [o] DOM errors are the platform's DOMException with the standard name and
  code, as in Chromium: inserting a node into its own descendant throws
  HierarchyRequestError, an invalid processing instruction or element name
  InvalidCharacterError, and stepping an input that does not step
  InvalidStateError. happy-dom names some of them Error or DOMException.
- [o] Only elements and text nodes are slottables, as in the DOM Standard
  and Chromium: a slot's `assignedNodes()` never includes comments, which
  happy-dom assigns too. Events from slotted nodes pass through their slot
  and the shadow root, and `composedPath()` hides closed shadow trees from
  listeners outside them.
- [o] Computed colors from `getComputedStyle()` serialize as `rgb()` or
  `rgba()`, as in Chromium and jsdom: named and hex colors, `rgb()`,
  `hsl()`, `transparent` (`rgba(0, 0, 0, 0)`) and `currentcolor` resolve in
  color properties and in the color part of `border` and `outline`
  shorthands.
  Inline styles keep named colors as written, as Chromium does. happy-dom
  returns computed colors as written, so `color: blue` reads back as
  `blue` rather than `rgb(0, 0, 255)`. `color-mix()`, `oklch()` and other
  color spaces are left as written.
- [o] `Element.prototype.toString()` and `ShadowRoot.prototype.toString()`
  return `[object HTMLDivElement]`, `[object ShadowRoot]`, and so on, as in
  browsers and jsdom; happy-dom returns `outerHTML` and `innerHTML`.
  Elements without an interface of their own report `HTMLElement`, or
  `HTMLUnknownElement` for names HTML does not define, matching Chromium
  for every HTML tag name. Upstream `Element.test.ts` "toString() Returns
  the same as outerHTML." and `ShadowRoot.test.ts` "toString() Returns the
  innerHTML of the shadow root." fail on purpose.
- [o] `focus()` on an element that is not a focusable area, such as a `<div>`
  or `<span>` without `tabindex`, does nothing, as in browsers and jsdom;
  happy-dom focuses it. 14 upstream focus and `:focus` tests that focus such
  elements fail on purpose.
- [o] `attachShadow()` reads the standard `delegatesFocus` option and
  delegates focus from the host. happy-dom reads a misspelled
  `delegateFocus`, which its upstream fixture passes.
- [o] Selectors close an unterminated string, bracket, or parenthesis at the
  end of input, as CSS Syntax and Chromium do, so `button:not([type]`
  matches instead of throwing.
- [o] `DataTransferItemList.add()` throws `NotSupportedError` for a second
  string item of the same type, per the HTML Standard and Chromium.
- [o] The `outline` shorthand in inline styles serializes as Chromium does:
  `outline: none` stays `outline: none` in place, values reorder to color,
  style, width without `initial` parts (`1px solid red` becomes
  `red solid 1px`), and the three longhands recombine into the shorthand
  once all are set. Its longhands read `initial` where the shorthand leaves
  them out. happy-dom writes `outline: none` as `outline-color: none;
  outline-style: none; outline-width: initial;` at the end.

## Current Baseline

- [x] Selected compatibility subset passes through
      `packages/bench/src/happy-dom-compat-subset.test.ts`.
- [x] Basic runtime tests, bench tests, and compatibility manifest tests pass.
- [x] Real-world harness currently passes all tracked suites: Chakra React,
      TanStack React Query, TanStack Solid Query, Nuxt UI, Grid Layout Plus, Svelte
      runtime-browser, TanStack Lit Query, and TanStack Query Core.
- [x] Last extended real-world report on 2026-05-13:
      Chakra React 2.97s, TanStack React Query 5.58s, TanStack Solid Query
      1.72s, Nuxt UI 10.08s, Grid Layout Plus 1.37s, Svelte runtime-browser
      4.31s, TanStack Lit Query 1.61s, and TanStack Query Core 2.99s.
- [x] Full upstream happy-dom target folders run through
      `scripts/happy-dom-upstream-compat.mjs`.
- [x] Non-default upstream folders are now tracked in
      `tests/compat/happy-dom/manifest.json` with explicit `pass`,
      `expected-fail`, `out-of-scope`, or `not-yet-run` status. The default
      upstream runner remains limited to the green target folders until each
      additional area has a classified report.
- [x] Last default target-folder upstream report (2026-11-27):
      211 files, 5,463 tests, 5,408 passing, 31 expected failures,
      24 out-of-scope, and 0 unexpected failures. Each expected failure is
      listed in `manifest.json`: 45 under `deliberateDifferences`, where
      native-dom follows browsers, and 4 under `knownGaps`. 19 of the
      deliberate differences, computed-color tests whose names mention
      a browser, preload or script, count as out-of-scope in the report.
- [x] Upstream `nodes` folder runs fully:
      167 files, 4,020 tests, 3,994 passing, 20 expected failures,
      and 6 out-of-scope.
- [x] Upstream `html-parser` folder is green for in-scope tests:
      2 files, 94 tests, 94 passing, 0 expected failures, and 0
      out-of-scope.
- [x] Upstream `html-serializer` folder now passes completely:
      1 file, 18 tests, 18 passing, 0 expected failures, and 0
      out-of-scope.
- [x] Upstream `query-selector` folder now passes completely:
      2 files, 157 tests, 157 passing, 0 expected failures, and 0
      out-of-scope.
- [x] Upstream `event` folder now passes completely:
      9 files, 76 tests, 76 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `dom` folder now passes completely:
      8 files, 259 tests, 259 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `mutation-observer` folder now passes completely:
      1 file, 14 tests, 14 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `window` folder runs fully:
      4 files, 449 tests, 430 passing, 1 expected failure, and 18
      out-of-scope (17 of them computed-color differences).
- [x] Upstream `range` folder now passes completely:
      1 file, 34 tests, 34 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `selection` folder now passes completely:
      1 file, 82 tests, 82 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `tree-walker` folder now passes completely:
      2 files, 25 tests, 25 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `validity-state` folder now passes completely:
      1 file, 23 tests, 23 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `storage` folder now passes completely:
      1 file, 14 tests, 14 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `fetch` and `xml-http-request` folders
      are classified for test-environment-safe behavior: fetch is 57/341 pass
      with 284 out-of-scope, and XMLHttpRequest is 4/55 pass with 51
      out-of-scope.
- [x] Upstream `file`, `screen`, and `intersection-observer` folders now pass
      completely; upstream `navigator` is classified at 24/26 passing with 2
      out-of-scope tests and 0 expected failures.
- [x] Upstream `form-data` folder now passes completely:
      1 file, 17 tests, 17 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `url` folder now passes completely:
      1 file, 3 tests, 3 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `dom-parser` folder now passes completely:
      1 file, 10 tests, 10 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `xml-serializer` folder now passes completely:
      1 file, 19 tests, 19 passing, 0 expected failures, and 0 out-of-scope.
- [x] Every upstream folder tracked in
      `tests/compat/happy-dom/manifest.json` now has an explicit classified
      status; no tracked folder remains `not-yet-run`.
- [x] No tracked upstream folder remains classified as `expected-fail`.
- [x] Upstream `javascript` folder now passes completely:
      1 file, 4 tests, 4 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `clipboard` folder now passes completely:
      1 file, 8 tests, 8 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `console` folder now passes completely:
      2 files, 48 tests, 48 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `dom-implementation` folder now passes completely:
      1 file, 3 tests, 3 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `cookie` folder now passes completely:
      2 files, 15 tests, 15 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `location` folder now passes completely:
      1 file, 25 tests, 25 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `utilities` folder now passes completely:
      1 file, 12 tests, 12 passing, 0 expected failures, and 0 out-of-scope.
- [x] Upstream `history` folder now passes completely:
      2 files, 19 tests, 19 passing, 0 expected failures, and 0 out-of-scope.
- [x] Runtime refactor checkpoint: `packages/runtime/src/index.ts` has been
      reduced from its earlier monolith after BrowserWindow shim-noise
      reduction, Window global compatibility, document-element-backed window
      scrolling, browser-compatible base64, media query, constructor, navigator,
      popup, location, fetch, JavaScript URL, postMessage, computed style, and
      navigation helper work, with runtime typecheck, runtime tests, and the
      full selected upstream compatibility suite passing.

## Highest Priority Gaps

- [x] Preserve parser-created `<template>` contents in `template.content`.
- [x] Run and classify full upstream `nodes` tests.
- [x] Run and classify full upstream `dom` tests.
- [x] Run and classify full upstream `html-parser` tests.
- [x] Run and classify full upstream `html-serializer` tests.
- [x] Run and classify full upstream `query-selector` tests.
- [x] Expand compatibility runner so upstream imports can be aliased to
      `@native-dom/runtime` with expected-failure reporting.
- [x] Reduce runner/shim noise so selected upstream failures point at runtime
      APIs more often than happy-dom internals; DOM geometry/matrix, HTML input
      value utilities, HTMLSerializer, window setup, virtual console, BrowserWindow
      realm, timer, navigation, and computed style shim noise are covered.
- [x] Accept happy-dom-style `new Window({ ...options })` constructor inputs so
      upstream failures do not collapse into parser string-conversion errors.
- [x] Fix MutationObserver microtask ordering/batching against the upstream
      `mutation-observer` folder.
- [x] Improve selector pseudo-class parity: bare child-position pseudos,
      type-position pseudos, `:checked`, `:disabled`, selector coercion, and
      `CSS.escape()` are covered; escaped attribute names, CSS hex escapes,
      `[attr|=value]`, grouped/chained `:not()`, and bracketed attribute values are
      covered; `:scope`, `:root`, `:is`, and `:where` have basic native support;
      runtime-filtered `:checked`, `:focus`, `:focus-visible`, `:target`, and
      no-match pseudo-elements are covered; relative `:has(+...)` and `:has(~...)`
      are covered; `:nth-child(... of selector)`, `:nth-last-child(...)`, and
      `:nth-last-of-type(...)` are covered; parser-created SVG wrappers, XML
      selector case, case-insensitive attribute flags, and happy-dom selector error
      quirks are covered by the upstream query-selector folder.
- [x] Fix remaining selected frontend-test-impact batches: upstream
      `HTMLSelectElement`,
      `HTMLTextAreaElement`, `HTMLButtonElement`, `HTMLLabelElement`,
      `HTMLDetailsElement`, `HTMLImageElement`, `Text`, and input value utility
      files now pass; live form collections, Range/Selection/TreeWalker selected
      tests, and CSS/style basics needed by the selected suite now pass.
- [x] Run and classify the standalone upstream `range`, `selection`, and
      `tree-walker` folders; all three now pass completely.
- [x] Run and classify the standalone upstream `css`, `match-media`, and
      `validity-state` folders: all now pass completely.
      CSS covers 20 files and 445 tests, including CSS/CSSUnitValue,
      CSSStyleSheet, CSSStyleDeclaration shorthand/property-order behavior,
      computed-style internals, Typed OM map basics, value parser basics, common
      CSS rule APIs, MediaList, keyframes, and CSS parser basics.
- [x] Run and classify the standalone upstream `custom-element` folder:
      1 file, 27 tests, 27 passing, 0 expected failures, and 0 out-of-scope.
- [x] Run and classify the standalone upstream `fetch`, `xml-http-request`,
      `cookie`, `storage`, and `location` folders for test-environment-safe
      behavior.
- [o] Keep upstream `browser`, `module`, and `web-socket` folders outside the
  default MVP gate unless the project scope expands to a browser/page
  abstraction.

## DOM Core

- [x] Basic `Window`, `Document`, `Node`, `Element`, `HTMLElement`, `Text`,
      `Comment`, and `DocumentFragment`.
- [x] `CharacterData` is exposed as the shared base class for `Text`,
      `Comment`, and `ProcessingInstruction`.
- [x] Wrapper identity cache for native nodes.
- [x] Common traversal: `firstChild`, `lastChild`, siblings, children,
      `childNodes`, `children`.
- [x] Child mutation: `appendChild`, `insertBefore`, `removeChild`,
      `replaceChild`, `replaceChildren`.
- [x] `cloneNode`, `importNode`, `normalize`, `compareDocumentPosition`,
      `isSameNode`, `isEqualNode`.
- [x] Cross-document behavior covers `importNode`, explicit `adoptNode`, and
      implicit adoption during insertion.
- [x] `adoptNode` preserves source wrapper identity across documents, including
      descendant nodes and template contents.
- [x] `NodeIterator` basics and upstream folder parity are covered by the
      standalone upstream `tree-walker` folder.
- [x] `TreeWalker` basics, filter pruning, parent/child/sibling traversal, and
      `Document` roots pass the standalone upstream `tree-walker` folder.
- [x] `Range` boundary comparison, multi-node clone/delete/extract, insertion,
      point checks, and geometry stubs pass the standalone upstream `range`
      folder.
- [x] `Selection` directional APIs, aliases, `selectionchange`, range removal,
      deletion, and base/extent behavior pass the standalone upstream
      `selection` folder.

## Parsing And Serialization

- [x] Common HTML document and fragment parsing.
- [x] `innerHTML`, `outerHTML`, `textContent`, `DOMParser`, `XMLSerializer`
      basics.
- [x] Standalone upstream `dom-parser` folder passes, including SVG parsing,
      XML default-view behavior, and XML declaration/doctype serialization.
- [x] Native direct `html5ever` sink writes into `DocumentStore`.
- [x] Parser-created `<template>` content.
- [x] Doctype node preservation and document type API.
- [x] Full upstream `html-serializer` folder passes.
- [x] Full upstream `html-parser` folder passes.
- [x] Processing instruction comments in HTML parser mode.
- [~] Broader XML/SVG/MathML parsing and serialization edge cases beyond the
  selected upstream folder; MathML `annotation-xml` HTML integration points are
  covered for parser-created subtrees.
- [x] Standalone upstream `xml-serializer` folder passes, including HTML void
      element XML serialization, inherited XML default namespaces, templates,
      custom processing instructions, and raw script/style text.
- [x] Standalone upstream `xml-parser` folder now passes completely:
      1 file, 44 tests, 44 passing, 0 expected failures, and 0 out-of-scope.
- [x] Full upstream `html-parser` folder passes, including malformed HTML edge
      cases covered by happy-dom.

## Selectors

- [x] Fast paths for id, class, tag, and selected attribute queries.
- [x] Selector groups, descendants, child combinator, adjacent/general sibling
      combinators.
- [x] Compound tag/id/class/attribute selectors.
- [x] Attribute operators: exact, includes, dash-match, prefix, suffix,
      substring.
- [x] Common framework-generated selector pseudos: `:not(...)`,
      `:nth-child()`, `:first-child`, and `:last-child`.
- [x] Advanced nth variants: `:nth-child(... of selector)`,
      `:nth-last-child(...)`, and `:nth-last-of-type(...)`.
- [x] Grouped and chained `:not(...)` support for simple selectors.
- [x] Unsupported pseudo selectors are rejected where happy-dom expects errors.
- [x] Broader pseudo-class support needed by happy-dom query-selector parity is
      covered by the standalone upstream `query-selector` folder: 2 files, 157
      tests.
- [x] Basic `:scope`, `:root`, `:is()`, and `:where()` support.
- [x] Runtime-filtered `:checked`, `:focus`, `:focus-visible`, and `:target`
      support.
- [x] Pseudo-element selectors such as `::before`, `::after`, and
      `::-webkit-inner-spin-button` return no matches.
- [x] Full upstream selector test classification.

## Events

- [x] Basic `EventTarget`, capture/target/bubble phases.
- [x] Listener object support, `once`, `preventDefault`,
      `stopImmediatePropagation`.
- [x] `Event`, `CustomEvent`, `UIEvent`, `MouseEvent`, `KeyboardEvent`,
      `InputEvent`, `FocusEvent`, `SubmitEvent`, `PopStateEvent`.
- [x] Legacy event state basics: `cancelBubble`, `initEvent()` flag reset,
      `attachEvent`/`detachEvent`, and base `EventTarget` `on*` filtering.
- [x] Additional event constructors cover `BeforeUnloadEvent`, `BlobEvent`,
      `PageTransitionEvent`, `StorageEvent`, `BeforeInputEvent`,
      `MutationEvent`, `TextEvent`, `TimeEvent`, `TrackEvent`, and
      `WebGLContextEvent`.
- [x] Happy-dom-compatible non-implemented event aliases cover legacy
      audio/device/RTC/SVG/payment/fetch event constructor names by exposing
      them as `Event`.
- [x] `composedPath()` covers light DOM and Shadow DOM host-crossing behavior.
- [x] Shadow DOM event target retargeting is covered for composed events across
      single and nested shadow boundaries.
- [x] Pointer events.
- [x] Touch events.
- [x] Clipboard events.
- [~] Drag/data transfer string/file item behavior and happy-dom-compatible
  `setDragImage()` placeholder behavior pass; file payloads are exposed through
  both `files` and the `"Files"` type entry, and `dropEffect` and
  `effectAllowed` reject unsupported values; item lookup, duplicate string-type
  rejection, and out-of-range removal semantics are covered. Full drag/drop
  behavior remains a placeholder.
- [x] Full upstream happy-dom `event` folder passes.

## MutationObserver And Observers

- [x] Basic `MutationObserver` childList, attributes, characterData records.
- [x] Option normalization and sibling metadata basics.
- [x] `MutationRecord` is exposed on `Window`, `@native-dom/runtime/register`, and
      `@native-dom/vitest` globals.
- [x] Upstream happy-dom `mutation-observer` folder passes completely.
- [x] Full microtask ordering, batching, and close-time cleanup are covered by
      the selected upstream folder.
- [~] `ResizeObserver` has observe/unobserve/disconnect/takeRecords behavior,
  box option validation, coalesced records for size-affecting attribute/style
  changes, virtual content/border/device-pixel box sizes, and observed-box
  change detection.
- [x] `IntersectionObserver` validates callback, target, root, root margin, and
      threshold inputs, normalizes root margins, queues virtual initial records
      for observed targets, and passes the standalone upstream
      `intersection-observer` folder.
- [x] Full upstream `mutation-observer` folder classification.
- [x] Standalone upstream `intersection-observer` folder classification.
- [ ] Full observer edge-case parity with happy-dom.

## Forms

- [x] Basic input, textarea, select, option, button, labels, and form ownership.
- [x] `form.elements`, `FormData`, submit/reset events.
- [x] Standalone upstream `form-data` folder passes, including file inputs,
      Blob/File append behavior, and explicit submitters.
- [x] Checkbox/radio `value` defaults to `"on"` when no value has been set.
- [x] Upstream `HTMLSelectElement`, `HTMLTextAreaElement`, `HTMLButtonElement`,
      and `HTMLLabelElement` compatibility files pass.
- [x] Input value sanitization, selection ranges, value-as-number/date,
      reflected submitter attributes, and file-list basics pass the standalone
      upstream `html-input-element` folder: 4 files, 407 tests.
- [x] Basic constraint validation: `validity`, `validationMessage`,
      `checkValidity`, `reportValidity`, `setCustomValidity`, `willValidate`.
- [x] Standalone upstream `validity-state` folder passes, including `badInput`,
      `stepMismatch`, URL type mismatch, and number/range min/max behavior.
- [x] File input has a mutable `FileList` stub and fake-path value behavior;
      standalone upstream `file` now passes completely.
- [x] Full upstream `HTMLInputElement` compatibility passes.
- [x] Live `form.elements` exposes `RadioNodeList` for duplicate named controls,
      named-property descriptors, dynamic form-associated custom element names,
      and passes the standalone upstream `html-form-element` folder: 59 tests.
- [x] Advanced select/multiple/option edge cases pass the standalone upstream
      `html-select-element`, `html-option-element`, and `html-opt-group-element`
      folders: 4 files, 95 tests, including selected collections, option
      insertion/removal, and `HTMLSelectElement.length` resizing.
- [x] Form-associated custom elements are covered: `attachInternals()`,
      `ElementInternals.form`, custom validity, `setFormValue()`,
      `form.elements`, `FormData` integration, `CustomStateSet`, string-valued
      ARIA/role reflection, and element-reference AOM reflection properties.

## CSS And Style

- [x] Inline `style` attribute sync through `CSSStyleDeclaration`.
- [x] Basic `getComputedStyle()` default display and inherited visibility.
- [x] Common style property normalization needed by selected upstream tests,
      including common shorthand fallbacks and font/background/border basics.
- [x] Basic `CSSStyleSheet`, style rules, `document.styleSheets`, and
      `document.adoptedStyleSheets`.
- [x] Selector-based computed style cascade needed by selected upstream tests,
      including specificity, inheritance, CSS variables, `!important`,
      shadow/adopted stylesheets, `:host`, `:host-context`, and `@scope`.
- [x] Computed style selector matching now skips pseudo-elements and impossible
      rightmost compounds before calling full `matches()`, which keeps
      accessibility-heavy Nuxt UI tests from spending seconds on irrelevant
      stylesheet selectors.
- [x] Computed style resolution is cached by document/CSS mutation version, so
      repeated `getComputedStyle()` property reads do not re-run ancestor and
      selector walks in stable DOM states.
- [x] Media query evaluation covers viewport width, height, orientation,
      selected device preferences, range syntax, aspect-ratio queries, and
      selected `@media` style application.
- [x] Standalone upstream CSS folder now passes completely:
      20 files, 445 tests, 445 passing, 0 expected failures, and 0
      out-of-scope.
- [x] CSS Typed OM surface includes `CSSUnitValue`, `CSSKeywordValue`,
      `CSSStyleValue`, `StylePropertyMap`, `StylePropertyMapReadOnly`, and
      `CSS` unit factory helpers.
- [x] CSS rule constructor surface includes grouping/condition rules,
      supports/container/font-face/keyframes rules, and scope rule globals.
- [x] `MediaList` is exposed for `CSSMediaRule.media`, including `mediaText`,
      `item()`, `appendMedium()`, and `deleteMedium()` basics.
- [x] `CSSStyleDeclaration` exposes happy-dom-compatible named property
      accessors on its prototype, including priority tracking through
      `setProperty()` and `getPropertyPriority()`.
- [~] Layout-dependent CSS values remain virtual, but geometry stubs now use
  resolved computed `left`/`top`/`width`/`height` values from stylesheets
  and inline styles.
- [o] Full browser layout/paint.

## Window And Browser APIs

- [x] Basic `window`, `self`, `top`, `parent`, `location`, `navigator`,
      `screen`, storage, timers, animation frames.
- [x] Window global aliases include `globalThis`, `global`, `GLOBAL`, and
      `root` compatibility slots.
- [x] `Window` exposes common ECMAScript globals, typed-array constructors,
      host-backed messaging constructors, `frames`, focus/blur no-ops, window
      event handler properties, and happy-dom-compatible element constructor
      aliases used by test environments.
- [x] `history` basics exist.
- [x] `matchMedia`/media query list basics, viewport/device media features,
      normalized media text, and viewport-change events.
- [x] Standalone upstream `match-media` folder passes completely:
      1 file, 28 tests, 28 passing, 0 expected failures, and 0 out-of-scope.
- [x] `localStorage` and `sessionStorage` are in-memory, proxy-backed, and pass
      the standalone upstream `storage` folder.
- [~] Basic host-backed `fetch`/Fetch API globals, including `AbortSignal` and
  window-location relative URL resolution; the standalone upstream `fetch`
  folder is classified at 57/341 pass with the remaining 284 tests out of
  scope for virtual-server/resource-loading/browser-network behavior.
- [x] Standalone upstream `clipboard` folder passes, including `ClipboardItem`,
      read/write text, and permission-denied behavior.
- [x] Standalone upstream `permissions` folder passes, including permission-name
      validation, granted default status, and cached status identity.
- [x] Standalone upstream `console` folder passes, including
      `VirtualConsole`, `VirtualConsolePrinter`, grouped output, log-level
      filtering, counters, timers, traces, and printer events.
- [x] Standalone upstream `screen` folder passes, including `Screen` as an
      `EventTarget`, `ScreenDetails`, `ScreenDetailed`, and `getScreenDetails()`.
- [x] Standalone upstream `navigator` folder is classified at 24/26 passing
      with 2 out-of-scope tests, including public `sendBeacon()` coverage.
- [x] `navigator.plugins` and `navigator.mimeTypes` expose empty
      happy-dom-compatible `PluginArray`/`MimeTypeArray` instances, with
      `Plugin` and `MimeType` constructors available on `window`.
- [x] `Navigator` exposes happy-dom-compatible metadata, clipboard,
      permissions, plugin, mime type, and status members on its prototype.
- [x] `OverconstrainedError` is exposed as the happy-dom-compatible `Event`
      alias used by media constraint tests.
- [x] `window.scroll()`, `scrollTo()`, and `scrollBy()` delegate to the document
      element and expose live `scrollX`, `scrollY`, `pageXOffset`, and
      `pageYOffset` offsets.
- [o] `WebSocket`.
- [~] `XMLHttpRequest` has a fetch-backed basic implementation covering
  `open()`, request headers, `send()`, response headers, text/json/blob/
  arraybuffer/document response types, `ProgressEvent` download and basic
  upload progress dispatch with byte counts, `ProgressEvent`
  loadstart/load/loadend terminal events, `responseXML`, abort, timeout, and
  load/error events; `XMLHttpRequestEventTarget` is exposed as the shared
  event base for requests and uploads; full
  sync-request/browser-network parity is still out of scope. The
  standalone upstream folder is classified at 4/55 pass with 51 out-of-scope
  tests.
- [x] `URL.createObjectURL`/blob URL lifecycle.
- [x] Standalone upstream `url` folder passes, including window-context invalid
      URL errors and object URL creation.
- [x] Basic `FileReader` constructor/read scheduling.
- [x] Detached `window.happyDOM` helpers cover settings, virtual console,
      viewport/window sizing, URL changes, abort/cancel aliases, and
      `waitUntilComplete()` async task accounting for tracked timer and
      promise-backed custom element work.
- [x] Upstream `Window.test.ts` now passes completely through the compatibility
      runner, including detached `window.open()` target behavior and fetched
      child/iframe `happyDOM` hiding.
- [x] Upstream `BrowserWindow.test.ts` now passes completely through the
      compatibility runner, including BrowserWindow VM realm behavior,
      attached `window.happyDOM` hiding, timer/error scheduling, main-frame
      navigation replacement, `window.open()` preservation, and computed style
      cascade behavior.
- [x] Basic connected inline script evaluation is covered when
      `enableJavaScriptEvaluation` is enabled; external script loading and
      module graph semantics remain in the compatibility shim/browser scope.
- [x] Standalone upstream `javascript` folder passes through a compatibility
      shim for happy-dom's internal `JavaScriptCompiler` dynamic-import
      rewriting behavior.
- [x] Standalone upstream `cookie` folder passes, including happy-dom internal
      cookie container, string utility, URL matching, secure prefix, host prefix,
      expiry, and httpOnly filtering behavior.
- [x] Standalone upstream `history` folder passes, including frame-backed
      navigation history, pushed/replaced states, scroll restoration, popstate,
      and the internal `HistoryItemList` helper.
- [x] Standalone upstream `location` folder passes, including hash changes,
      frame-backed navigation setters, `assign()`, `replace()`, `reload()`, URL
      object assignment, and rejected navigation reporting.
- [~] happy-dom `Browser`/page abstraction is covered only where the selected
  upstream `window` folder exercises it through the compatibility runner.
- [o] Real navigation/security model.

## Elements

- [x] Core `HTMLElement`, `HTMLInputElement`, `HTMLSelectElement`,
      `HTMLTextAreaElement`, `HTMLButtonElement`, `HTMLFormElement`,
      `HTMLTemplateElement`.
- [x] `HTMLBodyElement` exposes happy-dom-compatible body/window event handler
      properties on its dedicated prototype.
- [x] Upstream `HTMLDetailsElement` and `HTMLImageElement` compatibility files
      pass, including a dedicated `HTMLDetailsElement` constructor/prototype.
- [x] `HTMLDialogElement` exposes its dedicated dialog API prototype surface for
      open state, return value, show/close methods, and close/cancel handlers.
- [x] `HTMLAnchorElement`/`HTMLAreaElement` expose happy-dom-compatible
      hyperlink API members on their dedicated prototypes, including anchor
      `text`.
- [x] Element-specific event handler properties are exposed on dedicated
      prototypes for iframe/link/script load/error, slotchange, and track
      cuechange; iframe `referrerPolicy` and `tabIndex` are also exposed on
      its dedicated prototype.
- [x] Small dedicated element prototype members cover `HTMLMapElement.name`,
      `HTMLOListElement.type`, and meter/progress `labels`.
- [x] Form-control APIs are exposed on dedicated prototypes for button,
      fieldset, form, input, object, option, output, select, and textarea,
      including textarea `textLength` and option `index`.
- [~] `HTMLCanvasElement` has happy-dom-compatible stub APIs with normalized
  dimensions, empty typed blobs, `OffscreenCanvas`/`ImageBitmap` transfer
  basics, media capture tracks, and no-op 2D drawing contexts with
  `ImageData`, `TextMetrics`, gradients, patterns, and canvas/WebGL context
  event handler properties.
- [x] Upstream `HTMLIFrameElement` compatibility file passes.
- [x] Basic table element APIs pass the standalone upstream table element
      folders: 5 files, 111 tests.
- [x] Basic image element APIs pass the standalone upstream `html-image-element`
      folder: 35 tests.
- [x] Basic script/link/style element behavior covered by upstream nodes tests.
- [x] Full upstream `nodes` per-element compatibility passes.
- [x] Standalone upstream `svg` folder now passes completely:
      26 files, 468 tests, 468 passing, 0 expected failures, and 0
      out-of-scope.
- [x] Common SVG element constructor globals are exposed as aliases to the
      virtual SVG element implementation for happy-dom/window-surface parity.

## Custom Elements And Shadow DOM

- [x] Basic `customElements` registry.
- [x] Custom element constructor behavior for `document.createElement()`.
- [x] Basic lifecycle callbacks, including reparenting between connected and
      detached parents.
- [x] Standalone upstream `custom-element` folder passes completely.
- [x] Customized built-in elements are covered for
      `document.createElement(localName, { is })`, parser-created connected
      elements upgraded by `define()`, and detached subtrees upgraded by
      `customElements.upgrade(root)`.
- [x] Basic `attachShadow`.
- [x] Basic `ShadowRoot`, including upstream `shadow-root` folder parity.
- [x] Slotting and synchronous `slotchange` behavior covered by upstream nodes
      tests.
- [~] Shadow-aware selectors remain partial; computed shadow stylesheet
  matching covers `:host`, `:host(...)` descendant/direct-child selectors,
  `:host(...) > direct-child descendant` selectors, and
  `:host-context(...)`, event target retargeting is covered for composed
  events across shadow boundaries, and `getInnerHTML()`/`getHTML()` can
  serialize eligible shadow roots. `ShadowRoot` exposes happy-dom-compatible
  prototype members for host/mode/options, `innerHTML`, and `onslotchange`.

## Integration And Performance

- [x] React Testing Library smoke.
- [~] Real-world repo harness exists for selected repos.
- [x] Broader real-world suites across React, Vue, Solid, Svelte, and non-UI
      packages.
- [x] Full tracked real-world catalog passes with native-dom as of
      2026-05-13: 22 Chakra files, 22 TanStack React Query files, 13 TanStack
      Solid Query files, 117 Nuxt UI files, 2 Grid Layout Plus files, 1 Svelte
      runtime-browser file, 9 TanStack Lit Query files, and TanStack Query Core.
- [x] Real-world harness can compare native-dom and happy-dom with
      `--compare`/`--dom=native-dom,happy-dom`, and can emit native runtime
      hot-path profiles with `--runtime-profile`.
- [x] Vitest environment supports the current Vitest API and a legacy
      `transformMode` entry for Vitest 2 real-world suites.
- [x] Microbenchmarks against happy-dom and jsdom; benchmark scripts rebuild the
      native-core release binary before running so debug NAPI builds do not skew
      comparisons.
- [x] Current release microbench is faster than happy-dom on parse/serialize,
      repeated `innerHTML`, selector paths, append paths, `textContent`,
      delegated events, and React table render.
- [x] Track benchmark history in a stable artifact to catch regressions.
- [x] Real-world performance budgets exist for Nuxt UI, Grid Layout Plus, and
      TanStack React Query through `pnpm bench:real:guard`.

## Runtime Maintainability

- [x] Split runtime support code out of `packages/runtime/src/index.ts` into
      focused helper modules for attributes, character data, clone state,
      custom element lifecycle, document node import/adoption, element names and
      symbols, form data, forms, HTML constants/helpers/interaction/state,
      media helpers/primitives, pending element init, pointer capture,
      rendering, select options, slot assignment/change tracking, table helpers,
      title text, URL element helpers, window options, and wrapper factories.
- [x] Kept each refactor-only slice behavior-preserving with runtime typecheck,
      runtime unit tests, and upstream happy-dom `nodes` compatibility checks.
- [~] Remaining maintainability work is the large class boundary split:
  `Window`, `Node`, `Document`, `Element`, `HTMLElement`, concrete
  `HTML*Element` groups, `DocumentFragment`, and `ShadowRoot` still live in
  `packages/runtime/src/index.ts`.

## Release And Packaging

- [x] napi-rs platform package skeletons for macOS, Windows, and Linux targets.
- [x] GitHub Actions workflow for native-core build/smoke/publish.
- [x] Package dry-run validation in CI.
- [x] First real tagged release through `native-core-v*`: `native-core-v0.0.5`
      published successfully.
- [x] First JS package tagged release after the native-core dependency update:
      `packages-v0.0.7` published successfully.
- [x] Unified future release flow exists through `pnpm release`, creating
      matching `native-core-v<version>` and `packages-v<version>` tags from one
      release commit.
- [~] Published-package smoke passes for `@native-dom/native-core@0.0.5` with
  JS packages `0.0.7` on local macOS and GitHub Actions Linux; published
  optional dependency install verification across every target platform is
  still incomplete.
