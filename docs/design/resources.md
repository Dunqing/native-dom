# Style sheets and media without the network

A test environment has no network of its own and shouldn't wait on one. native-dom loads what it can read in process (`data:` URLs, local files, Node blob URLs, and in browser mode the files Vite serves) and reads style sheets synchronously, so styles don't wait on a `load` event, except for a `blob:` link's sheet (below). Images, which browser mode loads through the window's `fetch`, have their own doc ([Image loading](image-loading.md)). Scripts are never fetched, so an external `<script src>` doesn't load. The code is in `packages/runtime/src`: `html/resource-loading.ts` (linked sheets), `css/cssom.ts` (`@import`) and `html/media.ts` with `html/wave.ts` (media).

## Linked style sheets

`<link rel="stylesheet">` gets a sheet, as in Chromium: `link.sheet` exists and joins `document.styleSheets` (or its shadow tree's sheets) once the link is connected to a document with a browsing context. A change of `href`, `rel` or `type`, or removal, drops the old sheet, and `load` or `error` fires in a task. `media`, `title`, alternate sheets (which need a title and start disabled) and the `disabled` attribute behave as in Chromium.

What loads, synchronously:

- `data:` URLs.
- `file:` URLs in a `file:` document (same origin).
- In browser mode, `.css` files Vite serves on the document's origin (see [Files Vite serves](#files-vite-serves)).
- As in Chromium's no-quirks mode, a resource that isn't CSS (a `data:` URL without `text/css`, a file without a `.css` extension) is refused.

A `blob:` URL from `URL.createObjectURL` loads asynchronously, as in Chromium 158: `link.sheet` is `null` until the blob is read, then the sheet applies and `load` fires in the same task. Node's `Blob` has no synchronous read. The URL resolves when the load starts, so revoking it afterwards doesn't stop the load; a revoked or unknown URL fires `error`. In no-quirks mode a blob whose type is neither empty nor `text/css` loads as an empty sheet, as in Chromium. An `@import` of a `blob:` URL leaves its sheet empty, since imports load synchronously; Chromium loads it.

Anything else, including every other `http:` and `https:` URL, gets no sheet and fires `error`. happy-dom's `disableCSSFileLoading` turns off all loading, and `handleDisabledFileLoadingAsSuccess` fires `load` instead. There is no network fetching. Adding it would be opt-in: jsdom fetches only with `resources: "usable"`, while happy-dom fetches by default.

Known gaps: a link inside an inserted subtree (rather than inserted itself or present in the initial markup), and a change of a connected link's `href`, `rel` or `type`, load when the document's sheets are next read, so the event waits for that. Chromium starts the load at the change. Loading at the change would add `href`, `type` and `title` to the attribute change steps (`runAttributeChangeSteps`), which every `<a href>` and `<input type>` write runs.

A linked sheet whose text mentions an animation or a transition is noted before the sheet is created, as a style element's text is: a document never styled is styled then, so the sheet's changes have a style to transition from. Noted after the sheet was parsed, that style pass collected the link while its sheet was still unset, and the sheet stayed out of the cascade until the next change. Trilium's ckeditor5.css, which mentions animations, lost its rules this way.

`@import` rules in style and link element sheets are `CSSImportRule`s, and their sheets load like a link's: `data:`, `file:` and Vite-served URLs, synchronously, relative to the importing sheet's URL (a style element's is the document base URL), up to 16 levels deep. As in Chromium 158, an `@import` of a URL already on its chain of importing sheets (fragment ignored) is a cycle and doesn't load. Chromium's rule then has a `null` `styleSheet`, while native-dom's has an empty sheet, as for any import it doesn't load. Anything else leaves the imported sheet empty, and no `load` or `error` event waits on it. Constructed sheets drop or refuse `@import`, as the CSSOM requires.

## Files Vite serves

In Chromium mode Vite's dev server serves the tester page, so `import url from "pkg/style.css?url"` gives `/@fs/<path>` or a root-relative path, and `<link rel=stylesheet href={url}>` loads it. Native-dom's browser mode has no server behind its origin (`http://localhost:3000`). `nativeDomBrowser()` passes Vite's root, `publicDir` and `server.fs.allow` to the environment, which maps a URL on the document's origin to the file Vite would send (`packages/vitest/src/node/served-files.ts`): `/@fs/<absolute path>`, a file in `publicDir` (Vite's public middleware runs first), or a file under the root, refused outside `fs.allow` as Vite refuses it. Frames and opened windows share their page's mapping, so an `about:blank` or `srcdoc` frame loads the server's sheets too, including a `<link>` in its `srcdoc` markup. A query other than `?t=` or `?direct` (`?inline`, `?raw`, `?url`) gets no sheet, since Vite sends a JavaScript module for it, and so does a CSS module (`.module.css`), whose class names Vite rewrites.

Only `.css` files load, read from disk as links and `@import` read `file:` sheets. For plain CSS that is what Vite sends: its `?direct` output for ckeditor5.css was the file without its `sourceMappingURL` comment. A file Vite compiles (`.scss`, `.less`, `.styl`) fires `error`, and a project PostCSS config's plugins don't run on a linked sheet. Vite inlines a sheet's `@import` rules through its resolver; here a relative `@import` loads from its URL, while one that names a package or an alias (`@import "pkg/style.css"`) resolves against the sheet's URL, finds no file and leaves its sheet empty. Serving those would take a round trip to the main process's `transformRequest`, and link loading would stop being synchronous. Trilium's ckeditor5 package skipped 217 of its 3,324 tests on the `error` of `ckeditor5/ckeditor5.css?url` (4566ea5).

Relative `@import` URLs resolve against the importing sheet's URL. Native-core parses sheets against `about:blank`, where a relative URL has no resolved form, so it reports the URL as written (`import_href` in `stylo/sheets.rs`).

## Local PCM media

Audio and video elements can load a WAV from a Node blob URL, set directly or through an inserted `source`. The runtime reads at most 64 KiB to find the RIFF format, the data chunk and a complete first frame. For mono or stereo 8- or 16-bit integer PCM, every frame has the same size. The declared data must fit in the blob and contain a whole number of frames. That gives a duration and a seekable interval without decoding or copying the rest of the file.

As in Chromium, changing a selected child source takes effect on `load()`, while setting the element's `src` starts selection again. Each request owns its pending load and seek events. Replacing it, even from a metadata listener, prevents the old request from reporting data for the new one. This is local resource loading, not a playback clock, a network loader or Web Audio.
