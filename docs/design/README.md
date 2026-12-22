# Design

[Benchmarks](../benchmarks.md) · [Contributing](../../CONTRIBUTING.md)

## Overview

- [Architecture](architecture.md): the packages, the JavaScript and Rust split, how a window is made and closed, and where code lives.
- [Public API](public-api.md): what each package exports and why.
- [Environments and the test global](environments.md): the default document, timers, window members on the global, test assignments, and the Jest environment.

## Test runners

- [Vitest integration](vitest-integration.md): what native-dom sets, recommends and leaves to Vitest or Node, and running files in one worker.
- [Vitest browser mode](vitest-browser-mode.md): how browser-mode tests run in Node, what replaces the browser, one action's path, API support and the private Vitest parts used.
- [Realm mode](realm-mode.md): file isolation, worker reuse, memory limits and V8 hints.
- [Browser profiles](browser-profiles.md): the `browser` option, its phases, and keeping Chromium-specific behavior labeled.

## Runtime

- [Writing fast runtime code](performance.md): hot-path rules, per-window setup, code caching, runtime load, garbage collection, the native binding and what was measured and not done.
- [Node storage and lifetime](memory.md): the native node record, the link mirror, when removed nodes are freed, pins, and native memory reported to V8.
- [Internal state](internal-state.md): the runtime reads internal state, not properties pages can shadow or replace.
- [Custom elements](custom-elements.md): reactions per operation, the definition kept on the element, candidate walks and template contents.
- [Shadow DOM](shadow-dom.md): slotchange signaled by the store, event retargeting and shadow host rules.
- [Editing, keyboard input and focus navigation](editing.md): text editing, key events, sequential focus and `Selection.modify`.
- [Dialogs and popovers](dialog-popover.md): `<dialog>`, popovers, invoker commands and the top layer.
- [Image loading](image-loading.md): what `img` and `Image` load, when, and what they keep.
- [Style sheets and media without the network](resources.md): linked style sheets, `@import` and local PCM media.
- [Canvas](canvas.md): loading the optional backend and canvas surfaces.

## Engine

- [Stylo's Servo build: gaps and workarounds](stylo-servo-gaps.md): what Stylo drops and how native-dom covers it.
- [Incremental restyle](incremental-restyle.md): restyling only what a change can affect.
- [Incremental layout](incremental-layout.md): Taffy reuses the layout of unchanged subtrees between passes.
- [Layout precision](layout-precision.md): bringing Taffy's `f32` results to Chromium's values, and what still differs.
- [HTML parser](html-parser.md): html5ever's tree kept as built, the scripting flag, form owners, declarative shadow roots, tree depth and the html5ever gaps.
- [Selector engine](selector-engine.md): Servo's parser, the indexed chains translated from it, the nesting limit and Chromium-only selector behavior.
