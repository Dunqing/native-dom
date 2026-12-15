# t673: native-dom bugs among monitor known failures

Source: Dunqing/monitor-native-dom `a20c05f`, `benchmarks/realworld-known-failures/*.json` (20 suites, 144 groups that apply to native-dom; groups scoped to happy-dom or jsdom via `doms` left out). Each group's reason was read; the files classify groups as Chromium-correct, needs layout (passes with `NATIVE_DOM_LAYOUT=1`), test/environment issue, jsdom/happy-dom-calibrated, or native-dom gap. Evidence level for every entry below: **classified in the file** (each was checked against Playwright's Chromium 158 by whoever wrote it); nothing was re-run here.

Excluded as not native-dom bugs: all "Chromium-correct"/"as Chromium 158 does" groups (location unforgeable, CSSOM serialization, ARIA reflection, rAF microtask checkpoints, inert, etc.), all "needs layout" / "layout off" groups (pass with layout on, or MUI's user-agent gating), test/environment issues (chatwoot Vitest 5 move, lexical dates, element-web Node 26 ErrorEvent, react-hook-form waitFor timing, n8n vm-pool timing, svelte script evaluation), and tanstack-lit-query's reliance on a jsdom bug.

## native-dom bugs

| Suite | Test | Reason |
| --- | --- | --- |
| n8n | usePrefetchModals > uses a timeout when requestIdleCallback does not exist | Window operations (requestIdleCallback, ...) live on Window.prototype, so `delete window.requestIdleCallback` leaves them callable; in Chromium 158 they are configurable own properties of the [Global] object. File says "native-dom gap". |
| mui-material (layout) | density contract > boxes > touch area > (7 tests: a region that lowers --mui-touchTarget...; high/medium: small Button, ToggleButton and PaginationItem / clickable Chip and IconButton / groups reach 24px) | Layout has no boxes for `::before` generated content, so used size differs from Chromium (t173, t181). |
| mui-material (layout) | density contract > inputs > high/medium: a floating label without a notch starts where the value starts | Layout geometry differs from Chromium (t173, t181). |
| mui-material (layout) | density contract > lists and menus > grouped Autocomplete: the group header lines up with its items | Same. |
| mui-material (layout) | density contract > lists and menus > high/medium: an inset divider starts where the text above it starts | Divider 44-60 px off; "layout gaps, not triaged". |
| mui-material (layout) | `<Button />` > aligns its text baseline when start-side icons are present | Start icon moves text baseline by 145 px; not triaged. |

## Unclassified (needs a look before it can be called a bug)

| Suite | Test | Reason |
| --- | --- | --- |
| mattermost | ChannelInfoAttributes missing required attributes > a pending edit opens the select editor with focus inside it, scrolls to it and is cleared | "flaky on native-dom ... not classified yet" (timer-driven scroll call) |
| mattermost | ClassificationAttribute > leaves the channel field out of the read-only list, since its own editable row already represents it | same (waitFor under 8.8 GB memory pressure) |

## Suggested fix tasks

1. **packages/runtime/src/window** (`window.ts`, `window-support.ts`): install Window operations as configurable own properties of the global, per WebIDL [Global]. Entry: n8n requestIdleCallback (1). Spec-defined; run WPT `html/webappapis` or the folders the change reaches; screen per-file setup cost (globals install per realm).
2. **packages/native-core/src/layout**: generated-content (`::before`/`::after`) boxes, floating-label/notch and Autocomplete group header geometry, inset divider and button baseline with start icon. Entries: 13 mui-material layout-only tests (`bindingFeatures: ["layout"]`); existing t173/t181 may already own part of it.
3. (optional, triage first) mattermost's 2 flaky tests: rerun to classify; no area yet.

Totals: 14 classified native-dom bugs (1 runtime, 13 layout), 2 unclassified.
