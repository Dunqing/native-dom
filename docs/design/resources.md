# Style sheets and media without the network

A test environment has no network of its own and shouldn't wait on one. native-dom loads what it can read in process (`data:` URLs, local files, Node blob URLs) and reads style sheets synchronously, so styles never wait on a `load` event. Images, which browser mode loads through the window's `fetch`, have their own doc ([Image loading](image-loading.md)). Scripts are never fetched, so an external `<script src>` doesn't load. The code is in `packages/runtime/src`: `html/resource-loading.ts` (linked sheets), `css/cssom.ts` (`@import`) and `html/media.ts` with `html/wave.ts` (media).

## Linked style sheets

`<link rel="stylesheet">` gets a sheet, as in Chromium: `link.sheet` exists and joins `document.styleSheets` (or its shadow tree's sheets) once the link is connected to a document with a browsing context. A change of `href`, `rel` or `type`, or removal, drops the old sheet, and `load` or `error` fires in a task. `media`, `title`, alternate sheets (which need a title and start disabled) and the `disabled` attribute behave as in Chromium.

What loads, synchronously:

- `data:` URLs.
- `file:` URLs in a `file:` document (same origin).
- As in Chromium's no-quirks mode, a resource that isn't CSS (a `data:` URL without `text/css`, a file without a `.css` extension) is refused.

Anything else, including every `http:` and `https:` URL, gets no sheet and fires `error`. happy-dom's `disableCSSFileLoading` turns off all loading, and `handleDisabledFileLoadingAsSuccess` fires `load` instead. There is no network fetching. Adding it would be opt-in: jsdom fetches only with `resources: "usable"`, while happy-dom fetches by default.

Known gap: a link inside an inserted subtree (rather than inserted itself or present in the initial markup) loads when the document's sheets are next read, so its event waits for that.

`@import` rules in style and link element sheets are `CSSImportRule`s, and their sheets load like a link's: `data:` and `file:` URLs, synchronously, relative to the importing sheet's URL (a style element's is the document base URL), up to 16 levels deep. Anything else leaves the imported sheet empty, and no `load` or `error` event waits on it. Constructed sheets drop or refuse `@import`, as the CSSOM requires.

## Local PCM media

Audio and video elements can load a WAV from a Node blob URL, set directly or through an inserted `source`. The runtime reads at most 64 KiB to find the RIFF format, the data chunk and a complete first frame. For mono or stereo 8- or 16-bit integer PCM, every frame has the same size. The declared data must fit in the blob and contain a whole number of frames. That gives a duration and a seekable interval without decoding or copying the rest of the file.

As in Chromium, changing a selected child source takes effect on `load()`, while setting the element's `src` starts selection again. Each request owns its pending load and seek events. Replacing it, even from a metadata listener, prevents the old request from reporting data for the new one. This is local resource loading, not a playback clock, a network loader or Web Audio.
