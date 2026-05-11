# @native-dom/native-core

Rust native DOM storage, parsing, serialization, and query bindings for `native-dom`.

## Packaging

This package is a napi-rs package. The root package ships the CommonJS loader
and TypeScript declarations. Platform-specific `.node` binaries are published as
optional npm packages generated under `npm/*`.

Supported prebuilt targets:

- `aarch64-apple-darwin`
- `x86_64-apple-darwin`
- `x86_64-pc-windows-msvc`
- `aarch64-pc-windows-msvc`
- `x86_64-unknown-linux-gnu`
- `x86_64-unknown-linux-musl`
- `aarch64-unknown-linux-gnu`
- `aarch64-unknown-linux-musl`

## Release

Create a git tag named `native-core-v<version>` after updating
`packages/native-core/package.json`. The `Native Core` GitHub Actions workflow
builds all target binaries, moves them into the generated platform packages, and
publishes `@native-dom/native-core` plus the optional platform packages to npm.

The workflow requires the `NPM_TOKEN` repository secret.
