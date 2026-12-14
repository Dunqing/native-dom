# Image loading

`img` elements and `new Image()` load their source as Chromium does, so code that waits
for `load` or `error`, reads `complete` or `naturalWidth`, or awaits `decode()` behaves as
in a browser. The code is in `packages/runtime/src/html/image-loading.ts` and
`image-size.ts`.

## Where

Only in browser mode. `@native-dom/vitest/browser` sets the runtime's internal
`imageLoadingOption` (`window-options.ts`), as it sets integer timer ids; the WPT runner
sets it too. The Node environments (`@native-dom/vitest`, `@native-dom/jest-environment`)
and a plain `new Window()` keep images inert. Nothing loads, `complete` is false,
`currentSrc` is `src`, `naturalWidth` is 0 and `decode()` resolves. For an image
without a source, happy-dom 21 and jsdom 31 report `complete` as true, as Chromium
and native-dom browser mode do. Tests written for jsdom can rely on images staying
inert. With images loading, Mantine's
Avatar test failed on React's "not wrapped in act(...)" warning for the `error` event of an
image whose URL no server answers. The same reasoning keeps layout off by default
(`defaults.md`). The switch is internal; whether to expose it as an option is open.

## What loads

- **Sources.** `data:` URLs in process; `http:`, `https:` and `blob:` through the window's
  `fetch` (the host's fetch, so a suite's mocks and dispatcher apply); `file:` URLs from
  the file system, only into a `file:` document, as Chromium allows by default. Other
  schemes, an unparsable URL and an empty `src` are errors.
- **When.** On the HTML Standard's relevant mutations: setting or removing `src`,
  `srcset` or `sizes`, and a change of the `crossorigin` or `referrerpolicy` state. The source is selected after the
  script's changes (a microtask), so `srcset` then `src` fetches once. Elements the parser
  creates (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, fragments, shadow roots) start
  after the parse when the markup contains `<img`, as do those in a window's initial
  markup. Images in a document without a
  browsing context (DOMParser, `createHTMLDocument`) or in a template's contents don't
  load, as in browsers.
- **Events.** `load` or `error` in a task after the fetch, through the host's timers, so
  fake timers don't hold them back. A closed window aborts its loads and fires nothing;
  a window reset for the next file of a reused worker aborts them and forgets its
  available images.
- **Available images.** A document remembers the sizes of the URLs it loaded (up to 512,
  URLs up to 8 KB), so a later image with the same URL is `complete` with its natural size
  at once and fires `load` in a task: the HTML Standard's list of available images, which
  Chromium's memory cache provides. Libraries' cached-image fast paths (Base UI's Avatar)
  depend on it.
- **Lazy images.** Chromium loads a `loading=lazy` image when it nears the viewport.
  Without a viewport test, a lazy image waits while it is disconnected or not rendered
  (`display: none` on it or an ancestor), and loads when a script reads it, or changes
  `loading`, after that changes; one in a hidden scroller or far below the fold loads.
- **srcset.** Parsed as the HTML Standard's "parse a srcset attribute" (invalid
  candidates are dropped). Chromium's choice for the window's `devicePixelRatio`: the smallest density
  at or above it, else the largest; `w` descriptors use the last `sizes` entry when it is
  a `px` or `vw` length, else `100vw`. The natural size is divided by the density.

Chromium-specific (`docs/design/browser-profiles.md`): an HTTP error status is an error
whatever the body; `width` and `height` without a rendered box return the attribute, else
the natural size; `decode()` rejects with `EncodingError` "The source image cannot be
decoded." and a new request rejects the old request's `decode()` calls.

## Memory

No pixels are decoded or kept. The natural size comes from the header: PNG, GIF, JPEG,
WebP, BMP, ICO, AVIF and SVG (`width`/`height` in absolute units, or one of them and the
`viewBox`; otherwise 0, the HTML Standard's value for no natural size). A fetch or file
read stops as soon as the header has arrived and cancels the rest of the body, and gives
up after 4 MB. An element's request state is created when it first loads (a prototype
default of `null` before that) and is freed with the element; a document's list is freed
when its window closes.

## Not done

- `picture` and its `source` elements are not consulted; the `img`'s own `src` and
  `srcset` are.
- Images in a cloned or imported subtree (`cloneNode`, `importNode`), and images moved
  out of a template's contents, start when a script first reads `complete`,
  `naturalWidth`, `currentSrc`, `width`, `height` or calls `decode()`, not on their own:
  finding them would cost a query on every clone.
- Adoption into another document doesn't restart a request, and images don't delay the
  window's `load` event.
- `load` fires once the header has arrived, not after the whole body: a truncated image
  loads.
