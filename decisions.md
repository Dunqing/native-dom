# Decisions for perf-2

Standing decisions live in native-dom's docs/design/ (defaults.md, stylo-servo-gaps.md, browser-profiles.md): follow Chromium, Stylo is the only style engine, layout is opt-in, and the browser-mode shim becomes a package later.

- 2026-11-28, performance targets (docs/design/defaults.md): the user raised them to "at least 2x faster than happydom and 1.5x faster than browser". After the profiles showed Vitest's module loading caps wall time, the user chose: "Measure native-dom's own cost instead of 2x".
- 2026-11-28, next batch: the coordinator proposed (1) bundle or trim the runtime import, (2) an allocation profile to cut GC, (3) stop ResizeObserver re-reading layout after every mutation, (4) a fresh whole-suite profile and a three-way WPT rerun. The user replied "Agree", then asked "Why not start more tasks?". Item 3 is widened to incremental relayout after the read-cache worker found that a cache miss rebuilds the whole box tree.
- No-go (coordinator, reported to the user): undici loading per Window (about 1-3%, needs a forked populateGlobal and makes window.X and global.X diverge). Parked.
- 2026-11-28, code-level efficiency (relayed by the report session): the user said "I guess most of us code write not that much efficient, we need to improve code itself. For example reduce allocations, avoid garbage collection cost. And so on." Fewer allocations, less GC and less per-call work on hot paths are a goal in themselves, not only measured hot spots. Added t06 (runtime JS) and t07 (native-core Rust and napi), both after t01; run_limit stays 3.
