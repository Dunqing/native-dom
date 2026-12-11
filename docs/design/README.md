# Design decisions

Each file records decisions and the reasons for them. Record a new decision in the commit
that makes it, so later work can link to it instead of restating it.

Behavior and API:

- [Engine defaults and browser mode](defaults.md): Stylo, layout off by default, browser
  mode, timer handles, linked style sheets, reused workers, options, performance targets.
- [Public API](public-api.md): what each package exports and why.
- [Vitest integration](vitest-integration.md): what native-dom sets, recommends, and
  leaves to Vitest or Node.
- [Realm mode](realm-mode.md): a realm per test file in Vitest's vm pools (opt-in), its
  memory bar and the V8 hints that meet it.
- [Editing, keyboard input and focus navigation](editing.md).
- [Dialogs and popovers](dialog-popover.md).
- [Image loading](image-loading.md): what `img` and `Image` load, when, and what they keep.
- [Custom elements](custom-elements.md): reactions per operation, the definition kept on
  the element, candidate walks, and template contents.
- [Shadow DOM](shadow-dom.md): slotchange signaled by the store, event retargeting and
  shadow host rules.
- [Internal state](internal-state.md): the runtime reads internal state, not properties
  pages can shadow or replace.
- [Browser profiles](browser-profiles.md): the `browser: "chromium" | "firefox"` option
  (Chromium only so far), its phases, and keeping Chromium-specific behavior labeled;
  [its inventory](browser-profiles-inventory.md) classifies every Chromium mention.
- [Code structure](code-structure.md): the planned reorganization of the runtime,
  native-core and Vitest sources so profiles and web APIs each have one place.

Engine:

- [Writing fast runtime code](performance.md): hot-path rules, per-window setup, code
  caching, garbage collection, measuring.
- [Stylo's Servo build: gaps and workarounds](stylo-servo-gaps.md).
- [Incremental restyle](incremental-restyle.md), [incremental layout](incremental-layout.md)
  and [layout precision](layout-precision.md).
- [Native node record](node-store.md) and [node lifetime](node-lifetime.md).
- [HTML parser](html-parser.md): html5ever's tree kept as built, the scripting flag,
  parser form owners, declarative shadow roots and the recorded html5ever gaps.
- [Selector engine](selector-engine.md): one parser (Servo's), the indexed chains
  translated from it, and the Chromium-only selector behavior.

Tooling:

- [Ecosystem harness](ecosystem-harness.md): moving the real-world and browser-mode
  suites to `monitor-native-dom`, in two phases.
- [Regression CI](regression-ci.md): the screen on every push, the nightly matrix in
  `monitor-native-dom` (counts, memory, paired timing), and warmed timing by hand.
