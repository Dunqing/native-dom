# @native-dom/native-core

Rust native DOM storage, parsing, serialization, selector, and mutation bindings for `native-dom`.

This package is the N-API boundary used by `@native-dom/runtime`. It is not intended to expose a complete browser DOM directly to application code; it exposes compact native operations that the TypeScript runtime wraps into browser-compatible objects.

## Responsibilities

- Arena-style `DocumentStore` with generational `NodeId` values.
- Parent, child, and sibling links for DOM tree traversal.
- Element attributes, text, comments, document fragments, document types, and template content.
- HTML document and fragment parsing through `html5ever`.
- Serialization for node HTML, children HTML, and text content.
- Selector parsing, query, `matches()`, and `closest()` support for the runtime.
- Id, class, and tag indexes used by lookup and query fast paths.
- N-API class `NativeDocument` and `parseHtmlDocumentNative()`.

## Public Binding Shape

```ts
import { parseHtmlDocumentNative } from "@native-dom/native-core";

const document = parseHtmlDocumentNative("<main id='app'>Hello</main>");
const app = document.elementById(document.body(), "app");

console.log(app == null ? null : document.textContent(app));
```

Most consumers should use `@native-dom/runtime` instead of calling these bindings directly.

## Development

```sh
pnpm --filter @native-dom/native-core build:native:debug
pnpm --filter @native-dom/native-core build:native
pnpm --filter @native-dom/native-core test
pnpm --filter @native-dom/native-core typecheck
pnpm --filter @native-dom/native-core test:binding
```

Useful lower-level commands:

```sh
cargo test -p native_dom_native_core
cargo fmt --all -- --check
```

## Packaging

This package is built with `napi-rs`.

The root package ships:

- `index.js`, the generated CommonJS loader.
- `index.d.ts`, the generated TypeScript declarations.
- Optional platform packages generated under `npm/*`.

Supported prebuilt targets:

- `aarch64-apple-darwin`
- `x86_64-apple-darwin`
- `x86_64-pc-windows-msvc`
- `aarch64-pc-windows-msvc`
- `x86_64-unknown-linux-gnu`
- `x86_64-unknown-linux-musl`
- `aarch64-unknown-linux-gnu`
- `aarch64-unknown-linux-musl`

Generated platform package directories can be refreshed with:

```sh
pnpm --filter @native-dom/native-core create-npm-dirs
```

Move built artifacts into those package directories with:

```sh
pnpm --filter @native-dom/native-core artifacts
```

## Release

1. Update `packages/native-core/package.json`.
2. Commit the version change.
3. Create a git tag named `native-core-v<version>`.
4. Push the tag.

The `Native Core` GitHub Actions workflow builds all configured target binaries, runs smoke checks on representative platforms and Node versions, moves artifacts into the generated platform packages, and publishes `@native-dom/native-core` plus the optional platform packages to npm.

Publishing requires the `NPM_TOKEN` repository secret.
