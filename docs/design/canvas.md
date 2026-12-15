# Canvas

A 2D context keeps its native-dom identity and owns a private Skia drawing surface from the optional `@napi-rs/canvas` package. The runtime loads the package through Node on first use, so creating a window, a canvas element or a 2D context alone leaves the addon unloaded. Loading it costs about 30 MB of PSS, which is Skia, and starts napi-rs's default tokio runtime (4 idle threads on a 4-CPU container). Rejected: capping that runtime with `TOKIO_WORKER_THREADS=1` in native-dom's workers. Its threads used 0 CPU and about 0 MB, so there was nothing to save (9e78c72, `wip/perf-2-t629:research/t629/FINDINGS.md`). The package manager still downloads a platform binary on supported hosts. Code: `packages/runtime/src/html/canvas.ts` and `html/canvas-backend.ts`.

## Loading the backend

A worker shares the addon and its font cache across realms. Each realm owns its DOM prototypes and wraps paths, paints, image data, matrices and text metrics locally.

The public entry of `@napi-rs/canvas` scans the installed fonts on import, which is expensive even for a canvas that only fills a rectangle (882d566). For version 1.2.1 the adapter starts with the package's internal `js-binding.js` loader for paths, shapes and pixels. It loads the public entry when setting a font, measuring or drawing text, or converting a canvas to a Blob. The public entry installs the Blob wrappers on the same prototypes, so a context keeps its pixels and drawing state through the switch. The runtime leaves the process environment alone. When the public entry is already loaded, the package version differs or its internal path is unavailable, the adapter uses the public API directly.

On a backend upgrade, check overloads, pixel data, transforms, paths, paints and Blob encoding before enabling the internal loader for the new version. Exercise both import orders and a switch to text on a live context. The public entry can change how it wraps native methods between releases.

## Surfaces

Setting a canvas dimension, even to the same value, discards the bitmap, drawing state and saved states. The attribute change step covers both reflected properties and direct attribute changes. The next operation creates a surface of the new size. The context keeps the same element. Nothing registers the canvas in a worker-wide list. Discarded surfaces become collectible when their last reference goes away. The allocator may not return the memory to the OS at once.

The adapter bounds each native surface and pixel read to 65,535 per side and 67,108,864 pixels (256 MiB for RGBA8). This is a runtime resource limit. An oversized surface has no backing pixels. An oversized read throws a RangeError.

On platforms without the optional binding, drawing calls do nothing. Pixel tests require a supported platform and optional dependencies. The benchmark installer includes those dependencies and supplies the checkout's own native-core binary separately.

`CanvasRenderingContext2D` is constructible in the test environments, so canvas mocks that construct the global class work ([Test assignments to read-only members](environments.md#test-assignments-to-read-only-members)).
