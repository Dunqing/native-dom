# native-dom

A native-core DOM environment for modern frontend tests.

This repository is a greenfield implementation of a happy-dom-compatible test
runtime. The project targets Node-based test environments such as Vitest and
Jest, with a Rust core for DOM storage, parsing, serialization, selector
matching, and batched mutations.

## Goals

- Provide a happy-dom-compatible runtime for frontend component tests.
- Keep browser-facing APIs in TypeScript for compatibility.
- Move parse/query/serialize and batched DOM mutations into Rust.
- Measure against real framework tests and benchmarks, not only microbenchmarks.

## Non-goals

- Full browser layout or paint.
- Full jsdom compatibility.
- Executing inline scripts from parsed HTML.
- Resource loading, iframes, canvas rendering, or a browser security model.

