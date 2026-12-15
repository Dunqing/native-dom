# Canvas

A 2D context keeps its native-dom identity and owns a private Skia drawing surface from the optional `@napi-rs/canvas` package. The runtime loads the package through Node on first use, so creating a window, a canvas element or a 2D context alone leaves the addon unloaded. The package manager still downloads a platform binary on supported hosts. Code: `packages/runtime/src/html/canvas.ts` and `html/canvas-backend.ts`.

## Loading the backend

A worker shares the addon and its font cache across realms. Each realm owns its DOM prototypes and wraps paths, paints, image data, matrices and text metrics locally.

The public entry of `@napi-rs/canvas` scans the installed fonts on import. For version 1.2.1 the adapter starts with the package's internal `js-binding.js` loader for paths, shapes and pixels. It loads the public entry when setting a font, measuring or drawing text, or converting a canvas to a Blob. The public entry installs the Blob wrappers on the same prototypes, so a context keeps its pixels and drawing state through the switch. The runtime leaves the process environment alone. When the public entry is already loaded, the package version differs or its internal path is unavailable, the adapter uses the public API directly.

On a backend upgrade, check overloads, pixel data, transforms, paths, paints and Blob encoding before enabling the internal loader for the new version. Exercise both import orders and a switch to text on a live context. The public entry can change how it wraps native methods between releases.

## Surfaces

Setting a canvas dimension, even to the same value, discards the bitmap, drawing state and saved states. The attribute change step covers both reflected properties and direct attribute changes. The next operation creates a surface of the new size. The context keeps the same element. Nothing registers the canvas in a worker-wide list. Discarded surfaces become collectible when their last reference goes away, though the allocator may not return the memory to the OS at once.

The adapter bounds each native surface and pixel read to 65,535 per side and 67,108,864 pixels (256 MiB for RGBA8). This is a runtime resource limit. An oversized surface has no backing pixels. An oversized read throws a RangeError.

On platforms without the optional binding, drawing calls do nothing. Pixel tests require a supported platform and optional dependencies. The benchmark installer includes those dependencies and supplies the checkout's own native-core binary separately.

`CanvasRenderingContext2D` is constructible in the test environments, so canvas mocks that construct the global class work ([Test assignments to read-only members](environments.md#test-assignments-to-read-only-members)).
