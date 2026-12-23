# Draft: native-dom 0.0.15 release notes

Draft for the `packages-v0.0.15` GitHub release, in the form of `packages-v0.0.12`'s body (the last hand-written one; 0.0.13 and 0.0.14 have only the workflow's generated text). Range: `packages-v0.0.14` (`b90a068`) to `57f33da`, 87 commits. Left out on purpose: the caret change (t941) and the second table task (t936), which are not in 0.0.15, and the code-cache digest change and its fixes (`f6c91c1` through `e1abaa6`), which came after 0.0.14 and net out to no change for users. Tests, benchmarks and internal docs are left out.

---

All published packages move to 0.0.15: `@native-dom/native-core` and its platform packages, `@native-dom/runtime`, `@native-dom/vitest`, `vitest-environment-native-dom` and `@native-dom/jest-environment`. No API changes since 0.0.14.

### Upgrade notes

- **Snapshots may change** where native-dom now matches Chromium: `getComputedStyle()` writes the `border`, its side and logical shorthands, and `outline` as width, style and color (`0px none rgb(33, 33, 33)`), or `""` when the sides differ (`cfc4ef8`); `<input type=image>` `width` and `height` return the laid-out size instead of the last value set (`48414f9`); an `<img>` of an SVG with only a `viewBox`, `width` or `height` has Chromium's natural size (300x150 for a 2:1 `viewBox`) instead of 0x0 (`785828b`).
- **Type selectors match the created name.** In an XML document `item {}` no longer styles `<Item>`, and in an HTML document `abc {}` no longer styles an HTML element created as `ABC`; elements outside the HTML namespace in an HTML document still match ignoring ASCII case, as in Chromium (`7b89b75`, `1e67b41`).
- **`<details>` follows Chromium.** `setAttribute`, `removeAttribute` and `toggleAttribute` of `open` fire a `ToggleEvent`, as the `open` setter did; parsed and cloned open details queue one too; details sharing a `name` form an exclusive group, so opening one closes the other (`9c99de3`, `a5765d4`, `790f258`).
- **Image inputs load.** `<input type=image>` loads its `src` as an `<img>` does (outside browser mode, `data:` and `blob:` sources only) and fires `load` or `error` (`48414f9`, `835859b`).

### Features

- Runtime: `<details name>` exclusive groups (`a5765d4`).

### Fixes

- Browser mode: a held left-button drag selects text, also in a shadow tree's editor (`86111be`, `2827cfb`, `c7248d9`, `c888b31`, `24547c2`); a press in editable content places the caret and fires `selectstart` whatever its `user-select` (`f1567aa`); a `vi.mock` factory's exports are read at import, so a throwing getter rejects the import as in Chromium mode (`d3fc710`).
- Runtime: `setAttributeNS(null, "OPEN")` and other null-namespace `*NS` names keep their case instead of setting `open`, `popover` or `type` (`bdb65cc`); a `fetch` init passes through unchanged unless its body is a `FormData` that needs encoding, and keeps its getters' receiver and later writes when it is (`a139437`, `540750f`).
- Layout, tables: column widths from `<col>`, `<colgroup>`, cell widths and `table-layout: fixed` (`a75d98a`); `width: min-content`, `max-content`, `stretch`, `min-width` and `max-width` (`f3cf250`); shrink-to-fit tables with percentages and cells' percentage padding (`323bf03`, `27f35eb`); positioned rows contain absolute boxes and keep their overflow (`997f5cd`, `305a1f1`).
- Layout, floats: a box that avoids floats and doesn't fit beside them moves below them, as in Chromium (`14f32ac` and follow-ups).
- Layout, SVG and replaced boxes: a `viewBox`-only SVG in a flex row or a shrink-to-fit box gets Chromium's size (`a045dad`, `996da22`, `731cb25`, `b61b71d`); `<video>` and `<object>` without a dimension keep the default size, and an SVG image with a zero dimension has no ratio (`f24fd28`, `06609a3`); an image input's alt fallback stretches in grid, flex and absolute positioning (`22476aa`, `f58785e`).
- Layout, other: a scrolling flex item keeps its content min size and its content out of the column's scroll size (`ed4f64c`, `dd567b7`); zero-width characters have no advance in monospace (`7369502`); spans that close at a line break end on that line (`91685b9`).
- Style: finished CSS animations, and `::before` and `::after` animations, restart when their element is shown again after `display: none` (`fb6b03b`, `aee5e4d`); a sibling `:has()` restyles the whole container, and a shadow root's children restyle after an `:empty` flip (`c29ed91`, `9d219ab`).

### Performance

- The binding no longer asks for huge pages for its native heap: 3.9-7.3 MB less PSS per process; antd's peak fell 27 MB (`42e2450`).
- A closed window frees its removed trees at once, so a Jest context kept after teardown no longer holds what its file rendered (`980d1ac`, `260a876`, `5db65ca`).
- An empty `Path2D` creates its native path on first use, so code that only detects canvas support no longer loads Skia (about 4.8 ms and 11 MB RSS per antd worker) (`8c25a3b`, `2412850`); one-off `DOMParser` XML is parsed once (`1a6d069`); a child-list change restyles only the children it moves (`38af42b`); `commandfor` and `popovertarget` have a Bloom bit (`249138b`).

### Known differences

- With floats, a block's max-content width is the widest of its floats and children (Chromium adds the floats to a following box that avoids them), and an atomic inline that doesn't fit beside a float stays beside it. Both are listed in `docs/design/layout-precision.md`.

### Docs

- `docs/design/vitest-browser-mode.md` describes how browser mode runs without a browser and which `vitest/browser` APIs work (`3b453bc`).
