# t674: real-world suites with layout off vs on

Measurement only, no native-dom change. native-dom main `7fd298f` (Test that replacing transitions get new IDs and objects), release binding with `stylo+layout` (19,142,816 bytes, `napi build --platform --release` via monitor's `scripts/build-native-dom.sh`, installed from packed tarballs). monitor-native-dom `a570e9c`, `bench:real:raw --suite=<s> --dom=native-dom --runs=1 --warmup=0 [--layout]` (`--layout` passes `NATIVE_DOM_LAYOUT=1`). Node v22.23.5, Claude Code cloud container, 4 vCPU Intel Xeon @ 2.10GHz, 15 GiB. Raw reports, logs and scripts: `research/t674/` on `wip/perf-2-t674`.

Method: per suite, one discarded warmup run (layout off: the first run in a fresh checkout is 30-60% slower), then rounds off,on / on,off back to back. n8n (~29 min a run) and mattermost (~8 min) got one round. tanstack-lit-query, svelte and radix-ui have a single layout-off sample (their first round's off run was the cold one). Wall is the run's wall time; CPU is user+sys of the whole process tree (`getrusage(RUSAGE_CHILDREN)`). Medians. Known failures are skipped as the harness does: with layout on, `bindingFeatures: ["layout"]` entries are skipped and `withoutBindingFeatures: ["layout"]` entries run, so the two sides don't run identical test sets where those exist (column 4).

## Pass counts and time

"failed" includes the harness's accepted run-in-place failures (ariakit 17, nuxt-ui 3, chatwoot 2, mattermost 2, element-web 1, element-plus 1, n8n 0), which don't fail a run.

| suite | layout off: passed/failed/total | layout on: passed/failed/total | new failures with layout on | known-failure tests that run only off / only on (skipped on the other side) | wall s off → on | CPU s off → on | Δwall | ΔCPU |
|---|---|---|---|---|---|---|---|---|
| tanstack-lit-query | 307/0/308 | 307/0/308 | 0 | 0 / 0 | 3.9 → 4.6 | 9.7 → 11.1 | +19% | +15% |
| svelte | 8661/0/8805 | 8661/0/8805 | 0 | 0 / 0 | 37.1 → 39.7 | 92.0 → 98.3 | +7% | +7% |
| radix-ui | 1188/0/1204 | 1189/0/1204 | 0 | 1 / 0 | 15.1 → 15.4 | 42.6 → 44.3 | +2% | +4% |
| react-hook-form | 2005/0/2012 | 2005/0/2012 | 0 | 0 / 0 | 10.7 → 10.0 | 28.4 → 27.1 | -6% | -5% |
| vueuse | 925/0/932 | 925/0/932 | 0 | 0 / 0 | 22.3 → 22.5 | 64.3 → 64.6 | +1% | +1% |
| reka-ui-core | 7074/0/7169 | 7027/2/7169 | 2 | 0 / 39 | 133.5 → 145.8 | 342.2 → 388.5 | +9% | +14% |
| nuxt-ui | 3338/3/4498 | 3337/3/4498 | 0 | 0 / 1 | 67.8 → 69.1 | 219.4 → 223.9 | +2% | +2% |
| element-plus | 2444/1/2611 | 2423/1/2611 | 0 | 0 / 40 | 49.6 → 51.5 | 166.8 → 173.1 | +4% | +4% |
| tiptap | 2607/0/2619 | 2607/0/2619 | 0 | 0 / 0 | 31.6 → 31.0 | 97.4 → 96.1 | -2% | -1% |
| lexical | 11547/0/11833 | 11521/26/11833 | 26 | 0 / 0 | 129.4 → 131.6 | 416.9 → 422.9 | +2% | +1% |
| ariakit | 2157/20/2261 | 2156/20/2261 | 0 | 0 / 1 | 548.9 → 542.4 | 802.4 → 776.2 | -1% | -3% |
| tldraw-editor | 1185/0/1289 | 1185/0/1289 | 0 | 0 / 0 | 11.0 → 10.9 | 33.7 → 33.5 | -1% | 0% |
| tldraw-ui | 395/0/396 | 389/1/396 | 1 | 0 / 4 | 36.9 → 37.1 | 119.1 → 120.1 | +1% | +1% |
| mantine | 14839/0/17275 | 14570/269/17275 | 269 | 0 / 0 | 102.3 → 107.0 | 329.1 → 344.0 | +5% | +5% |
| mui-material | 5353/0/6264 | 6072/0/6264 | 0 | 722 / 3 | 63.6 → 71.2 | 199.8 → 222.1 | +12%* | +11%* |
| chatwoot | 5568/2/5660 | 5559/11/5660 | 9 | 0 / 0 | 107.6 → 109.0 | 356.2 → 360.7 | +1% | +1% |
| directus | 118865/0/118901 | 118863/2/118901 | 2 | 0 / 0 | 162.0 → 164.1 | 535.0 → 546.3 | +1% | +2% |
| element-web | 8323/1/8475 | 8313/11/8475 | 10 | 0 / 0 | 481.5 → 488.6 | 1549.3 → 1570.5 | +1% | +1% |
| n8n | 27655/1/27845 | 27651/12/27845 | 11 | 7 / 0 | 1711.3 → 1670.0 | 5413.4 → 5304.6 | -2% | -2% |
| mattermost | 18541/2/18605 | 18536/7/18605 | 5 | 0 / 0 | 467.9 → 460.0 | 1469.1 → 1448.1 | -2% | -1% |

\* mui-material runs 719 more passing tests with layout on (its `withoutBindingFeatures: ["layout"]` groups), so its times don't compare like for like.

Time: layout on costs nothing measurable on most suites (within ±2-3%, inside the run-to-run spread; see `research/t674/spread.txt`). Clear costs: reka-ui-core +9% wall / +14% CPU while skipping 39 tests (its second layout-on run was 140.6 s against off 133.5-134.9 s, so the first at 152.3 s inflates it), mantine +5% (both runs), element-plus +4%, svelte +7% and tanstack-lit-query +15-19% (single off sample; lit-query is a 4-5 s suite).

## New failures with layout on (335 tests)

Every new failure was the same in both layout-on runs. Classes: (a) the suite depends on zero geometry, and native-dom with layout follows Chromium; (b) a native-dom layout bug against Chromium; (c) unclear. Totals: (a) 322, (b) 0, (c) 13.

- **reka-ui-core 2 (a).** `src/agent/adapters.test.ts` "reads and sets inputs, checkboxes, selects and radios…" and `review.test.ts` "an option in a disabled optgroup can't be picked": the agent's `textOf` skips text whose parent fails `checkVisibility()`, so option labels fall back to values. Chromium 158 (Playwright) also returns `checkVisibility() === false` (and no client rects) for `<option>`s of a dropdown `<select>`.
- **lexical 26.** (a) 18: `LexicalUtils.test.ts` scrollIntoViewIfNeeded (17) and `LexicalSelectionResolveLeafPosition` (1) mock `clientWidth`/`scrollWidth`/rects as own properties, then read `scrollLeft`/`scrollTop` after setting it; with layout the box has no real overflow, so the setter clamps to 0 as Chromium does. (a) 7: `TaskListItems.test.tsx` (3) and `checkList.test.tsx` mobile taps (4) click at `clientX: 10`, which with real geometry is left of the `<li>` (list indent + body margin), outside the `::before` marker hit area. (c) 1: `LexicalTypeaheadMenuPlugin` "calls onClose when the menu hides because its trigger scrolled out of view": `isTriggerVisibleInNearestScrollContainer` compares the anchor with `document.body`'s real rect; with layout the trigger is likely already out of the body's rect before the mocked scroll, so visibility never changes. Not checked in Chromium.
- **tldraw-ui 1 (c).** `actionGate.test.tsx` "blocks every action an override disables": one store change lands while `edit-link`'s disabled action runs (deterministic). Likely a layout-driven store update (viewport/screen bounds) arriving in that window; not confirmed.
- **mantine 269.** (a) 242: `itSupportsPaddingsProps` (235 components + 7 Table parts) expects `toHaveStyle({padding: '10%'})`; with layout `getComputedStyle` returns the used px value, as Chromium 158 does (checked: `padding:10%` reads `126.391px`, `10%` only under `display:none`). (a) 24: percentage `width`/`height` resolved to px (CloseIcon, ScheduleBackgroundEvent ×3, BulletChart), Slider ×8 (pointer positions on a real track), use-scroll-into-view ×7 (scrollTop clamped on a non-overflowing parent), use-scroller ×2 (buttons disabled without overflow), Tour (target already in view, no scrollIntoView), use-mouse (position relative to the real rect). (c) 3: Notifications "dismisses notification on horizontal scroll swipe while hovered" and "restores a swipe-dismissed notification…" (the notification stays), Collapse "expands content that was expanded while hidden by Activity" (`overflow: hidden` remains).
- **chatwoot 9 (a).** `campaignScrollAnchor.spec.js` ×6: scrollTop set on a panel with no real overflow reads 0. `FullEditor.spec.js` ×3: expect menu positions computed from zero geometry (`{ top: 4, left: 0 }`).
- **directus 2 (a).** `v-menu.test.ts` RTL placement: Popper's flip modifier swaps `bottom-end` to `bottom-start` once the menu has a real size at the viewport's left edge; with zero sizes nothing overflows.
- **element-web 10.** (a) 5: `ReadReceiptMarker.test.tsx` ×4 (positions off by 8 px: real `offsetTop` with the body margin), `GenericDropdownMenu` snapshot (ContextualMenu adds `mx_ContextualMenu_top` with real rects). (c) 5: `SpaceHierarchy.test.tsx` ×4 (renders an empty fragment with layout on; worth a follow-up, possibly a component that bails out on real sizes, or a native-dom issue), `EmojiPickerWithRecents` (two buttons named "😕": more rows rendered).
- **n8n 11.** (a) 9: `SessionTimelineChart` (scrollTop clamped), `SessionTimelineTable` ×2 (scrollTo offsets from real row positions), `useCanvasNodeHover` ×2 (canvas rect offset by the body margin), `WorkflowHistoryListItem` ×4 (`offsetTop: 8`, body margin). (c) 2: `RunDataJson` snapshot (the virtual JSON tree renders fewer rows with a real height; likely (a)), `SkillSourceFilesView` "marks the text of a finding…" (the mark isn't in a `<tr>`).
- **mattermost 5.** (a) 4: `image_preview.test.tsx` ×2 (`toHaveStyle({height: 'auto'})` reads used `0px`), `dynamic_virtualized_list` ×2 (scroll offsets from real sizes). (c) 1: `ai_actions_menu.test.tsx` "should render fallback when an error occurs in a plugin component": the fallback is "not visible" to jest-dom's `toBeVisible` with layout on.

Already-recorded layout-on failures (`bindingFeatures: ["layout"]`, skipped with layout on): reka-ui-core 39, element-plus 40, tldraw-ui 4, nuxt-ui 1, ariakit 1 (all "assumes jsdom's zero geometry; Chromium-same"), mui-material 3 (native-dom layout gaps vs Chromium, not triaged). Layout on also turns green: mui-material's 722 off-only known failures (719 more passing), n8n's 7 AG Grid tests, radix-ui's 1.

None of the 335 is a confirmed native-dom layout bug. The 13 (c) are the candidates for one; element-web's SpaceHierarchy (renders nothing) and mattermost's AIActionsMenu (fallback invisible) are the most worth checking in Chromium.

## Other findings

- **ariakit fails 3 tests with layout off on main** in every run: `combobox-group-basic` "extends the inline completion with Shift+ArrowLeft before replacement", `press.test.ts` "press ArrowLeft extends a selection without a direction" and "press ArrowLeft after a no-op ArrowRight extends a selection without a direction" (selection direction). Not in its known failures, and the harness reports them as unexpected: a regression on native-dom main (not bisected here).
- **n8n fails 1 with layout off**: `InstanceAiEmptyView` "keeps a pasted attachment and text Build me an invoice automation after failure" (both timed runs and the warmup); the warmup also failed 3 `AgentSkillViewer` diagram tests that passed in the timed runs (flaky).
- **n8n side item: the entry is not stale.** `usePrefetchModals > uses a timeout when requestIdleCallback does not exist` still fails on `7fd298f` (`setTimeout` never called; `usePrefetchModals.ts:26` still calls `window.requestIdleCallback`). The cause is no longer the one recorded: `vi.stubGlobal` defines the property on Node's global only (Vitest 5.0.1 `stubGlobal`), and on native-dom's Vitest environment `window` is the runtime's `Window`, not the global (docs/design/environments.md), so `window.requestIdleCallback` keeps the real function. Under jsdom, Vitest's global is the window. The entry stays; its reason should read along those lines (not changed here; n8n.json untouched).
