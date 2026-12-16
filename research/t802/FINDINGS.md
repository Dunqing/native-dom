# t802: hand a detached element's parsed inline style to native-core

Result: negative. The handoff works but saves nothing measurable on tldraw-ui or radix-ui. Nothing lands.

Setup: native-dom main `2b93c39` (base) against `1f650c3` (change), release bindings (19.26 and 19.27 MB), monitor-native-dom `c5ab77a`, Node 24.22.3, Linux, 4 vCPU. Own cost from `bench:real:raw --own-cost`, both sides on separate install roots (`interleave.sh`), alternating order each round.

## What the change did (`1f650c3`)

- `StyloDeclarations::write_style_attribute`: at insertion, native-core serializes the block and sets the `style` attribute itself, instead of the runtime reading `cssText` into a JS string and passing it to `setAttribute`.
- `ParsedInlineStyles` (store): each write of a block's text, at insertion or in the deferred-write flush (`sync_style_attribute`), offers a copy of the block. Stylo's next sync of the element takes the copy instead of `parse_style_attribute` on the text, if the attribute still holds that text. Blocks with `url(`, `image-set(` or a backslash are not offered (the CSSOM parses URLs against `about:blank`).
- Regression test `inserts an inline style written while detached as its text would style it` (`937d851`) passes on base and change: computed values, `getAttribute`, `cssText`, `outerHTML`, clones, mutation records and attribute order match.

## Measurements

Rust, release, six declarations (`position`, `transform`, `width`, `--x`, `pointer-events`, `opacity`): `css_text` 2.0 us, `parse_style_attribute` of that text 2.3 us, block clone 0.12 us.

Instrumented binding, one tldraw-ui worker: 12,732 blocks offered, 10,868 taken by a Stylo sync (85%), none stale.

tldraw-ui DOM CPU (s), 10 profiled runs per side:

| side | runs | median |
|---|---|---|
| base | 13.75 13.94 14.01 14.42 14.57 14.89 14.95 15.11 15.28 15.53 | 14.73 |
| change | 14.09 14.20 14.23 14.82 15.09 15.18 15.46 16.02 16.03 16.06 | 15.13 |

In the 5 paired rounds, change minus base was +1.43, +0.26, -0.13, -0.19, +0.20 s (median +0.20). Environment time is unchanged (1.6-1.9 s both sides).

radix-ui DOM CPU (s): base 4.52 4.62 4.74 4.85 5.20 5.64, change 4.37 4.43 4.53 4.62 4.75 4.92.

Profile diff, one tldraw-ui run per side, inclusive time of native-dom frames (`profdiff.mjs`):

- `appendPendingElementInit`: 1264 to 1182 ms (-82 ms).
- base `get cssText` 514 ms self; change `_writeStyleAttribute` 616 ms self. Serializing, setting the attribute and copying the block now all run in that one napi call.
- `runAnimationTick` 1137 to 1139 ms, `styloComputedStyleFor` self 274 to 302 ms: the skipped parses don't show in the flushes.

Microbenchmark (`style-insert.mjs`, 20,000 detached divs with 4 inline properties each, inserted, then one `getComputedStyle`): insertion about 10.8 us per element and flush about 5.2 us per element on both sides. Setting the same text with `setAttribute` costs about 2.2 us per element to insert, so the four `style.x` writes (about 6.5 us) cost more than serializing. The flush is mostly the cascade: unique inline styles defeat style sharing (9 ms for 20,000 plain divs, 106 ms with inline styles).

## Why it doesn't pay

t729's 0.57 s "materialize step" is mostly `css_text` in Rust (0.45 s), which the change still runs. The JS string round trip is about 0.1 s, and the block copy and offer add back about the same. The skipped parse doesn't show in the profiles at this noise level (0.5-1 s between runs).

## The remaining option: serialize only when read

Saving the 0.45 s needs the text written only when something reads it. Stylo syncs 85% of the inserted styled elements, so the sync must work from the block without text. It would need to:

- find style changes by a version, not by comparing attribute text;
- serialize before matching when the sheets have a `[style]` dependency (`Stylist::might_have_attribute_dependency`);
- take the mirror flags and may-animate state from the block.

native-core would also have to own a copy of the CSSOM declarations: the runtime's 256-element dirty list flushes text when it overflows, and a garbage-collected wrapper would take its declarations with it. Every native reader of the attribute would serialize first (serializer, clone, `querySelector`, `getAttribute`, attribute lists). Cost: large. Gain: at most about 0.45 s on tldraw-ui (3% of DOM CPU), and checking it needs about 10 runs per side at this noise.
