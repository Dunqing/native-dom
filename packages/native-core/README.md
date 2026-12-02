# @native-dom/native-core

The Rust binding of [native-dom](https://github.com/Dunqing/native-dom): node storage,
HTML parsing, serialization, selectors, styles (Stylo) and optional layout, behind N-API.
`@native-dom/runtime` wraps these operations into the DOM.

It is internal: install it only through `@native-dom/runtime`, which loads it. Its JavaScript API carries no compatibility guarantee and can change in any release.

## Responsibilities

- Arena-style `DocumentStore` with generational `NodeId` values.
- Parent, child, and sibling links for DOM tree traversal.
- Element attributes, text, comments, document fragments, document types, and template content.
- HTML document and fragment parsing through `html5ever`.
- Serialization for node HTML, children HTML, and text content.
- Selector parsing, query, `matches()`, and `closest()` support for the runtime.
- Id, class, and tag indexes used by lookup and query fast paths.
- Styles through Stylo: the cascade, `getComputedStyle()` values, and CSSOM parsing and serialization, patched to match Chromium.
- With the `layout` feature, layout through Taffy: geometry, hit testing and scrolling.
- N-API class `NativeDocument` and `parseHtmlDocumentNative()`.

Queries share one tree. The original matcher handles common fast paths; Servo's
`selectors` crate handles explicit attribute flags and selected structural
pseudo-classes. Servo also uses the existing indexes when a key in the rightmost
compound can narrow the candidates. The runtime owns focus, form state, and the
URL fragment; it mirrors explicit overrides and the fragment's target element to
the native tree so Servo can match `:checked`, `:focus`, `:focus-visible`, and
`:target` inside selector branches.

## Binding example

```ts
import { parseHtmlDocumentNative } from "@native-dom/native-core";

const document = parseHtmlDocumentNative("<main id='app'>Hello</main>");
const app = document.elementById(document.body(), "app");

console.log(app == null ? null : document.textContent(app));
```

Use `@native-dom/runtime` instead of calling the binding directly.

## Development

See [Contributing](https://github.com/Dunqing/native-dom/blob/main/docs/contributing.md),
which also covers releases and npm trusted publishing.

```sh
pnpm --filter @native-dom/native-core build:native:debug
pnpm --filter @native-dom/native-core build:native   # release, without layout
cargo test -p native_dom_native_core --features layout
pnpm --filter @native-dom/native-core test:binding
```

Cargo features: `stylo` (default; the runtime requires it), `layout` (Taffy layout, in
published bindings), and for development only `native-profiler` (a sampling profiler)
and `alloc-counter` (counts Rust allocator calls).

## Packaging

The package is built with `napi-rs`. It ships `index.js` (the generated loader),
`index.d.ts`, and optional platform packages generated under `npm/*`, one per target:
`aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-pc-windows-msvc`,
`aarch64-pc-windows-msvc`, `x86_64-unknown-linux-gnu`, `x86_64-unknown-linux-musl`,
`aarch64-unknown-linux-gnu` and `aarch64-unknown-linux-musl`.
`pnpm --filter @native-dom/native-core create-npm-dirs` regenerates those directories and
`artifacts` moves built binaries into them.
