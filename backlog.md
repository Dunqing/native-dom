# perf-2 backlog

Follow-ups reported by workers after the finishing rule (decisions.md 2026-12-01 ~14:58). Not queued; listed in the final report.

- t178: browser-mode Tab navigation skipping inert content outside a modal dialog (vitest-browser shim; user-event's tab order ignores inertness).
- t178: top-layer paint order and ::backdrop hit testing with layout on (Chromium's elementFromPoint returns the dialog for its backdrop).
- t178: a <button commandfor> without type inside a form submits in native-dom; Chromium 158 neither submits nor runs the command.
- t180: WPT runner support for idlharness (check out /interfaces/, alias /resources/WebIDLParser.js, serve same-origin fetch; add dom/svg/html idlharness and html/dom/reflection-* to the selection).
- t180: enumerable IDL members (~410 HTML + 92 SVG idlharness subtests, for...in over elements) without the 11-14 ms per-window cost, e.g. a build-time transform.
- t180: event handler attributes on HTMLElement/SVGElement/Document (GlobalEventHandlers) instead of Element/Node; HTMLOptionsCollection, HTMLAllCollection; accessor brand checks.
- t180: URL attribute getters return '' instead of the base URL for an empty attribute (~20 reflection subtests); innerText setter doesn't turn newlines into <br>.
- t180: parsed SVG elements' localName is lowercased (clipPath reads 'clippath').
- t186: release workflows now publish on tag push with no pre-publish check job; they rely on ci.yml having passed on the tagged commit (t171's tags point at 134257f, whose own workflow files still carry the old check jobs). Confirm ci.yml green before future tag pushes, or add a check job back.
- t186: packages.yml workflow_dispatch now runs nothing (publish is tag-gated): drop the trigger or add a dry-run job.
- t186: README.md and packages/native-core/README.md describe native-core.yml/packages.yml for trusted publishing (still correct; review wording).
- t185: decide whether an iframe with a cross-document src should error (left non-throwing; documented).
- t185: implicit navigation (link click/form submission to another document) only updates the URL silently; Chromium would load a document.
- t184 (regression since t178 a4fb7ce, also in the release commit 134257f): full WPT has 3 unexpected (html/interaction/focus/focusgroup/tentative/top-layer-{inner-focusgroup,popover-excluded,popover-invoker}.html, recorded as 0 by t178) and happy-dom upstream has 3 unexpected in test/nodes (HTMLDialogElement returnValue / close-with-value). Every full run exits non-zero until fixed. Flagged to the report session at 17:54.
- t179 (FYI 18:18, possible regression since t182 bfad560, in the release commit 134257f): @testing-library/user-event is an optional peer of @native-dom/vitest and Vite resolves it from the suite's root, so on projects that don't install it themselves every keyboard/type/tab browser-mode action fails ('Could not resolve "@testing-library/user-event" imported by "@native-dom/vitest"'). t179's installs (research t58/install.sh): Bootstrap 1581/1707, VueUse 736/766, Vuetify 915/1491, bits-ui 1067/1620. t172 on 134257f got 1690/746/1391/1600, so the install method matters. Flagged to the report session at 18:20.
- t177: pause()/play()/reverse()/seek/playbackRate on CSSAnimation/CSSTransition objects don't reach Stylo.
- t177: under fake timers the animationend/transitionend event fires before finished resolves (Chromium: finished first).
- t177: a stale non-due animation frame on uninstalled fake timers still blocks other frames (as on main).
- t177: flaky base-ui-solid Menubar detached-trigger arrow keys and Checkbox.Indicator 'removes all indicators in a single commit'.
- t181: layout boxes for ::before/::after (generated content) with used width/height in getComputedStyle; fixes mui-material's 7 densityContract touch-area tests.
- t181: :dir() in stylesheet rules (Stylo Servo build drops them); Bootstrap datepicker PG139.
- t181: text fields scroll the caret into view on typing/Home/End (editing area, t179's files).
- t181: Chromium's flex distribution and percentage sums in 1/64 px layout units need a patched Taffy.
- t181: mui-material Tabs scroll-button visibility with layout on (IntersectionObserver in a scroll container), floating labels, inset divider, grouped header, Button baseline gaps (not triaged).
- t179: browser-mode actions that still use user-event (Ctrl+C/X/V, selectOptions, upload) should work without the optional peer, or docs must say projects install it (t182 area; see the 18:20 user-event flag).
- t179: :active state for held Space and pointer presses.
- t179: paste/cut through the runtime editing (undo history, insertFromPaste/deleteByCut).
- t179: contenteditable lists/formatting and Chromium's exact Enter-after-<br> markup.
- t187: packages/bench createRecord shouldn't write the count form 0 for a file with no subtests that ran (record '(harness)' instead).
- t187: focusgroupstart-scope-owners.html still has the stale 'showPopover() is undefined' realGaps reason (reason only).
- t192: record in AGENTS.md's measurement gotchas that a shared CARGO_TARGET_DIR with worktree files older than the last build gives a stale binding (cargo sees the crate as fresh); check each side's md5 and a symbol the change adds.
- t189: setting select.value to a value no option has leaves the selection unchanged; Chromium deselects all (selectedIndex -1).
- t189: number/email fields keep no selection, so copy writes nothing and paste goes to the end.
- t189: copied text/html lacks Chromium's inline styles and meta; the clipboard is per window (Chromium's is browser-wide).
- t189 (flagged 02:43): Vuetify browser mode 1393/1491 on main 2ae2442 vs 1395 recorded by t179 (measured on a 3aa7247 base): VFileInput 'should show number of files', 'should show total size of files in counter', VSelect 'should work with objects when using multiple and item-value' fail on main; possibly from a commit between 3aa7247 and 2ae2442 (t180, t184, t186, t177, t185, t181). t191 compares counts.
- t195: a separate measurement of native-dom's runtime code cache size vs read cost in browser mode (the write-at-close growth raised read time; Preact pays 30 ms/file runtime load); low expected value (<=1-2% wall).
- t195: fsModuleCache cache-key generator for nativeDomBrowser (vitest-1 v03 finding 6) remains unlanded; correctness for multi-install setups, no speed effect expected.
- t196: if the user wants upstream contact, post the drafted vite#23822 comment (text in research/browser-mode/data/2026-12-02-t196/README.md on research/browser-mode-on-native-dom) after approval of the exact text.
- t196: optional: measure t196 prefetch + v09 snapshot fix together on base-ui-solid in one run.
- t188: link clicks to another document still do nothing (forms.ts activateHyperlinkForClick handles same-document fragments only); consider making them URL-only like script navigation.
- t188: setDragImage's Element check is duck-typed on nodeType === 1; a brand check would match Chromium for spoofed objects.
- t174: own-cost A/A (measure.sh aa side, --dom=native-dom) should apply the same known-failure scoping as --compare; since ac2e89b it runs extra tests in 7 suites and inflates their spread.
- t174: peak-PSS runs pass one --dom each, so since ac2e89b native-dom and jsdom run tests that happy-dom skips in 7 suites; run them with the same test set to compare PSS fairly.
- t174: record lexical's 20 date-dependent DateTimeComponent tests (skipped via skip-lexical.json) as known failures, or fix them.
- vitest-1 v12 (via the report session): packages/vitest/src/unforgeable.ts duplicates the runtime's register-globals unforgeable-location helper (main 4683989); dedupe after t197, which owns the browser path.
- t193: runtime's checkLayoutBinding error still says '(the published binding is built without it)'; published bindings have layout since db4f105 (code change).
- t193: README benchmark links point to research/browser-mode-on-native-dom in a private repo; publish the baseline data somewhere public (or inline it) before the README goes to npm readers.
- t193: the JS packages' npm trust commands in docs/contributing.md follow the native-core ones by analogy (packages.yml); confirm them when trusted publishing is next checked.
- t193: tests/compat/wpt/report.json mixes folders from different runs (aggregate shows 16 unexpected); regenerate it from one full run.
- t200 review (report session 10:01): restore "Vitest 5.0.0 has fsModuleCache off (5.1.1 defaults it on)" in docs/design/vitest-integration.md (dropped by t193; left out of t200 because t197 owns that file while it runs).
- t200: once the next dist-tag is published, check that the README install commands (@next) work; they 404 until 0.0.11-next.1 is on npm.
- t200: the whole-project browser-mode numbers in the README are from 2 rounds without warmup; a warm whole-project rerun would make that table comparable with the pass-in-both one.
- t201: the README whole-project browser-mode table mixes two machines (t174 for six projects, t199 for bits-ui); rerun all seven on one machine with warmup + 4 rounds before the next README benchmark refresh.
- t190: fix the timing-bound flake in runtime-elements.test.ts 'keeps CSS transitions running across fake timers a test installs and removes' (failed once in 12 runs at 3ed8b2a with AbortError from CSSTransition.cancel via syncCssAnimations).
- t190: release workflows: pass --prerelease to gh release create for versions with '-', and take the release notes from a file instead of fixed text.
- t190: native-core lib dead-code warnings (is_editing_host unused, PATTERN_MATCH unused in tests).
- t197: remove refreshWarmModulesAfterEntry once Vitest requests the warm snapshot after the test file's entry (vitest-1 board; v09's fix).
- t197: optional: try the same warm-snapshot re-request in Node-mode environments (nativeDom()); v09 saw fetch wait drop but wall within noise on vueuse/tldraw-editor.
- t202: check after the next release that the published native-core platform tarballs contain the 3.9 kB LICENSE (with the notices).
- t202: maybe ship a generated third-party license file for the binary's Cargo dependencies (cargo-about); new release process, needs the user's go.
- t202: @native-dom/oxlint-plugin is private and has no LICENSE; add one if it gets published.
- t205: commit the docs link-check script so the docs gate is reproducible (t200 and t205 each wrote a fresh one).
- t205: browser-profile phases 1-7 (results/t205-a1.json) wait for the user's answers to its six questions; phase 2 waits for t204 and needs Playwright's Firefox (not installed in the container).
- t215: close vitest-1 v12 (unforgeable-location helper duplicate): already deduplicated by 9f756f6.
- t215: confirm napi-rs allows multiple #[napi] impl blocks per class on the pinned version before reorganization phase N1.
- t215: packages/cli, packages/register and packages/vitest-browser can exist locally as untracked node_modules-only dirs (deleted packages); harmless.
- t204: pre-existing native-dom vs Chromium UA-style mismatches seen in probes: search box-sizing; file/image appearance none; marquee overflow !important and vertical white-space; list-box option min-block-size 1.2em (native uses min-inline-size); disabled checkbox/radio/color/textarea/select colors; optgroup; rtc font-size; embed[hidden]; area and SVG link cursor; placeholder/marker/file-selector-button pseudo details.
- t204: reword comments still naming Chromium's html.css in packages/native-core/src/layout/replaced.rs:549 and layout/tests.rs:537 ('Chromium sizes').
- t204: its browser-mode timing/PSS raw data stayed local (/home/user/t204/data/bm in its container); the numbers are in results/t204-a1.json only.
- t216: close the t215 item 'napi-rs multiple #[napi] impl blocks per class': confirmed on napi 3.10.5 / napi-derive 3.5.10.
- t216: napi_helpers.rs could move to napi/helpers.rs.
- t232 (awaiting the user's go via the report session): CSS animation clock synced before every style flush that can start animations (cause A, PreviewCard 3 + CheckboxIndicator flake; S-M, hot path); ResizeObserver callbacks in creation order with a microtask checkpoint after each (E, 1; S); re-snap when scroll-snap-type changes (C, 1; S); vertically centred <button> content (D, 1+; M, layout). Cause B (composedPath currentTarget) added to t225.
- t222: browser-profiles phase 6 can add Firefox input next to packages/vitest/src/browser/input/{pointer,keyboard,caret}.ts.
- t217: lexical DateTimeComponent (8 date-dependent tests) fails on main with native-dom; add them to lexical's known failures or pin the date so bench:real doesn't stop on lexical.
- t217: ua.css stays at stylo/ua.css; moving it into stylo/ua/ is still open per code-structure.md.
- t219 (timed, optional): wrapper-factory switch -> registration by element modules (createElement hot path).
- t219 (awaiting the user): Document stays one ~3k-line class (126 # members); options (a) accept, (b) move cold subsystems via accessor functions (timed), (c) WeakMaps; and whether R3 removes the remaining module cycles (then load-order.ts can go).
- t224: map jsdom's testEnvironmentOptions.url in @native-dom/jest-environment (usability; the harness passes nativeDom.url).
- t224: classify Mattermost's 12 unclassified failures and 2 flaky tests.
- t224: Superset: wire with sharding or --workerIdleMemoryLimit and a wrapper for its jsdom subclass.
- t224: own-cost analysis doesn't recognize Jest workers; add Jest worker support.
- (from t228, 2026-12-02) Find the cause of '_$HY is not defined' under reuseWorkers on base-ui-solid (present on main too; not a second Solid copy); blocks vitest-1 v22. t239 checks first whether per-file pre-bundled deps remove it.
- (from t228) base-ui-solid's t155 config can drop its @solidjs/testing-library inline workaround.
- (from t228) Vuetify peak PSS differs ~100 MB between two installs of one build; more rounds/installs before PSS claims on it.
- (from t226, 2026-12-02) Hit testing: clip-path url(#clipPath) and shape() (Chromium supports both).
- (from t226) A lone geometry-box clip-path ignores border-radius in hit testing (Chromium rounds it).
- (from t226) An inline (Span) box with clip-path uses the union of its fragments as its reference box.
- (from t226) WPT runner: an option to run with Window layout, so css/css-masking/hit-test and cssom-view hit testing can be tracked.
- (from t226) cargo clippy without the layout feature fails on unused is_editing_host (stylo/forms.rs) on main; CI runs clippy only with layout.
- (from t220, 2026-12-02; user decision pending) Remove the remaining runtime import cycles: events/ui-events+forms+platform/form-data, custom-element-lifecycle/custom-elements, layout/layout+rendering+scrolling+svg/geometry, html/canvas/html/media; then load-order.ts can go.
- (from t220, optional) platform/platform.ts (1.3k) still holds Location and URL (target layout: window/); register-globals, host-globals, window-options, window-reset and history still in src/.
- (from t220, optional, timed) isArrayIndex has two implementations (collections.ts regex, attribute-nodes.ts char loop); merging touches a proxy hot path, needs timing. shadowIncludingRoot in aria-element-references.ts differs from dom/node-helpers.ts's.
- (from t239, 2026-12-02) base-ui-solid reuse focus-timing flakes (PreviewCardTrigger, PreviewCardPositioner, TooltipTrigger) on both main and change.
- (from t203, 2026-12-02) Vuetify 'VSelect virtual list with selection should not fight the user scrolling when items include a divider' failed once in 7 dcde128 runs (0 in 14 others); watch for a flake.
- (from t239, user decision 2026-12-03 ~00:33, not queued) Cheaper fix for reuse-mode pre-bundled deps (inline only stateful packages, or reset Solid state, or a Vitest/Vite fix via coord/vitest-1).
- (from t191, 2026-12-03, weak leads, not A/B'd) lexical real-world peak PSS +7% vs t174; mui-material and nuxt-ui happy-dom/native own-cost ratio -7%.
- (from t246, 2026-12-03) Element.currentCSSZoom with layout (2026-11-30 gap package D) and unzoom clientWidth/clientHeight/offset*/scroll* by effective zoom (Chromium's AdjustForAbsoluteZoom); fixes Vuetify VOverlay 'CSS zoom should stay attached to the activator' (4 tests, failing since before 134257f).
- (from t246) getComputedStyle's used width/height/margin/padding with layout aren't unzoomed (width 20px under zoom 1.25 reports 25px; Chromium 20px); pre-existing.
- (from t243, 2026-12-03) Measure moving more of the browser dist out of the per-file fetch: commands chunk still 39.5 KB plus index and internals, fetched by every test file through the main process (~1.5 MB main-process peak PSS per KB on Preact); externalize modules that don't need the vitest/browser alias, or lazy-load fill/select/upload/locate.
- (from t247, 2026-12-03) Zoomed inline line boxes: under zoom 1.25 a span after a 10px block sits at top 13 vs Chromium 158's 12.5 (offsetTop 65 vs 64); research t247 probes/q.js.
- (from t247) Internal scroll range under zoom at a fractional position: max scrollTop 366.4 vs Chromium's 367.2 (clampScrollRange still uses snapSize sizes).
- (from t247) ResizeObserver content/border box sizes and MouseEvent offsetX/offsetY under zoom aren't divided by effective zoom (Chromium does; unchecked).
- (from t244, user decision 2026-12-03 ~05:04, later memory work) Build-time generated literal accessors and dictionary-mode prototype fill for the reflected HTML attributes, SVG members and the older post-hoc installs: ~0.5 MB less startup allocation per worker, +40-60 KB bundle, 1-2 days (results/t244-a1.json plan_if_a; wip/perf-2-t244 3a2ae68 shares SVG member descriptors, ~31 KB). Also t244's leads: TextDecoder getter loads Node's encoding/web streams in installWindowGlobals (~150 KB, 0.5 ms/file); Symbol.toStringTag on 170 prototypes in the first window (~146 KB/worker).
- (from t240, 2026-12-03; proposed as tasks, asked the user) (1, S) jest-environment: restore Jest mocks left on shared interface objects at teardown (madeInContext treats _isMockFunction as made by the file); -189 MB post-GC heap per worker on Mattermost shard 1/8, full-suite peak PSS -40 to -1077 MB. (2, M) Attribute Mattermost's remaining per-worker heap gap after the mock fix (~80 MB heap / ~300 MB RSS per worker, ~2 GB full-suite peak PSS). (3, S-M) Harness: Jest own cost through rotating in-process profiles and --jest-shards (wip/perf-2-t240 3c5c7be). Details in results/t240-a1.json.
- n8n own cost + peak PSS, one round per DOM (~6 h); run when the machine budget is free, e.g. alongside t257 or after the release. (t238 reported n8n pass counts only; decisions.md 2026-12-03 ~08:54.)
- (from t248) Mattermost 'Actions.Posts > resetCreatePostRequest' flaked once on native-dom: classify (order or timing); add to mattermost.json's flaky group if it recurs (XS).
- (from t245) tanstack-react-query wall +4.7% vs 134257f (t=2.4, 8 rounds) but +1.8% (n.s.) vs dcde128: measure own cost (CPU) with t245's ownab.sh to see whether it is more than the accepted GC shift. To finish t245 when the release resumes: Vuetify files rounds 11-12 optional; run ownab.sh; re-verify on the release commit.
- (from t267) Screen probe to add: modules/bytes Vite serves for a small browser-mode fixture (would catch the Vuetify files-mode regression class, Vite inlining in the main process). Also: runtime-elements 'keeps CSS transitions running across fake timers a test installs and removes' failed once with AbortError in the layout package tests (passed 3/3 reruns): flake to classify.
- (from t268) Report a document's fixed native cost (~27 KB Rust per document, only 280 B per live node reported) to V8 and trim per-document eager allocations (S/M; up to ~60 MB less transient Rust in markdown-heavy tests). 550 product stylesheets keep 25 MB Rust after disposeRendering. Details results/t268-a1.json.
- (from t249) nock's OverriddenClientRequest.super_ chain pins ~5 contexts per Mattermost worker on both DOMs: optional research whether the environment can reset Node's http ClientRequest prototype chain at teardown (S). installWindow binds window methods per file (+~79k bound arguments vs jsdom): study sharing or lazy creation; measure with the screen's env-setup probe (S).
- (from t250) Mattermost native-dom own cost 94-100 s vs jsdom 144 s (1.5x), below the real-world target (defaults.md Performance targets): profile domSelfCpu (45-48 s) hot frames with --keep-profiles (t250's in-process Jest profiler).
- (t236, given up 2026-12-03 ~13:42, low value: 1 test) Re-snap when scroll-snap-type or snap areas change (Chromium); see tasks/t236.json.
- (t237, given up 2026-12-03 ~13:42, low value: 1 test) Vertically centred <button> content in layout (Chromium-labelled); see tasks/t237.json.
- (from t257, results/t257-a1.json; addendum to t258's list) Prototypes to land as S fixes under the fix-task flow: 425577f (skip the radio scan when a childless non-candidate node is inserted; -25% to -97% per leaf append with many checked controls; needs full gate, WPT html/semantics/forms, a test for inserted subtrees with a checked radio) and 409102a (one-slot listener list for the first listener of a type; -29% to -42% retained heap per first listener, -10% to -25% allocation on mui-material/reka-ui-core; measure a two-slot variant on a React suite); wip/perf-2-t257. Findings 3-10 (lazy style attribute M, lazy StyloDeclarations/Proxy, insertBefore with init, native hasAttribute/removeAttribute old value, captured unforgeable globals, layoutGeneration memo, crc32 code-cache check, Jest teardown walk) and the radio-scan follow-up for inserted subtrees.
- (from t257) nuxt-ui: three tests fail on main 3f35001 that benchmarks/realworld-known-failures/nuxt-ui.json doesn't list (Drawer, Modal, Slideover 'renders with description correctly': style attribute serializes pointer-events and --snap-point-height in the other order), yet the harness records exitCode 0. Two issues: a possible pass-count drop (when it started is unknown) and a harness that doesn't fail on unlisted failures.
- (t265, 2026-12-03) Vitest 5.1.2 worker keeps each whole fs-cache file (code + map + sourcesContent) alive through the sliced code/sourceMap strings (splitSourceMap); an upstream issue would let packages/vitest drop readCachedModule() (docs/design/vitest-integration.md TODO). Note only: no outward action (Vitest-issue topics don't go to the user).
- (t275, cancelled 2026-12-03 ~14:48) Record accepted runInPlace failures in the real-world JSON report separately from exitCode.
- (t265, 2026-12-03 ~14:48, user chose (ii)) Vuetify files-mode wall ~+2.5-3% vs dcde128 after t265's fix (t=1.3 in the final 8 rounds, t=2.6 in an earlier 12; 2.9% below main): recheck at release verification. If real, bisect wall with CPU own cost; if it is 8e608a0's per-file evaluation of the inlined packages, the alternative is a Node resolve hook instead of inlining (~1-2 days). Data: research/browser-mode/data/2026-12-03-t265.
- (from t271, results/t271-a1.json; addendum to t258's list, research 4d998ce, prototypes wip/perf-2-t271 ba2acb9) Mattermost own cost 1.72x jsdom on shards 1+2 (Rust 1.1% of CPU; ~21% of native-dom's own cost is Chromium-fidelity work jsdom skips). Ranked fixes: (1) focus rendering check in one native call (S, prototype ba2acb9, html-interaction isRenderedForFocus; -5 to -6%); (2) focus change bumps mutation/style version only, not the tree version (S, prototype c3f7256, document.ts _setActiveElement; -1 to -2%); (3) tick CSS animations only when observed (M, rendering.ts noteStyleMutation; fidelity risk; overlaps F11); (4) per-file environment globals on jest's Proxy target + restore scan (M+S, jest-environment; after F16/t292); (5) inline style writes three times (t257 finding 3, F42); (6) skip form named-property resync when nothing changed (S-M, forms; near F18). Together est. shards ~2.0-2.1x vs jsdom.
- (from t290, 2026-12-03, unverified) page.getByText("aaaa bbbb") (a substring of an element's text) matched nothing on native-dom in the targeting fixture; Playwright text matching is substring by default: check against Chromium, a fix task if it differs. Also: an inline containing a block child is clicked on the block child (Chromium aims at its first text fragment; native-dom getClientRects returns one union rect).
- (from t277/F01, 2026-12-03) Runtime cssom.ts loads @import rules only when /@import/i matches the text, so an escaped @\69mport isn't loaded (no crash). Low. Also: stylesheet text with thousands of nested :is( goes through Stylo's own selector parser, which F01's 256-level limit doesn't cover (t252 p03 styleNest not checked).
- (from t314, 2026-12-03) Confirmed vs Chromium: page.getByText with a substring of an element's text finds nothing on native-dom (Playwright in Chromium matches substrings); pre-existing. Also pre-existing, low: a culled inline label starting with a 0x0 checkbox then a 20x20 img (Chromium clicks the img: getContentQuads lists every leading child's quads; contentRects only looks at the first child); below-the-fold link centred at scrollY 1061 vs Chromium 1069 (likely line-height/font metrics).
- (from t309, 2026-12-03) Manual slot assignment (HTMLSlotElement.assign) is JS-only: native-core doesn't see it, so checkVisibility() and styles of manually slotted nodes are wrong on main; teach native-core manual assignment, then drop t309's hasManualSlotAssignments fallback. Also (Chromium gap): unassigned slottables and slot fallback content when the slot has assigned nodes have no box in Chromium (not focusable, checkVisibility() false); native-dom says true.
- (from t293 review of F01, 2026-12-03; all low) Runtime TreeLinks: after noteTemplateContents, a host-including walk that ends at any detached root defers to native (extra call per insert into a detached tree, Vue/Lit render paths). Cheaper: record template-contents fragment ids (Set, or the mirror's LINK_HOST for host-including walks only) and defer only at those roots; add a template probe to the screen. Low. | :lang() with a non-ASCII range differs from Chromium 158: lang='日本語' matches :lang(日本語) and lang='é-x' matches :lang(é) here; Chromium answers false for both (main aborted). Low. | :nth-child(-2147483648n+1) matches the first child; Chromium matches none (same on main). Low. | From t277: escaped @\69mport isn't loaded by runtime cssom.ts; Stylo stylesheet parsing has no selector nesting limit.
- 2026-12-03 t283 (F07) follow-ups (low): (1) t255 E:FM26's other parts still open: #formOwnerCache fields on every HTML wrapper; Tab start holding nodes strongly. (2) Animation.onfinish set after the finish timer started doesn't re-reference the timer (onfinish is a plain field); finished/addEventListener do.
- (from t310 review of t309, 2026-12-03; low) Manual-mode shadow roots (slotAssignment 'manual') with no assign() call: native-core still assigns light children by name, so focus/checkVisibility/styles follow a name slot where Chromium treats them as unassigned; and hasManualSlotAssignments is a process-global sticky flag. Both fold into t309's 'teach native-core manual slot assignment'.
- (from t282 F06, 2026-12-03) insertBefore with a pending init: add insertBeforeWithTextInit / insertBeforeWithAttributeAndTextInit mirroring the append ones (t257 finding 5); A/B before keeping (tree.rs).
- (from t282 F06, 2026-12-03) :host(...) never matches in Element.matches/closest/ShadowRoot.querySelector (y.matches(':host(.a) span') false for a connected host with class a; Chromium true). Selector engine, native-core.
- (from t282 F06, 2026-12-03) appendChildWithElementInit is no longer called by the runtime; remove the napi export (and the Vec<String> conversion) in a native-core cleanup, or keep it if another user appears.
- (from t291 F15, 2026-12-03) nativeDomBrowser() resolves Vitest's dist from config.root ?? cwd in the config hook, so `vitest --root app` from another directory fails with 'install @vitest/browser-playwright' (found while reproducing F15); resolve in configResolved.
- (from t291 F15, 2026-12-03) `commands.<unknown>` from vitest/browser returns a function; Chromium mode's commands object has only known names (returns undefined).
- (from t291 F15, 2026-12-03) isolatedFiles: no warning for a pattern that matches no file (a filtered run makes it noisy); only './' and absolute patterns were fixed.
- (from t291 F15, 2026-12-03) jest-environment teardown try/finally (O:nits) is outside this task's files; the leftovers 'notReset' check is skipped when environmentOptions.nativeDom.html is set.
- (from t291 F15, 2026-12-03) Under pool forks with a binding without layout, the error now comes from each worker's environment and names environmentOptions.nativeDom.layout rather than browser mode.
- (from t291 F15, 2026-12-03) Drop `server.fs.allow: ['/']` from benchmarks/browser-mode-configs once t291 lands (the configs then test the default).
- (from t299 review of F07, 2026-12-03) Nit: styloShadowRoots keeps a WeakRef (about 55 B) for each shadow root that is gone until the document's next style push prunes the set: 50k gone roots kept about 2.7 MB until one getComputedStyle released it. It only matters for a page that creates many shadow roots and never reads style.
- (from t299 review of F07, 2026-12-03) Transient: an animation still running when its target is removed stays alive with the target until its finish timer fires (the timer closure holds it): about 2.36 KB/op with head vs 2.10 KB/op with main for a 100 s animation. Once the timer fires, head releases it (101 B/op vs main's 1645). Chromium can collect such an animation when nothing waits for it.
- (from t299 review of F07, 2026-12-03) From t283: Animation.onfinish set after the finish timer started doesn't re-ref the timer; EventTarget.prototype.addEventListener.call(animation, 'finish', ...) bypasses the override, likewise.
- (from t214, 2026-12-03) Umbraco.UI's remaining 35 failures are not validity: uui-form getFormElement() returns null (slot assignment, 5 form.test.ts tests), radio-group focus/click/value (13), color-picker/color-swatches popover and selection (8), combobox, menu-item, tabs, breadcrumbs, button click, symbol-expand rtl.
- (from t214, 2026-12-03) formDisabledCallback is not run for insertion/removal in disconnected trees or for legend changes (WPT form-disabled-callback 'Relationship with FIELDSET', form-disabled-legend 'Changing the first legend ...'); formAssociatedCallback and formStateRestoreCallback are still never called (WPT form-associated-callback*.html).
- (from t214, 2026-12-03) :user-invalid/:user-valid never match (query/servo.rs: no user interaction tracked), for built-in controls and form-associated custom elements alike.
- (from t214, 2026-12-03) Before this landing, main 1c4af98 failed pnpm -w check (realworld-output.test.ts formatting); b3b3ce8 fixed it meanwhile.
- (from t307 review of F15, 2026-12-03; low) dependency-copies: make the transitive check order-independent in dependency cycles (compute strongly connected components, or don't cache a package's result while one of its dependencies is still being checked).
- (from t298 review of F06, 2026-12-03) Unverified, pre-existing (same on main): after el.style.color='red'; el.removeAttribute('style') on a parentless element, Chromium 158 serializes style="" and getAttribute('style') is ""; native-dom drops the attribute (null). Check whether reading el.style.cssText in the probe re-creates the attribute in Chromium before filing.
- (from t278 F02, 2026-12-03) backlog: getElementsByTagName('foreignObject') still misses parsed SVG elements (t252 r3-X1, dropped in t258); localName is now camelCase, so a native query by the adjusted name would close it.
- (from t278 F02, 2026-12-03) backlog: DocumentFragment.prototype.innerHTML still exists (t252 L11, non-standard).
- (from t206, 2026-12-03; browser profiles) ua.css comment near line 1353 says Gecko gates popover behind a pref; it is stale (Firefox ships popover). Fix with phase 2.
- (from t225, 2026-12-03) backlog: an event handler property returning false doesn't cancel the event (onclick = () => false: Chromium dispatchEvent false, native true; probe followups.mjs F1, pre-existing).
- (from t225, 2026-12-03) backlog: internally fired events go through the element's replaceable dispatchEvent (form.reset() seen by a replaced HTMLElement.prototype.dispatchEvent; Chromium none; probe F2, pre-existing); needs activation behavior moved out of the dispatchEvent overrides.
- (from t280 F04, 2026-12-03) Mattermost: AppsFormComponent > refreshNonce and hidden > should not re-apply a user value to a field that became an action button fails on main 7c3c1e5 too (not in known failures): classify or fix.
- (from t280 F04, 2026-12-03) CS14 remainder: 'webkit-transform' in style is true in Chromium (named-property quirk); Object.keys(el.style)/own descriptors differ by design (prototype accessors).
- (from t280 F04, 2026-12-03) Stylo drops background-clip: text, -webkit-line-clamp, -webkit-font-smoothing, -webkit-tap-highlight-color, -webkit-box-orient (style1 webkitPrefixed, style2 capWebkit/bgClipText); not listed in stylo-servo-gaps.md.
- (from t280 F04, 2026-12-03) Computed-style attribute setter message names the CSS property; Chromium names the attribute (marginTop).
- (from t280 F04, 2026-12-03; gotcha for docs/design/performance.md) A long loop at a module's top level makes V8 compile the bundle's whole top-level function with Sparkplug: defining ~1,600 accessors at top level kept 541 KB of baseline code per process (found by heap-snapshot diff: '(BASELINE instruction stream)'). Wrapping the loop in its own function removed it. Worth a line in docs/design/performance.md next to the dictionary-mode rule.
- (from t279 F03, 2026-12-03) Removed and reinserted at the same place (or reordered in the same parent) before a flush: the engine sees an unchanged child list, so it keeps styles and running animations, and a class change in between transitions (Chromium: no transition, animations restart). Needs the store to log reinsertions (document/mutation.rs), outside F03's files.
- (from t279 F03, 2026-12-03) CSS.supports('selector(:host(:has(a)))') and @supports selector() still answer from Stylo (true; Chromium false).
- (from t279 F03, 2026-12-03) Verify mode still doesn't check early-return no-op flushes or Web Animations keyframes (anim-T1 remainder; documented in incremental-restyle.md).
- (from t279 F03, 2026-12-03) The fuzzer moves a focused element without blurring it; Chromium's focus fixup blurs a removed focused element. Runtime behavior unverified against Chromium here.
- (from t279 F03, 2026-12-03) browser-profiles-inventory.md (d93e3d11) predates the new Chromium mentions in stylo/profile/chromium.rs (rejects_selectors, may_reject_selectors, both gated on browser_profile()).
- (from t289 F13, 2026-12-03) :host-context() still throws: the selectors crate parses :host()'s argument as a compound and drops complex selectors in a nested forgiving :is(), and a featureless host matches only :host, so it can't be desugared or added as a custom pseudo-class. Needs a selectors-crate change (low; Chromium-only).
- (from t289 F13, 2026-12-03) Chromium's scrollbar pseudo-classes after ::-webkit-scrollbar-* (::-webkit-scrollbar-thumb:horizontal) throw: the parser doesn't tell parse_non_ts_pseudo_class it follows a pseudo-element (low).
- (from t289 F13, 2026-12-03) selectors crate accepts ':nth-child(1 OF .sel)' (Chromium 158 throws) and clamps out-of-range an+b integers where Chromium matches nothing (p01: :nth-child(99999999999n+1)) (low).
- (from t289 F13, 2026-12-03) Attribute values lose lone surrogates (stored as U+FFFD), so '#\\d83d surrogateFirst' matches an id set to '\\ud83dsurrogateFirst' (WPT ParentNode-querySelector-escapes.html, one subtest) (low).
- (from t289 F13, 2026-12-03) Stylesheets (Stylo) disagree with matches() now that matches() follows Chromium: :link/:any-link on SVG <a>, SVG type and attribute names ignoring case in HTML documents, :dir(ltr) (t252 p15; X1, t251) (low-medium).
- (from t289 F13, 2026-12-03) 26 realGaps entries in tests/compat/wpt/manifest.json now pass fully but weren't touched by this change (focus-*, custom-elements/*, MutationObserver-*, form-submission, option-selected, ...): remove them in a WPT housekeeping task (low).
- (from t289 F13, 2026-12-03) query/specificity.rs and the selectorSpecificity binding export have no caller (t252 K1); left in place because removing a published binding export is an API change (low).
- (from t289 F13, 2026-12-03) Real-world medians lean +1.5% on reka-ui-core and ariakit with overlapping ranges; recheck with more runs at release verification (low).
- (from t294 review of F02, 2026-12-03) backlog (low, new with F02): createElementNS(SVG, 'clippath').cloneNode().localName is 'clipPath' (Chromium: 'clippath'). The clone has no wrapper namespace, so _localNameFor applies the SVG adjusted-name table. The same class as t278's accepted foreignobject edge.
- (from t294 review of F02, 2026-12-03) backlog (low): el.innerHTML = Symbol() sets 'Symbol(s)' instead of throwing TypeError (markupFromNullable uses String(), not ToString). Main threw a napi StringExpected error.
- (from t294 review of F02, 2026-12-03) t278's follow-ups stand: getElementsByTagName('foreignObject') for parsed SVG; DocumentFragment.prototype.innerHTML non-standard.
- (from t208, 2026-12-03) Chromium profile: Chrome reports navigator.doNotTrack null and languages ['en-US'] (Playwright Chromium probe), while native-dom reports 'unspecified' and ['en-US','en']; Chrome also exposes userAgentData. Check whether to align (task for backlog).
- (from t296 review of F04, 2026-12-03; unverified, t280 reported unchanged) import-runtime retainedBytes +~90 KB per process since 39082a3 (style accessors): t280 reported it unchanged; recheck with the screen if per-worker retained memory becomes a target.
- (from t315, 2026-12-03) Pre-existing on main, Node 26 only: the existing test 'makes window, document, location and top unforgeable, as in Chromium' fails because Node 26's vm throws on a strict-mode delete of the non-configurable location (Chromium behavior); the test expects no throw. Node 22/24 don't throw. The test should accept the throw (or expect it on 26). Not changed here.
- (from t227, 2026-12-03) Add WPT pointerlock/ (and pointerevents/ movement tests) to the manifest and record pass counts.
- (from t227, 2026-12-03) Firefox profile: Pointer Lock activation/focus rules and promise return (unverified), see the inventory's 'Added after the inventory'.
- (from t284 F08, 2026-12-03) document.write() calls after the first are parsed as separate fragments appended to body (p8 write2: '<p id=w2>a' + 'b</p>' gives <p>a</p>b<p></p>, Chromium <p id="w2">ab</p>); needs an incremental (script-inserted) parser. Not in F08's done condition.
- (from t284 F08, 2026-12-03) XMLDocument open()/write()/close() don't throw InvalidStateError (t254 L3 text); not done.
- (from t284 F08, 2026-12-03) With a global document set, new w2.Text() for another window still gets the global document (interface objects are shared by every window; per-window classes would break prototype identity). Without one, the newest open window wins, including windows the runtime makes for itself (clones, DOMParser, frames). Documented in node-lifetime.md.
- (from t284 F08, 2026-12-03) A static list's nodes moved after the list was made into another detached tree that a sweep groups can still lose their wrappers (pins hold nodes, not groups); the list keeps only its context node's group.
- (from t284 F08, 2026-12-03) NodeList proxy: a NodeList whose prototype was replaced throws 'target.namedItem is not a function' for unknown properties (tampered-2's real-gap), pre-existing.
- (from t284 F08, 2026-12-03) Base worktree /home/user/nd-base and target dir /home/user/nd-base-target were left in this container (local only).
- (from t322 F22, 2026-12-03) filter: url(#f) and marker-start: url(#k) don't parse in Stylo's Servo build (t251 cssom case 1 still differs on those two; finding 23, not in stylo-servo-gaps.md).
- (from t322 F22, 2026-12-03) E:CS13's 'first rule.style read is O(index)' (_styloPath uses indexOf) is not changed here; it belongs with F40's live rule lists.
- (from t322 F22, 2026-12-03) No real-world suite runs a speedy-mode CSS-in-JS library (MUI's Emotion uses text nodes in tests); a Griffel/Stitches/JSS suite would let insertRule cost be tracked end to end.
- (from t305 review of F13, 2026-12-03) Pre-existing (main's hand parser lowercased tags the same way): in XML documents type selectors match ignoring case: 'FOO' and 'foo' both match <Foo> and <foo> (Chromium: case-sensitive; ':not(foo)' wrongly excludes <Foo>). The indexed path compares the lowercased name through the lowercased tag index; fix by keeping the Servo path (or name, not lower_name) for non-HTML documents (low-medium).
- (from t305 review of F13, 2026-12-03) Flake 'keeps CSS transitions running across fake timers a test installs and removes' hit once more in the layout package step (already in backlog via t190/t267).
- (from t300 review of F08, 2026-12-03) backlog: document.open()/close() readyState as Chromium (loading, then complete).
- (from t300 review of F08, 2026-12-03) backlog: mutation records for nodes the open()/write() parser inserts.
- (from t300 review of F08, 2026-12-03) backlog: new Text() without a global document shouldn't follow windows the runtime makes for itself (createHTMLDocument, DOMParser, clones).
- (from t229 img loading, 2026-12-03) picture/source selection for img (5 WPT decode-picture subtests)
- (from t229 img loading, 2026-12-03) images in cloneNode/importNode subtrees start only when read (Solid templates with static src): consider a cheap trigger
- (from t229 img loading, 2026-12-03) lazy images: viewport test with layout on (3 WPT lazy tests)
- (from t229 img loading, 2026-12-03) decide whether to expose image loading as a public Window/environment option
- (from t229 img loading, 2026-12-03) lexical DateTimeComponent 6 failures (pre-existing, date-dependent) need a known-failure entry or fix
- (from t229 img loading, 2026-12-03) tests/compat/wpt/report.json on main doesn't include this task's two record changes until the next full-run refresh (pass-counts.json does)
- (from t323 F23, 2026-12-03) backlog: hit testing puts an inline formatting context root's text outside spans in the block phase, so a later block's background (negative margin) wins over it; Chromium hits the text (t253 stack-negative-margin). Needs per-root text fragment rects.
- (from t323 F23, 2026-12-03) backlog: flex and grid items paint as blocks, not atomically like inline-blocks (CSS Flexbox 'paint exactly the same as inline blocks').
- (from t323 F23, 2026-12-03) backlog: getBoundingClientRect still costs ~2.8 us at depth 500 from the runtime's ancestorScrollOffset (packages/runtime/src/dom/element.ts) walking ancestors in JS; P5's native part is fixed.
- (from t323 F23, 2026-12-03) backlog (P4 rest): a hit test still walks the whole paint order (~400-495 us at 16,000 rows); skipping subtrees by bounds is the audit's M follow-up.
- (from t241, 2026-12-03) Screen.onchange (and ScreenDetailed/ScreenDetails attributes) are still own data properties; Chromium has prototype accessors.
- (from t354 F54, 2026-12-03) langMetaDynamic (part of B:r4-L2 text, runtime, outside F54's scope list): changing an inserted <meta http-equiv=content-language>'s content later isn't applied (Chromium reprocesses the pragma on content change). Small runtime fix in html/document-metadata.ts.
- (from t354 F54, 2026-12-03) B:r4-L2 cost note: :dir() under a dir=auto ancestor rescans that ancestor's text per match (querySelectorAll(':dir(rtl)') over 3,000 descendants ~100 ms); Chromium caches. Not addressed.
- (from t354 F54, 2026-12-03) Stylo's match_element_lang still walks only lang (not xml:lang) for getComputedStyle; the query path now follows namespaces. Align if a real suite needs it.
- (from t288 F12, 2026-12-03) Runtime comment in packages/runtime/src/animations/animations.ts (syncCssAnimations, 'native-core drops it once it ends') is stale now that native-core lists filling ended animations; the logic still works.
- (from t288 F12, 2026-12-03) L8 parts outside this task's files: SharedStyleContext built in mod.rs/verify.rs/effects.rs/values.rs, the unused flush _version parameter, 'Spike' comments in napi/style.rs.
- (from t288 F12, 2026-12-03) Elements holding an ended CSS animation (fill none included) are excluded from style sharing (has_animations); measure on an animation-heavy suite if it shows up.
- (from t326 F26, 2026-12-03) closest() and querySelector result caches (runtime dom/document.ts, SelectorResultCache in selector-cache.ts) cost more than the native call on the first call after a mutation (t252 r3 S7: 0.44-0.83 us vs 0.08-0.2 us native); move them to a fixed table like SelectorMatchCache or drop them, measured.
- (from t326 F26, 2026-12-03) First querySelectorAll whose result exceeds the shared page runs the native query twice (runtime query-results.ts:136-150); keep the overflow native-side so the second call only copies (t252 r3 S7).
- (from t326 F26, 2026-12-03) Quirks-mode id/class queries walk the document when nothing matches (#nope 150 us at 7.5k elements); only a lowercase-keyed index would fix it, at a memory cost - decide whether DOMParser/no-doctype documents justify it.
- (from t356 F56, 2026-12-03) O12 package.json parts, outside this task's files: the `files` negations (!dist/**/*.test.*) never match because vp pack emits one bundle, and engines allows Node 20, which CI doesn't run.
- (from t356 F56, 2026-12-03) weak-assertions-only: page.getByRole()/getByText() in Vitest browser mode and Playwright return a Locator, which is always truthy and never throws, so `expect(page.getByText('x')).toBeDefined()` can't fail, but it is treated like Testing Library's throwing getBy*. Telling them apart needs the import source of the receiver.
- (from t324 F24, 2026-12-04) word-break: break-word doesn't parse: Stylo gates it behind the pref layout.css.word-break.break-word.enabled (gecko-only default). Layout already maps it to overflow-wrap: anywhere; enabling it is one set_pref! line in packages/native-core/src/stylo/profile/chromium.rs (Chromium supports the value).
- (from t324 F24, 2026-12-04) Monospace model: the font model uses Courier New/Liberation Mono advances (1229/2048 em); Chromium on Linux resolves monospace through fontconfig, here and usually DejaVu Sans Mono (1233/2048 em, other ascent/descent). A 14-char 12px run is 100.83 vs Chrome 101.16. Decide which Chromium setup the model targets.
- (from t324 F24, 2026-12-04) bits-ui pin-input 'ArrowLeft navigation' tests are flaky on main in browser mode (both sides fail one of them in ~3 of 4 isolated runs).
- (from t324 F24, 2026-12-04) C17 attr_px em units (replaced.rs) if a case appears where CSS doesn't override the attribute.
- (from t231, 2026-12-04) Runtime: a removed element whose finished fill-forwards animation is still referenced by the timeline isn't collected (base-ui-solid ScrollArea GC test). Memory-first: worth a task.
- (from t231, 2026-12-04) Consider dispatching all provider input (userEvent clicks, keys) as trusted, as Playwright's input is in Chromium; today only CDP input is. Needs pass-count runs on all projects.
- (from t231, 2026-12-04) Touch event cancelability: Chromium makes touch events non-cancelable without a blocking listener; the package can't see passive listeners. A runtime query for non-passive touch listeners would close it.
- (from t231, 2026-12-04) DataTransfer drag data store modes (protected during dragover, read-only during drop) and effectAllowed 'uninitialized' are missing in the runtime.
- (from t357 F57, 2026-12-04) A:cssom-23's missing tests (8: @IMPORT threads test, media::carry on strings/custom properties/selectors, supports(pointer-events)/not (resize), nested selectorText, insertRule scaling, uppercase names, url(#c) computed, font-family 'sans-serif') were not added: docs-only task. Some belong to t340/t341, which are fixing those findings.
- (from t357 F57, 2026-12-04) D02 code option not taken: uncaught errors still don't reach a console passed to new Window({ console }); docs now say so.
- (from t357 F57, 2026-12-04) t340 (supports) and t341 (media) may change the pointer-events/supports paragraphs and t352 (F52 tables) the table list in layout-precision.md; each should update those lines when it lands.
- (from t357 F57, 2026-12-04) README links to research-branch data return 404 to unauthenticated clients while the repository is private.
- (from t341 F41, 2026-12-04) Sheets always use the screen media type; under settings.device.mediaType 'print' only matchMedia and <style media>/<link media> see print (pre-existing).
- (from t341 F41, 2026-12-04) Stylo compares media lengths as floats, Chromium in 1/64 px layout units: (min-width: 1280.01px) is false on a 1280px viewport (Chromium true). Stylo serializes (min-width: 0) as (min-width: 0px).
- (from t341 F41, 2026-12-04) A dark prefersColorScheme setting doesn't make a 'light dark' page's used color scheme dark (page_color_scheme_is_dark assumes the light preference).
- (from t341 F41, 2026-12-04) Device settings are synced per style flush and per window creation through one thread-local; sheets parse with the settings of the last synced window (pre-existing).
- (from t341 F41, 2026-12-04) media1.mjs api/winProps probes (MediaQueryList constructor, addListener(null), styleMedia) are out of this task's scope and still differ.
- (from t341 F41, 2026-12-04) Consider adding css/mediaqueries to the WPT manifest (292/397 now).
- (from t319 F19, 2026-12-04) Runtime classList.toggle with 31 classes costs ~5.6 us (DOMTokenList parsing in JS) against 0.42 us for the native class write: a runtime follow-up.
- (from t319 F19, 2026-12-04) Class index removal from the oldest entries of a list shared by tens of thousands still moves the list (6 us at 80,000); an order-keeping O(1) removal needs another structure (memory cost).
- (from t281 F05, 2026-12-04) Decide whether to install reportError as a Vitest/Jest global (React's default onUncaughtError/onRecoverableError would then fail tests as uncaught); measure with bench:real before changing.
- (from t281 F05, 2026-12-04) Event handler properties don't get the default-passive flag (onwheel on window): existing decision in event.ts, unverified against Chromium.
- (from t281 F05, 2026-12-04) Object.prototype.toString of a document is '[object Document]' where Chromium says HTMLDocument (pre-existing).
- (from t318 F18, 2026-12-04) Focus moves log a State change for the whole old and new ancestor chains, and a State change on a stateful element still recomputes every form state: 4.1 ms per focus flush with 6400 buttons and inputs (was 7.7 ms). A separate focus change kind in the style log would skip the sweep.
- (from t318 F18, 2026-12-04) matches()/querySelectorAll() call forms::form_states_for with a fresh FormCache per element, so querySelectorAll('option:checked') over a large select is still quadratic; a per-query cache would fix it (F43's area).
- (from t318 F18, 2026-12-04) sync_node's added-children list uses Vec::contains on the old child list, O(n^2) for appends to long lists (seen while reading, not measured).
- (from t285 F09, 2026-12-04) Attr nodes: attr.value and setAttributeNodeNS() write the stored value before calling setAttributeNS(), so the record's oldValue is the new value (t-mo-ns 'Attr node NS'); fix in attribute-nodes.ts.
- (from t285 F09, 2026-12-04) Other MutationObserver gaps vs Chromium seen in t254's reviewers/r4 probes, outside F09: a childList record for innerHTML '' on an empty element, table/select insertion records, MutationRecord addedNodes/removedNodes as NodeList with prototype accessors, setAttribute('xlink:href') on an existing namespaced attribute.
- (from t285 F09, 2026-12-04) Time the observed-path change on Testing Library waitFor suites (slices, A/A) if the batch review wants suite numbers: the microbenchmark shows about +10% on appendChild/setAttribute/textContent with an observer on the same document.
- (from t285 F09, 2026-12-04) bits-ui pin-input ArrowLeft tests are flaky in browser mode on both sides (6/10 runs fail); unrelated to F09.
- (from t340 F40, 2026-12-04) CS14 items outside this task's files: Object.keys(el.style) and constructible CSSStyleDeclaration (css/style-declaration.ts, F34's area), constructible MediaQueryList/CSSStyleValue/StylePropertyMap; MediaList still extends Array (Array.isArray true).
- (from t340 F40, 2026-12-04) CSSKeyframesRule[i] indexed getter (needs a Proxy on the rule); CSSScopeRule.start/end; insertRule('@namespace ...', 1) after a style rule throws HierarchyRequestError where Chromium throws InvalidStateError.
- (from t340 F40, 2026-12-04) Grid used values (grid-template-columns/rows as track sizes): needs track sizes from native layout (M).
- (from t340 F40, 2026-12-04) Pre-existing layout fractions seen by the CS12 probes: a sub-pixel border (0.4px) lays out as 0.39px where Chromium snaps to 1px; width/height/auto margins with a percentage padding come out 1/64 px off (300.016px vs 300px); the native bottom inset of a relative box can be 1/64 off (-32.4391 vs -32.4375).
- (from t340 F40, 2026-12-04) Remaining supports differences are Stylo gaps (now listed): accent-color, text-wrap, display: -webkit-box, -webkit-line-clamp, anchor-size(), selector(::-webkit-scrollbar), font-tech()/font-format(), uppercase carried names ('(RESIZE: BOTH)', finding 10, F42).
- (from t340 F40, 2026-12-04) CSSNestedDeclarations.style is a detached copy (Stylo's deep clone shares those blocks), so writes don't reach the cascade, as with CSSFontFaceRule.style.
- (from t340 F40, 2026-12-04) Real-world peak PSS on a CSS-in-JS suite (mui-material) against the parent wasn't run; batch review t413 may want one slice.
- (from t321 F21, 2026-12-04) body link/vlink/alink not mapped: needs a document-level link color that a[href] reads (Chromium's text_link_color); small task if wanted.
- (from t321 F21, 2026-12-04) lh/rlh under line-height: normal stay 0: Stylo's Device::calc_line_height hard-codes 0 with no hook; needs a Stylo patch (recorded in stylo-servo-gaps.md).
- (from t321 F21, 2026-12-04) Chromium on Linux resolves generic monospace to DejaVu Sans Mono (0 = 1233, x 1120, cap 1493 units) while layout and now ch/ex/cap use Courier New's (1229/1082/1349): monospace 13px 10ch 78.01 vs 78.27. Aligning needs layout's mono table split; recorded in stylo-servo-gaps.md.
- (from t321 F21, 2026-12-04) Gaps recorded in stylo-servo-gaps.md (Stylo servo can't express): display ruby/ruby-text, MathML display math/math-style/font-family math, contenteditable -webkit-line-break: after-white-space. Closed <details> children keep display:none (layout hides them that way; Chromium reports block).
- (from t321 F21, 2026-12-04) Float serialization: Chromium prints 84.53125 as 84.5312, Stylo as 84.5313; ex at 13.333px differs by 0.015% (Chromium measures x-height from glyph bounds).
- (from t328 F28, 2026-12-04) location.hash changes alone still grow RSS by ~1 KB each (100k hashes: +94 MB RSS, heap +0.2 MB); not the selector cache, not investigated.
- (from t328 F28, 2026-12-04) Window named properties are not served from a prototype-chain object as Chromium does (a shared proxy above Window.prototype gets no receiver in its has trap; one below it puts every Window.prototype read behind a proxy); recorded in defaults.md.
- (from t339 F39, 2026-12-04) D7 (Playwright stable wait): taking it lets presses/releases always re-hit-test as Chromium and fixes F:I03 and the mousedown layout-shift case; measure per-action cost on Vuetify and bits-ui first.
- (from t339 F39, 2026-12-04) Mouse offsetX/offsetY: Chromium rounds the fractional offset (49 for clientX 50.5 on a 2 px border); native-dom uses the floored clientX (48); ui-events.ts needs the fractional position.
- (from t339 F39, 2026-12-04) Touch pointers (input/touch.ts) keep their own implicit capture and ignore the runtime's capture state (hasPointerCapture(touchId) false during a touch; setPointerCapture doesn't retarget).
- (from t339 F39, 2026-12-04) I14 leftovers: hover/selectOptions/upload/wheel await providerLatency() twice (also dispatchCommand); __vitest_hover resolves its selector twice; userEvent.pointer (__vitest_pointer) has no handler. Eager browser chunk +4.1 KB (batch t420 may A/B Preact peak PSS vs 36c33ffa).
- (from t287 F11, 2026-12-04) M3 (F37) is visible more often now: element.animate() on a transitioned property starts CSS transitions and their events whenever frames run (t251 c14 0/4, was 2/4 only because no frames ran).
- (from t287 F11, 2026-12-04) t255 anim2 transitionNewElement differs from Chromium on main e8c6298 with or without this change (it matched on d41253b): an element appended before requestAnimationFrame gets styled by the frame step before the callback, so a change in the callback transitions; Chromium doesn't.
- (from t287 F11, 2026-12-04) A <style> inserted inside a subtree (innerHTML) before any style read marks its document as animating only when a read pushes it; an ontransitionend-style content attribute alone doesn't make frames observed (documented limits).
- (from t287 F11, 2026-12-04) Layout geometry reads flush styles without moving the animation time first (styles at the engine's last time); pre-existing, noticed while tracing.
- (from t330 F30, 2026-12-04) FM16 autofocus: flush autofocus candidates at the rendering step, once per document (window.ts rendering step + an insertion trigger).
- (from t330 F30, 2026-12-04) FM24: focus() on a keyboard-focusable scroll container (layout).
- (from t330 F30, 2026-12-04) FM25: CSS named/functional colors in color inputs; decide whether script-dispatched input events stop counting as user edits once vitest fill()/userEvent dispatch trusted events (t339 area).
- (from t330 F30, 2026-12-04) Form named getter should include <img name> elements (f1-form formElementsAndNamed, extra probe formElementsImage).
- (from t327 F27, 2026-12-04) selectedcontent only reflects parsed markup; updating it when the selection changes needs the runtime's select code (customizable select).
- (from t327 F27, 2026-12-04) setHTMLUnsafe()/parseHTMLUnsafe(), the streaming/positional insertion methods and Trusted Types are recorded WPT gaps (missing APIs).
- (from t327 F27, 2026-12-04) :host:has() over shadow-tree elements in subject position fails 16 subtests (css/selectors/invalidation/host-has-shadow-tree-element-at-subject-position.html).
- (from t327 F27, 2026-12-04) document.title differs from Chromium for a <title> in <body> and for NUL/markup inside <title> (r2 d01 head_stuff_in_body, nul_doc, style_title_textarea) - runtime, not in F27.
- (from t327 F27, 2026-12-04) html5ever M11 bugs: upstream report held (outward action); a patched crate only if the user wants it.
- (from t327 F27, 2026-12-04) Stale realGaps entries for files that now pass on main (css/selectors focus-display-none-001, focus-visible-017*, has-with-nesting-parent-containing-complex, option-disabled-when-ancestor-changes, several custom-elements files) were left in place: not this task's.
- (from t327 F27, 2026-12-04) Branches to delete (cloud proxy may refuse): wip/perf-2-t327, wip/perf-2-t327-r1, wip/perf-2-t327-r2, wip/perf-2-t327-r3, wip/perf-2-t327-r4.
- (from t317 F17, 2026-12-04) native-core layout: document scrollable overflow ignores absolutely positioned boxes (a page whose only tall content is position:absolute can't scroll).
- (from t317 F17, 2026-12-04) Range getBoundingClientRect/getClientRects and caretRangeFromPoint with layout (D11, feature task).
- (from t317 F17, 2026-12-04) window.onscroll/body.onscroll handler forwarding as Chromium (ev_win probe).
- (from t317 F17, 2026-12-04) structuredClone of DOMRect/DOMPoint/DOMMatrix/DOMQuad (serializable in Chromium).
- (from t317 F17, 2026-12-04) ResizeObserver.prototype.takeRecords exists and ResizeObserverSize is constructible (Chromium has neither); IntersectionObserver scrollMargin/delay/trackVisibility absent.
- (from t317 F17, 2026-12-04) Unexplained WPT gain: dom/nodes/MutationObserver-transient-registered-observers.window.js 'observe() stops observing subtrees removed from a removed subtree' passed on the full run at 30e9cd38; not recorded.
- (from t303 R3, 2026-12-04) frameCheckAfterRead is consumed only in computedStyleFor: a layout read (getBoundingClientRect) that first pushes animating sheets the hooks missed (a <style> inside innerHTML) schedules no frame, so the animation's events don't fire (fails on main too).
- (from t417 review, 2026-12-04) WPT runner (packages/bench/src/wpt/worker.ts:119) runs scripts cloned into selectedcontent a second time; skip scripts that aren't parser-inserted originals (or inside selectedcontent) so selectedcontent-parser-script-runs-once reflects the runtime.
- (from t417 review, 2026-12-04) ElementInternals.shadowRoot doesn't see a closed root made by attachShadow() in a custom element constructor (pre-existing; WPT element-internals-shadowroot).
- (from t417 review, 2026-12-04) A sandboxed iframe without allow-scripts keeps scripting on (noscript parses as text) - unverified which WPT test uses it (packages/runtime/src/html/embedded.ts:296).
- (from t417 review, 2026-12-04) getHTML's shadow-root serialization path omits the is value of a customized built-in (pre-existing, minor).
- (from t207 Firefox profile, 2026-12-04) Firefox truncates computed font sizes to 1/64 px (13.3281px, 18.7188px); the Servo build keeps 1/60 px. Needs a Stylo change or device hook (largest remaining probe gap).
- (from t207 Firefox profile, 2026-12-04) Stylo 0.24 canonicalizes family-name syntax (csswg-drafts#5846); Firefox 157 keeps it as written, so quoted names read unquoted in the Firefox profile.
- (from t207 Firefox profile, 2026-12-04) Phase 3: runtime colon-less pseudoElt (chromiumPseudoEltWithoutColon) for Firefox. Phase 4: layout/replaced.rs textarea overflow adjustment and control sizes per profile.
- (from t207 Firefox profile, 2026-12-04) ua.css and ua-firefox.css share rules by copy: a shared-rule change needs both files (recorded in browser-profiles.md).
- (from t207 Firefox profile, 2026-12-04) Delete wip/perf-2-t207 and wip/perf-2-t207-land (cloud proxy may refuse remote deletion).
- (from t427, 2026-12-04) @custom-media definitions naming a device setting keep the settings they were parsed with (documented in docs/design/stylo-servo-gaps.md); native-core has no CSSOM hook to set them again.
- (from t427, 2026-12-04) Device settings are thread-global in native-core: two windows with different settings read alternately make every read re-sync, advance the CSS version and re-walk their sheets' media (t287's reparse had the same ping-pong). Rare; a per-engine setting in native-core would remove it.
- (from t427, 2026-12-04) Refresh tests/compat/happy-dom/upstream-report.json on main (see gotchas).
- (from t286 F10, 2026-12-04) innerHTML runs disconnectedCallback of the old children before connectedCallback of the new ones; Chromium runs the new ones' connected first (t254 r4 t-ce-disconnect2 'host.innerHTML' line). Pre-existing.
- (from t286 F10, 2026-12-04) Insertion still scans only light-tree '-' names for upgrade candidates (custom_element_candidates), so a defined-but-unupgraded element inside an inserted subtree's shadow tree isn't upgraded on insertion. Pre-existing, low.
- (from t286 F10, 2026-12-04) Scoped custom element registries aren't implemented; only the window's define() skipping such shadow roots is.
- (from t286 F10, 2026-12-04) Add a web-component suite (Lit or Shoelace) to the real-world harness so custom element memory has a real-suite check.
- (from t429, 2026-12-04) reka-ui-core, nuxt-ui and vueuse (Node mode) are other Vue suites that could show the jsdom-calibrated double-rAF pattern after b6d5b5c's per-callback microtask checkpoint; not run.
- (from t429, user's "Yes" 2026-12-04 ~06:12) Opt-in jsdom-style frame mode: no microtask checkpoint after each rAF callback, for Vue suites calibrated to jsdom that await a double-rAF helper before Transition finishes (docs/migration.md documents the Chromium behaviour). Design decision first.
- (from t428, 2026-12-04) Prune the ~95 realGaps entries in tests/compat/wpt/manifest.json whose files now pass fully (a node one-liner over report.json lists them), and make the WPT runner warn about such entries.
- (from t428, 2026-12-04) setHTMLUnsafe() with declarative shadow roots (Chromium 158 attaches them in fragment parses through it); native-dom doesn't implement setHTMLUnsafe yet.
- (decisions.md 2026-12-04 ~07:05 (the user's "Yes" to the report session's reclassification), group 3) F49 Computed-style reads for pseudo-elements, hidden subtrees and nodes outside the flat tree: full brief in tasks/t349.json on coord/perf-2 (cancelled task).
- (decisions.md 2026-12-04 ~07:05 (the user's "Yes" to the report session's reclassification), group 3) F52 Table layout: zero unvisited boxes, anonymous boxes, captions, rowspan, widths, fixed layout, collapse: full brief in tasks/t352.json on coord/perf-2 (cancelled task).
- (decisions.md 2026-12-04 ~07:05 (the user's "Yes" to the report session's reclassification), group 3) F53 Recursive tree walks as loops (serialize, textContent, cloneNode, normalize): full brief in tasks/t353.json on coord/perf-2 (cancelled task).
- (decisions.md 2026-12-04 ~07:05 (the user's "Yes" to the report session's reclassification), group 3) F55 XML: parsererror documents, attribute scanning, processing instructions, XMLSerializer escapes: full brief in tasks/t355.json on coord/perf-2 (cancelled task).
- (decisions.md 2026-12-04 ~07:05 (the user's "Yes" to the report session's reclassification), group 3) F58 native-core cleanup: dead exports and code, unneeded unsafe impls, missing store tests: full brief in tasks/t358.json on coord/perf-2 (cancelled task).
- (decisions.md 2026-12-04 ~07:05 (the user's "Yes" to the report session's reclassification), group 3) F59 Runtime cleanup, the four-path mutation test, public surface: full brief in tasks/t359.json on coord/perf-2 (cancelled task).
- (decisions.md 2026-12-04 ~07:05 (the user's "Yes" to the report session's reclassification), group 3) F60 Classify the 41 unclassified Element Web and n8n failures against Chromium 158: full brief in tasks/t360.json on coord/perf-2 (cancelled task).
- (from t325, 2026-12-04) Taffy upstream candidates (outward action, not done): flexbox passes the available cross size as a stretched item's known cross size while measuring its flex base size even when not definite (worked around in layout/tree.rs stretch_measure_without_definite_height); flexbox treats an aspect-ratio-transferred cross size as definite (flex-ar-div 100 vs Chromium 75; pre-existing).
- (from t325, 2026-12-04) Default text input clientWidth 181 vs Chromium 177.
- (from t325, 2026-12-04) <button style='overflow:hidden'> in a line uses its bottom margin edge as baseline; Chromium keeps its text baseline (inline.rs scroll-container rule).
- (from t325, 2026-12-04) Images without a loaded image use width/height attributes as natural size (Chromium: img without src 0x0 once CSS overrides both sizes); video with only a width attribute 100x100 under max-width:100% vs Chromium 100x150.
- (from t325, 2026-12-04) A legend laid out in the fieldset border after a floated first legend doesn't make room for the float (layout-precision.md).
- (from t325, 2026-12-04) AGENTS.md gotcha: after a rebase that brings new native-core napi methods, run pnpm -w build before the gate (jest-environment fails with 'X is not a function').
- (from t209/t438, 2026-12-04) Add css/css-animations, css/css-transitions and web-animations to the WPT manifest and record their pass counts.
- (from t209/t438, 2026-12-04) No animationiteration while script runs a CSS animation at a playback rate other than 1; a reversed CSS animation without backwards fill shows its first keyframe at currentTime 0.
- (from t438, 2026-12-04) element.animate() animations still settle finished on their own host timer, not in the frame's checkpoint as Chromium 158 does.
- (from t438, 2026-12-04) Outside rendering steps the document timeline follows the clock; Chromium keeps the last frame's time until the next frame.
- (from t438, 2026-12-04) Style screen probe +47 JS bytes per op (2644 -> 2691, class toggle + getComputedStyle) across t209 + the timeline pin; cause not found; time within spread.
- (from t438, 2026-12-04) Refresh base-ui-solid's recorded browser-mode baseline: main now fails the same 12 tests every run (CheckboxIndicator no longer flaky).
- (from t337, 2026-12-08) CSS animations' and transitions' effect.getKeyframes() still return [] (needs a native API listing the @keyframes rule's or the transition's keyframes).
- (from t337, 2026-12-08) native-core computes script keyframe values through the cascade, so clamped properties (opacity) clamp before compositing: WPT web-animations combining-effects/clamping-001.tentative.html fails 8 of 12 (6 -> 4 passing after t337, which now applies keyframe-level composite: add; the parent passed 2 by accident).
- (from t337, 2026-12-08) Hold the document timeline between frames outside rendering steps (also t438's follow-up): needed for style reads with 1,000 running animations to stay ~1 us on the real clock (4 ms now).
- (from t337, 2026-12-08) DocumentTimeline.duration is undefined (Chromium null); animate() with timeline: null plays as running (Chromium idle).
- (from t337, 2026-12-08) Re-time el.animate().cancel() (20 -> 29 us measured under load; keyframes now go through a Stylo declaration block).
- (from t333, 2026-12-08) formAssociatedCallback (and formStateRestoreCallback) are never called: form-associated-callback*.html, form-upgrade-reactions.html, fa5 probe. Needs form owner change tracking for form-associated custom elements (insertion/removal walks now visit them as candidates; form attribute and form id changes remain).
- (from t333, 2026-12-08) Event listeners and scripts run during an operation (focusout during a removal) have no reaction barrier: their attribute changes' reactions run when the operation ends, not on return (recorded in docs/design/custom-elements.md).
- (from t333, 2026-12-08) Markup parsed into detached trees other than innerHTML (insertAdjacentHTML/outerHTML on detached elements, createContextualFragment) is still constructed when first wrapped rather than upgraded at the setter's end.
- (from t333, 2026-12-08) Pre-existing probe diffs left: upgrade of a clone misses attributeChangedCallback for a namespaced observed attribute (p6-ce ceLifecycle); createElement keeps attributes a failing constructor set (ceCtorReturnsOther); new HTMLElement()/undefined subclass constructors don't throw (HTMLElement-constructor.html); disabledFeatures belongs to F44 (t344).
- (from t332, 2026-12-08) An iframe nested in an inserted subtree (light or shadow) never fires load and gets no browsing context until read; Chromium loads every connected iframe in the inserted shadow-including subtree. Blocks moveBefore-shadow-root.html's slot-state subtest (now a timeout).
- (from t332, 2026-12-08; owned by the ecosystem harness session session_018ogydcQFxvtkVBi6zVyGvw since ~09:08) lexical b753a6ad DateTimeComponent.test.tsx: 8 tests fail on main be2f490 (unlisted, not from t332); reproduce, bisect or record as date-dependent known failures.
- (from t332, 2026-12-08) Adopting a shadow host keeps the shadow root's adoptedStyleSheets from the old document; Chromium's handling of constructed sheets across documents was not checked.
- (from t332, 2026-12-08) notifyCustomElementAdopted walks and wraps the whole adopted subtree (walkWrappers) when custom elements are in play; it could use native custom element candidate ids as t333's walks do.
- (from t332, 2026-12-08) XMLSerializer of a DOMParser XML document omits the XML declaration Chromium writes (<?xml version="1.0"?>); pre-existing, seen in the PI probe.
- (from t332, 2026-12-08) Pre-existing probe diffs left: adoptNode(template).content.ownerDocument is the main document (D12 default: no separate inert document); after adoption, a checked+indeterminate checkbox matches :checked where Chromium's probe returned false (same on main).
- (from t338, 2026-12-08) Handler attributes: setting the attribute back to the exact value it had after a property set is not noticed (lazy detection; documented in internal-state.md). A full fix needs a JS hook on every attribute change path, including parser-created attributes.
- (from t338, 2026-12-08) <body>/<frameset> on* attributes and properties for window events (onload, onerror, ...) are not forwarded to the window (pre-existing).
- (from t338, 2026-12-08) EV07 item 3 partly remains: a bubbling dispatch with wrapped ancestors costs ~3.1 us vs ~1.1 us non-bubbling at depth 20 (per-entry eventListenersFor/_resolveEventPathEntry); one pass collecting entries with listeners could close it.
- (from t338, 2026-12-08) e1.mjs clickMethodEvent still differs (click() event's button -1 vs 0 and a flag), pre-existing, not part of F38.
- (from t430, 2026-12-08) native-core keys attributes by qualified name only, so two attributes with one qualified name in different namespaces can't coexist (7 real gaps in dom/nodes/attributes.html, getAttributeNames with foo/FOO/dummy1:foo). Needs (namespace, localName) keys with a prefix in the store.
- (from t430, 2026-12-08) Live NamedNodeMaps refill fully whenever any element's Attr records change (global attributeNodesVersion); a per-element counter would let setAttribute on an element with records leave other maps alone.
- (from t430, 2026-12-08) window.HTMLFormControlCollection (sic) and HTMLOptionsCollection are aliases of HTMLCollection: form.elements/select.options report constructor HTMLCollection where Chromium has HTMLFormControlsCollection/HTMLOptionsCollection.
- (from t430, 2026-12-08) NodeList.prototype.forEach/values/[Symbol.iterator] and HTMLCollection.prototype[Symbol.iterator] are native-dom's own functions, not Array.prototype's (kept: Array's through the proxy were ~9x slower); iterators toString as [object Object].
- (from t430, 2026-12-08) splitText on a CDATASection returns a Text node (Chromium: CDATASection).
- (from t344, 2026-12-08) window.queueMicrotask (and possibly other Window methods) throw when called without a receiver, e.g. new Promise(queueMicrotask); Chromium accepts it (globalThis). Fix task: bind or fall back to the window.
- (from t344, 2026-12-08) Add shadow-dom/ to the WPT manifest's folders with classifications (14487/15234 subtests pass there on 9bb42e1; remaining gaps: slot fallback in flattened assignedNodes (slots-fallback.html 0/13, slots-outside-shadow-dom, slots-fallback-in-document), imperative-slot-api.html argument checks (3), focus-navigation needing testdriver, slotchange-customelements.html (fails on main too, not investigated)).
- (from t344, 2026-12-08) assignedNodes({ flatten: true }) ignores fallback content and slots outside shadow trees (WPT slots-fallback.html 0/13); pre-existing, outside t344's scope.
- (from t344, 2026-12-08) Scoped custom element registries: createElement's customElementRegistry option now only keeps the window's definitions from applying (attachShadow disabledFeatures, upgrades); a real scoped registry remains unimplemented.
- (from t344, 2026-12-08) adoptNode(shadowRoot) doesn't throw HierarchyRequestError (t254 p1b adoptShadow), pre-existing, clone/adoption area (t332).
- (from t344, 2026-12-08) runtime animations.test.ts 'keeps the timeline's time through a frame's callbacks' (t438) flaked once under load (5/5 alone).
- (from t432, 2026-12-08) Option selectedness by insertion order (HTML insertion steps / 'ask for a reset'): two parsed <option selected>, disabling or prepending the selected option; would pass ~14 more WPT subtests without losing the 16 'first' passes. Size L (t251 M2's last rows).
- (from t432, 2026-12-08) Formless radio group stylesheet staleness: 3 rows in t251 dynamic-states/dynamic-states2 (remove/insert outside a form, moving the box out, name change) still differ in the stylesheet only (matches() right) on main f7f2d65; A:forms-M3 was F18's, so F18 left these.
- (from t432, 2026-12-08) Text-control Selection API: getSelection() doesn't reflect a focused input's selection (toString, rangeCount, anchor = parent, type Range); select()/setRangeText('select')/setSelectionRange fire one select event where Chromium fired three; setRangeText(..., 'select') direction 'none' vs Chromium 'forward' (t255 ED04 rows; html-interaction.ts/range.ts).
- (from t432, 2026-12-08) focus() on an editing host doesn't place the caret at its start (Chromium does, with selectionchange); edits and selectAll emulate it lazily.
- (from t432, 2026-12-08) Contenteditable formatting commands (execCommand bold/italic/createLink/formatBlock/styleWithCSS, queryCommandEnabled true in Chromium) remain t211's.
- (from t432, 2026-12-08) Browser-mode eager module bytes +1.8 KB in commands.js (fill.ts's clear/paragraph logic); could move clearByDelete/editableLines behind keyboardSession() if the byte budget matters.
- (from t441, 2026-12-08) WPT dom/nodes/NodeList-static-length-getter-tampered-{1,2,3}.html are recorded as fail '(harness)' (worker timeout) but pass in a quiet container (main 9bb42e1 and after), so a full WPT run reports them as 3 unexpected passes depending on load; reclassify them as load-dependent.
- (from t441, 2026-12-08) bench:real prints every failing test, accepted runInPlace known failures included, once any test fails unexpectedly: report only the unexpected ones (owned by the ecosystem harness session if it touches packages/bench).

- 2026-12-08 t450 review minor findings (main d01a2e3; results/t450-a1.json): t450-m1 Adopted custom elements in a document without a browsing context miss connectedCallback on append()/prepend() and attributeChangedCallback; t450-m2 adoptNode(shadowRoot) doesn't throw HierarchyRequestError; across documents it half-moves the shadow tree; t450-m3 Adopting a shadow host keeps the shadow root's adoptedStyleSheets; t450-m4 Elements parsed into a detached tree before define() are constructed on their first wrap after it
- 2026-12-08 t451 review minor findings (main 278c955; results/t451-a1.json): F3 importNode of createElementNS(SVG, 'lineargradient') camel-cases localName; F4 slot.assign() doesn't invalidate the cached event path; F5 NamedNodeMap stale after an adoptNode round trip; F6 setAttributeNS(null,'TYPE'|'POPOVER') lowercases and also reflects; F7 createElementNS(HTML, mixed-case name) serializes lowercased; F8 window named property stays 'in' window after its element is removed; iframe name gives the element; F9 createElementNS(ns, name, null) throws off the lowercase-HTML path; F10 NodeList/HTMLCollection method identity and forEach this; F11 select.options toString is HTMLCollection; form.elements.namedItem('r') !== elements.r for radio groups
- 2026-12-08 t447 follow-up: Touch presses don't set :active (Chromium sets it on tap-down); :hover never matches (the input layer tracks hover but doesn't mirror it into matching).
- 2026-12-08 t452 review minor findings (main 278c955; results/t452-a1.json): navigator.languages fresh unfrozen array per read (8c46dec); navigator accessors non-enumerable, for-in lists none (8c46dec); fromElement/toElement wrong for mouseleave (2ddebcc ui-events.ts:293); WheelEvent ignores wheelDeltaX/Y init (2ddebcc :407); document.anchors/embeds match non-HTML elements (d2a5068 document.ts:895,899); bar props not [Replaceable] (3cd84a0 window-members.ts:66); new interfaces are accessors not data props; cancelAsync own enumerable so Vitest installs it as a global (3cd84a0/73611a6); FontFaceSet.check/FontFace descriptors unvalidated (3cd84a0); cookie expiry follows mocked Date.now (22f5385 document.ts:786); replaceWith(html, comment) on a document's element succeeds where Chromium throws HierarchyRequestError (5a4af80); F12 pre-existing: null DOMString inits -> '' not 'null', non-finite doubles accepted, altitudeAngle, Window attributes on prototype
- 2026-12-08 t457 review minor findings (main c537a38): oxlint-plugin weak-assertions-only treats a non-computed class method/field key named like a helper as a call of it (packages/oxlint-plugin/src/shared.ts:303 isValueReference; pre-existing)
- 2026-12-08 t453 review minor findings (main c537a38): t453-1 Script Animation pending play/pause completes on a host task, not at the next frame: `ready` resolves before the frame's; t453-2 effect.updateTiming() on a CSSAnimation/CSSTransition changes getComputedTiming() but not computed style; t453-3 A CSS animation that script listed in the creating task fires animationstart one frame early; t453-4 Element.getAnimations({subtree:true}) lists script animations on pseudo-elements that don't exist
- 2026-12-08 t455 review minor findings (main c537a38): t455-F2 Toggling document.designMode leaves matches(':read-write') and computed styles stale; t455-F3 input.size = 0 doesn't throw IndexSizeError; t455-F4 <body>'s window-reflecting event handlers aren't forwarded to the window
- 2026-12-08 t456 review minor findings (main c9a4b85): F1 form.reset() makes the option it selects 'dirty', so a later selected attribute on another option no longer se; F2 Unselecting a sibling marks it dirty (pre-existing, same root as F1); F3 Pre-existing select/form/pointer-capture gaps seen in the probes (not caused by these fixes)
- 2026-12-08 t470 review minor findings (main ca1d4e5): F1 An ended animation held at its end doesn't resume when its timing grows (iteration count or duration); F2 getComputedStyle on an element inside display:none ignores its CSS animation; F3 Removing and reinserting an animated element in one task keeps its animation; F4 A light child that becomes unassigned keeps its ::slotted style, and manual slot assignment is ignored by styl; F5 Style fuzzer seeds 139 (no moves) and 191 (moves) still fail
- 2026-12-08 t471 review minor findings (main ca1d4e5): t471-1 Running CSS animations ignore @keyframes edits that remove keyframes: rename away, or keyText leaving no 100% ; t471-2 Form/radio states stay stale in style (matches() is right) after an attribute change on another element moves ; t471-3 SVG transform presentation attribute is not mapped
- 2026-12-08 t472 review minor findings (main ca1d4e5): F1 CSSImportRule.supportsText is empty when the condition tests a carried property value; F2 Carried property names in @supports / @import supports() conditions serialize lowercased; F3 insertRule parses media features with the last-synced window's device settings; F4 @import with layer() doesn't apply and reports layer() as its media
- 2026-12-08 t473 review minor findings (main ca1d4e5): t473-2 <slot dir=auto> in a manual-assignment shadow root reads host children by name; t473-3 A null-namespace and an XML-namespace xml:lang attribute can't coexist (store keys attributes by qualified name); t473-4 MediaQueryList 'change' doesn't fire when the device settings change
- 2026-12-08 t466 review minor findings (main ca1d4e5): F3 Fieldset subtracts the legend's margin that block layout already collapsed; F4 Fieldset leaves scrollable overflow and abspos static positions from before the legend shift; F5 Legend placement only for display:block fieldsets; F6 Legend width capped at the fieldset's available width; F7 iframe/embed/object take a natural ratio from width/height attributes; F8 A scroll container's offset survives a move unless something is focused; F9 shadowRoot.innerHTML skips the removal scroll reset; F10 Scrolling a display:none element wipes the kept offset; F11 scrollTo(x, undefined) / scrollBy(x, undefined) scroll nowhere; F12 Hit testing: clipping ignores border-radius, contain:paint, and transformed clippers; positioned inl; F13 position:fixed inside a transformed ancestor scrolls with the viewport
- 2026-12-08 t468 review minor findings (main 5f93e0aa87388a664f91ca42026b74c892e059a3): R1 CSS animation finish()/cancel()/currentTime leave computed style and layout stale until another style change
- 2026-12-08 t469 review minor findings (main a4aeb6f): F3 A collapsible space before an out-of-flow child at the end of a line isn't trimmed; F4 elementFromPoint between two line fragments of an inline returns the block, not the inline; F5 layout-precision.md says rotateY() is taken as a rotation about z; rotateX()/rotateY() match Chromiu
- 2026-12-09 jest-environment map-retention backstop (--retain-maps-for-n-gc=0): its benefit after t478+t482 is unmeasured (t478: ~8% before t482). Possible later task: same-container A/B on current main, Mattermost + Mantine, with/without, 3 runs; remove it if no measurable difference. User: not now (2026-12-09 ~05:00).

## From t506 (/simplify test environments), 2026-12-09

- OUTSIDE (runtime): nativeDom option validation (known names browser/layout/url/html, removed timers, defaults url/html) is written in jest-environment, vitest node/environment.ts and runtime createWindowGlobals; a runtime/internal checkNativeDomOptions/parseEnvironmentOptions would make it one place.
- OUTSIDE (runtime): vitest node/environment.ts keeps a ~350-name global list (hostCompatKeys/additionalKeys) that duplicates runtime register-globals.ts; export the runtime's list. The ECMAScript built-ins in it look unused (skipped by hasSameOwnValue) - confirm by dumping installed keys before removing.
- OUTSIDE (runtime): window install duplicated between jest-environment installWindow and vitest installWindowGlobals (defaultView redefinition, isClassLike/isClassLikeName, self-name lists differ: frames only in Jest, window/top only in Vitest; Jest defines location by hand vs installUnforgeableLocation).
- Perf, needs screen/measurement: vitest-internals readCachedModule reads each fs-module-cache file at least twice (once to find the separator, again for code); keeping the first buffer until the first code read changes retention timing of a memory-tuned path (4.7 MB/worker note).
- Perf: __vitest_hover resolves the selector twice (waitForSelector, then actionable); pass the found element to actionable's first attempt.
- Perf: testing-library-cleanup adapterModules rescans the whole module graph whenever its size changes; scan only new entries.
- Perf (main process): dependency-copies reads each package.json up to 4 times; reuse-pool isListedFile recompiles globs per call (isolatedFiles only).
- Perf (lint): no-real-delay builds memberChain up to 3 times per call; weak-assertions-only runs calleeName + split + up to 5 regexes per non-expect call.
- Timing, medium risk: hover/selectOptions/upload/wheel/drag/CDP input await providerLatency() and dispatchCommand awaits another - two real macrotask yields per action where click has one; needs browser-mode bench before changing.
- Unverified simplification: browser/vitest-internals.ts installRunnerState's `w.window ?? w` and the second __vitest_browser_runner__ assignment look redundant (window === globalThis under the native-dom env), and currentTestPath's state.current.file.filepath fallback may never run under Vitest 5; left as is.
- Tests: captureHostErrors is copied verbatim in vitest/src/index.test.ts, jest-environment/src/index.test.ts and runtime window.test.ts; ~12 vitest index tests repeat the setup/teardown try/finally (a withEnvironment helper).

## From t503 (/simplify svg + events), 2026-12-09 (unverified against Chromium)

- SVGTransformList lacks consolidate() and createSVGTransformFromMatrix() (d3-interpolate's parseSvg calls consolidate())
- SVG onbegin/onend/onrepeat (members.ts): re-set adds a listener without removing the old, null removes nothing, attribute handler compiled with new Function per call and never registered; use defineEventHandlerAttributes
- MediaQueryList onchange has no listener slot (always runs after addEventListener('change') listeners); MediaQueryListEvent drops bubbles/cancelable/composed and throws on a null init; an AbortSignal removal doesn't call #watchResize
- SVGAngle newValueSpecifiedUnits/convertToSpecifiedUnits write a 'turn' suffix for UNKNOWN/UNSPECIFIED (Chromium: no suffix / NotSupportedError)
- SVGMatrix.inverse() doesn't throw InvalidStateError for a singular matrix
- ownerSVGElement/viewportElement accept any element named svg in any namespace, case-insensitively
- init*Event methods (initStorageEvent, initMessageEvent, initMutationEvent, initTextEvent, initTimeEvent) set fields during dispatch; initMutationEvent skips & 0xffff, initTimeEvent skips | 0
- MutationEvent constants are own instance fields plus writable statics
- SVGAnimatedNumber/Integer error messages start with a literal 'TypeError: ' and the integer one says 'float'
- handlerOutsideSlot runs target['on'+type] for any type on non-node targets (custom EventTarget subclasses' onfoo properties run as handlers; Chromium runs only IDL handlers)
- SVG crossOrigin setter writes 'null' for null and the getter isn't normalized as an enumerated attribute
- BlobEvent doesn't require its data member

## From t499 (/simplify native-core core), 2026-12-09

- Dead #[napi] bindings with no caller in packages/ (API removal, not done here): hasCustomElementCandidate, setNodeIteratorPointer, elementsById, matchesSelector, uncompiled closest, selectorSpecificity, disableScripting, appendTextChild, setElementNamespace, appendChildWithElementInit (t282 abandoned it); uncompiled querySelectorAll is test-only.
- cargo check --no-default-features fails (napi/tree.rs uses stylo::forms under a stylo-gated import; query.rs AttributeList::contains_key in the non-stylo control_disabled branch), so every #[cfg(not(feature = "stylo"))] fallback in napi/ and query.rs is unbuildable: make stylo non-optional and drop them, or fix the gates. Redundant inner #[cfg] gates in napi/cssom.rs, style.rs, layout.rs.
- DocumentStore::set_text_content on a Text node skips ranges_replace_data (live ranges not moved as 'replace data' requires) and fails with InvalidParent on a Comment; only tests reach it today.
- document_order_by_filter's mask maps CDATA sections to SHOW_TEXT (0x4) while node_type/node_iterator_step use SHOW_CDATA_SECTION (0x8); JS only passes 1 today.
- link_mirror clear() zeroes the wrapped and pinned words but not the grouped word; safe only while grouped implies wrapped (low confidence).
- query.rs subtree_smaller_than's doc said 'fewer than limit' but it is true at exactly limit (doc now says 'at most'); first_match and visit_matches thus differ by one in when the index pays off. Harmless heuristic.
- serialize_node_into still recurses once per tree level (text_content no longer does); a very deep appendChild-built tree could overflow a worker's stack. Unverified.
- Without stylo, El::checked (query/servo.rs) looks up selector_form_state twice.
- Review nits, left as is: window_named_properties now ends the walk instead of returning InvalidParent if a node below root had no parent (unreachable under the tree invariant); element_by_id's compare_tree_order climbs about 3x depth for nested duplicate ids vs 2x before, but without the two Vec allocations per comparison.
- Outside this area: layout/caret.rs child_index and is_inclusive_descendant duplicate document/ranges.rs child_index and is_inclusive_ancestor_of; stylo/forms.rs tree_root duplicates root_node; stylo/state.rs could iterate selector_focus by reference if selector_focus_ids returned a slice.

## From t505 (/simplify runtime top-level), 2026-12-09 (bugs unverified against Chromium)

- Efficiency, outside area: characterData writes (dom/node.ts:245, :311) read the old value whenever any observer exists; add a plan/deliver pair like planAttributeMutation so it is read only when an interested observer wants characterDataOldValue (testing-library waitFor observes characterData without old values).
- Efficiency, outside area: CustomElementRegistry #version always equals #definitions.size; dom/document.ts's _hasCustomElementDefinitions cache could call registry._hasDefinitions() directly and both _version and the cache could go.
- Efficiency, outside area: _wrapCreatedHTMLElement (dom/document.ts) could tell createHTMLElementWrapper the element is fresh (no 'is' attribute) to skip the native read; createSVGElementWrapper repeats #localNames lookup and lowercasing, and svgElementInterfacesByLowercase is derivable from SVG_ADJUSTED_TAG_NAMES.
- Efficiency, needs verification: customElementReactsToAttribute returns true for every 'disabled' write once a document has definitions, forcing the slow attribute path; notifyDisabledAttributeChanged only acts on hyphenated names and fieldset.
- Efficiency, needs the screen: per-node WeakMap/WeakSet side tables (custom-element-definitions elementDefinitions, custom-element-candidates) could become symbol-keyed fields per performance.md.
- Efficiency, needs measuring: register()/Jest window read window.BroadcastChannel/MessageChannel/MessagePort/WebSocket through additionalWindowGlobalNames, loading undici per process (host-globals estimates ~20 ms); skip untouched host globals as the Vitest environment does.
- Efficiency, needs timing: tree-links isConnected duplicates #isInclusiveAncestor's hot loop (~25 lines).
- Duplication, outside area: html-constants VALID_INPUT_TYPES / VALID_REFERRER_POLICIES duplicated by inputTypes (html/form-controls.ts:20) and referrerPolicies (html/image-loading.ts:150); HTML/SVG/XML namespace constants redefined in about a dozen other files; Symbol.for('isValue') still defined in dom/node-helpers.ts:373 and inline in html/html-element.ts:259 (which also reimplements storeElementIsValue with an enumerable property); flatParent could move from layout/scrolling.ts to dom-utils.ts.
- Duplication, outside area: jest-environment repeats register-globals' window-member walk and the option-name lists; window-options' console/consoleProvided pair encodes one fact (consumer window/window.ts:1134); VirtualConsolePrinter._clear only forwards to clear() (caller html-interaction.ts:720); custom element definition lookup has three copies (lifecycle, wrapper-factory, dom/document.ts) that disagree on precedence (see bug list); leaveCustomElementReactions ignores its level (callers in dom/node.ts); definitionForConstructor allocates per construction (caller html/html-element.ts).
- Possible bug: popover/dialog ancestor walks (top-layer, layout/scrolling flatParent) use the public assignedSlot getter, which skips closed shadow roots; events/active-state.ts uses assignedSlotFor(node, false) for this reason.
- Possible bug: url-elements anchor URL parts resolve against document URL instead of baseURI, and href='' gives null parts.
- Possible bug: XMLSerializer's void list (document-io.ts) lacks basefont, bgsound, frame, keygen; serializedXmlTagName rewrites createElementNS(SVG, 'clippath') to clipPath; DOMParser doesn't validate the type enum (Chromium throws TypeError).
- Possible bug: wrapper-factory gives the 'is' value precedence over an autonomous definition named by the local name; customElementDefinitionFor and the HTML Standard do the opposite.
- Possible bug: failed custom element state is keyed by (document, id) and lost on adoption; walkWrappers reads childNodes with plain _wrap and may construct a defined element mid-walk; attachInternals lacks Chromium's is-value/no-definition/state checks; isFormAssociatedCustomElement reads the constructor's live static.
- Possible bug, low: history push/replaceState don't structured-clone state; RemotePlayback is constructible; TimeRanges has own toString/toLocaleString; history converts url with String() twice; window-reset splits rel on \s rather than ASCII whitespace; mutation ancestorIdSets cache isn't keyed by document (native fallback path after adoption); several toLowerCase calls on names should be asciiLowercase.

## From t497 (/simplify native-core stylo), 2026-12-09

- Perf idea: engine/sync.rs sync_node finds added children with Vec::contains, O(n*m) per child-list change.
- Outside area: forms.rs following_below duplicates DocumentStore::following_within (document/node_iterators.rs, private; widening it to pub(crate) removes ~20 lines); stylo::is_connected duplicates DocumentStore::is_connected.
- Outside area: the default (no layout) build warns that StyleEngine::viewport and forms::is_editing_host are unused (callers are layout-only); cfg-gate them.

## From t502 (/simplify runtime layout/animations/css), 2026-12-09

- Move nodeIdOf (layout/rendering.ts) next to documentOf in internal-symbols.ts and use it for top-layer.ts nativeId (outside area).
- requireArguments exists in dom/node-helpers.ts and css/cssom.ts (plus missingArguments in style-declaration.ts, and the same message hand-written in dom-matrix setMatrixValue, CSS.supports and FontFaceSet.check): move one copy to errors.ts (a leaf module) and use it everywhere; css/ importing node-helpers risks a cycle.
- Efficiency candidates, to screen/time before landing: usedStyleValue (layout.ts ~442) runs ~6 checks and a regex before returning null for most properties on every getComputedStyle read (one Map<name, kind>); observers layoutIntersectionEntry recomputes root bounds, the rootMargin split and the viewport clip per target per step; usedTransform runs layoutBindingFor twice and nativeFor allocates {binding, id, version} per call; StoredLayoutBox.transformed allocates a tuple per read; styloBindingFor builds a size string per call to compare.
- runAnimationTick: syncCssAnimations(document, true, now) sorts its result (compareDocumentPosition per pair) though the frame discards it; skipping the sort is only observable to a compareDocumentPosition spy. Decide whether that counts as behavior.
- Left deliberately: usedTransform local units vs layoutUnits (differ for -0), observers paddingBox vs scrolling scrollport (different size sources), the cssomClientSize/layoutClientSize prelude merge, the style-declaration missingArguments guards (hot path), the DOMMatrix 6/16 dispatch duplicate (private field vs valuesOf).

## From t500 (/simplify runtime dom/window), 2026-12-09

- Internal paths call page-visible methods (patched methods see them): document.body setter (replaceChild/appendChild), Document.cloneNode -> importNode, _ownedStyleSheets (document.ts and shadow-root.ts) and childFrameElements via public querySelectorAll (also costs a NativeNodeList+Proxy per rendering-step read).
- Needs a decision (reflection-visible): Text/Comment/ProcessingInstruction redeclare CharacterData's 7 members (Chromium has none on the subclasses; only Text's data setter differs); Element redeclares previous/nextElementSibling identical to Node's mixin copies; childElementCount/first/lastElementChild/querySelector(All)/getElementById are copied in Element, Document and DocumentFragment and could come from the mixin tables.
- Efficiency, screen first: DocumentFragment #setInnerHTMLWithContext wraps every old and new child for custom-element notifications even with no definitions (guard with _mayRunCustomElementReactions after checking define-later upgrades); createElementNS has no HTML fast path (Preact creates every element through it); event path / textContent caches allocate a new WeakMap per mutation version; getHTML with shadow roots walks subtrees at every level (quadratic); Window constructor always scans link/meta/style; #append/#replaceChildren build 3 arrays and 2 closures per call; _insertBefore re-checks the reference node's parent that ensurePreInsertionValidity already checked.
- Outside area: events/event.ts requireArgument duplicates requireArguments; html-interaction.ts, range.ts, top-layer.ts, animations/animations.ts and events/event.ts re-capture host timers instead of importing window/host-timers.ts; namespace URI constants redefined in about 11 files; html-interaction.ts has two more copies of the retarget loop (retargetToTreeOf, retargetInto); custom-element-lifecycle.ts open-codes construction suppression; html-fragment.ts markupFromNullable could serve the CharacterData data setters under a neutral name.

## From t510 (register globals), 2026-12-09

- Pre-existing, possible bug: unregister() restores a saved original as a plain writable data property, so a Node accessor global (navigator on Node 21+) comes back as a data property. Saving Object.getOwnPropertyDescriptor in recordOriginalGlobal would restore it exactly and also avoid running lazy getters (the undici load README line 75 and decision D8 of the t258 audit describe); revisit D8 before changing.
- Possible bug, low: resetWindow doesn't delete own innerWidth/innerHeight values a [Replaceable] assignment left on a reused window (jest-environment and register() both forward assignments to the window), so a Vitest reuseWorkers run that assigns innerWidth in one file sees it in the next. Check whether the Vitest environment reuses windows that way.

## From t507 (SVG parsing), 2026-12-09

- Attribute-backed SVGPoint/SVGMatrix/SVGTransform sync paths (#syncFromAttribute with getAttribute) have no callers that pass getAttribute: dead code

## From t508 (docs), 2026-12-09

- Closed by t508: t205 (docs link check committed as pnpm -w docs:links) and t179's user-event docs item.
- The @next install commands in every README and the new guides 404: npm has only latest=0.0.10 (backlog t200). They work once 0.0.11-next.1 is published; agents.md tells agents to stop if there is no next tag.
- Not run: pnpm exec playwright install chromium / the Chromium-classification route in agents.md (relies on migration.md's split-by-file-name config, verified at cbad2366); --environment=happy-dom (only the jsdom form was run).
- README's WPT and benchmark numbers are dated by commit (a06134b, 134257f) and weren't remeasured.

## From the ecosystem session's browser-mode retiming vs Chromium (d15b0b3), 2026-12-09, awaiting the user

Ratio Chromium/native-dom (below 1 = native-dom slower): Preact 0.75 (0.82 at 134257f, different run), Umbraco.UI 0.76, base-ui-solid 0.86, VueUse 0.93, Vuetify 0.97, Bootstrap 1.24, bits-ui 1.71. Peak PSS 0.4-0.75x Chromium. Data: research branch research/browser-mode/data/baselines/d15b0b30....json.
- Preact: per-file fixed cost (loadRuntime ~39 ms/file + Window setup); A/B 134257f vs d15b0b3 in one run before bisecting.
- Umbraco.UI: Lit DOM work (readLayoutBox/layoutGenerationOf ~0.4 s each, Stylo computed style, _wrap, element reactions).
- base-ui-solid: style and layout reads from positioning code (inline style setProperty, styloComputedStyleFor, readLayoutBox).

## From t511 (Stylo bugs), 2026-12-09

- control_css_animation (css_animations.rs) keys the animation set by slot index (OpaqueNode(index+1)) without checking the generation; harmless while the runtime only passes live wrapper ids, but a stale id would reach the slot's next node's set.

## From t509, 2026-12-09

- collect_select_options (native-core) does not stop at an hr while ownerSelectOf and stylo option_select do (select > hr > option built via DOM): check Chromium and align.

## From t504 (/simplify runtime forms/attributes/ranges/collections), 2026-12-09

- Perf (needs screen/timing): Range boundary comparisons make 2-3 native compareDocumentPosition calls per comparison (inSameTree + isFollowing + swapped recursion) and walk ancestors; one call's bits answer all, pass it from setStart/setEnd/Selection #select.
- Perf: selectionStart/selectionEnd reads go through getHTMLElementState, which marks the element Stylo-dirty (queueMicrotask + native setControlState) though only selection fields change; add a no-style accessor for syncSelectionForCurrentValue/setSelectionToEnd/updateSelectionAtomically/textareaChildrenChanged.
- Perf: proxy->target WeakMaps for DOMTokenList, NamedNodeMap and NodeList/HTMLCollection (one surviving ephemeron per list); a module symbol answered by each handler's get could replace them (screen it).
- Perf (observable, matches Chromium): Range instances get 4 own constant fields plus an enumerable Symbol.for("ownerDocument"); constants belong on Range.prototype.
- Perf: optionSelectedness looks up the option-list cache twice per option.selected read (React updateOptions).
- Perf: aria*Elements getters recompute the attribute name and create per-element state on a plain read.
- Outside t504's area (t501's html/ and others): html/html-element.ts #toggleBooleanAttribute duplicates html-helpers' toggleBooleanAttribute; top-layer.ts captures its own hostSetTimeout; inputValueAsNumber's element parameter is unused (caller html/html-element.ts); mediaTimeRange only wraps createTimeRanges (callers html/media.ts); dom/character-data.ts isTextNode and dom/shadow-root.ts isShadowIncludingInclusiveAncestor duplicate character-data-utils/dom-utils; HTML/SVG namespace constants redefined in html-interaction, attributes, forms, table-helpers, collections.

## From t498 (/simplify native-core layout/parser), 2026-12-09

- Possible panic (likely unreachable for HTML): sink create_pi whose fragment takes a freed slot would panic in mark_ignored's new_node_slot
- Cleanup: compute a Tag enum once per element in build::collect and carry it in Child::Element (replaces repeated local_name lookups and makes is_replaced_name/classify share one list)
- Cleanup: fold LBox bools (out_of_flow, line_if_empty, fieldset, rendered_legend) into a BoxFlags bitset and have same_inputs compare build outputs as a whole
- Cleanup: Rect helpers (border_box, offset_rect, client/padding-box size) for ~10 hand-built rects in mod.rs/hit.rs/inline.rs; a space_and_border_box helper for span geometry in mod.rs/hit.rs; named LayoutUnit rounding helpers (trunc_unit, floor_unit, ...) in text.rs keeping each epsilon; Replaced::is_list_box/is_text_control/ratio_only methods; tests helpers (Doc::hit, parser tests select/id)
- Perf (needs a measured A/B per performance.md): memoize anonymous_box_style and without_aspect_ratio per build keyed by Arc pointer; store field_sizing_content per box instead of interning a Name and serializing per replaced::compute; pool children_of Vecs and avoid collecting a span's children twice (has_block_descendant then inline_walk); reuse float_hazard and scratch Vecs across carry_over; a VMetrics stack in inline compute; a reusable break_lines buffer for min/max-content; Cow control_text; flatten table compute's per-call child clones; skip compute_origins when root_clean and the viewport is unchanged; input type lowercase and viewBox Vec allocations in classify
- Outside scope: document.rs layout_reads_attribute could be a const list defined in layout/ with debug_asserts in attribute reads; stylo/forms.rs attr duplicates DocumentStore::attribute; stylo/engine/values.rs hard-codes ua.css option 1.2em/1px and replaced.rs +18.0 mirrors ua.css indent (label them); parser.rs ParseOutput wraps one Option<StoreError>; computed_values sets three Cells per call

## From t501 (/simplify runtime html/editing/platform), 2026-12-09

- Outside area: delete now-unused defineIDLConstants (idl-reflection.ts); share isAsciiWhitespace (idl-reflection.ts vs image-loading.ts); move requireArguments/toDOMString into errors.ts so platform.ts can use it without a cycle (setDragImage, range.ts, document-io.ts inline copies); one windowBoundConstructor for XHR/FileReader/document-io window subclasses; move liveElementChildren from html/script-running.ts to collections.ts (only dom/ uses it); document.ts execCommand/queryCommandEnabled could route on a shared formatting-command set (removed dead FORMATTING_COMMANDS); html-interaction.ts isAttributeBackedInputType/isTextSelectionInputType allocate arrays per call -> module Sets; inputTypeOf helper for ~30 .type.toLowerCase() reads; table-helpers.ts misplaced JSDoc and duplicate HTML_NAMESPACE; mutateElementHrefUrl closures (url-elements.ts); CookieEntry.expired derivable (document.ts); readStylesheetFor helper shared by document-metadata/resource-loading (after t513).

## From t515 (SVG lengths), 2026-12-09

- lh/rlh resolve to 0 under line-height: normal, in SVG lengths as in all CSS lengths: the Stylo font-metrics gap in docs/design/stylo-servo-gaps.md. Chromium gives 1lh 18 at 16px.
- SVGLength numbers aren't float32: Chromium's valueInSpecifiedUnits for 0.1 is 0.10000000149011612, and value clamps huge lengths (1e21 -> 33554428).

## Backlogged 2026-12-09 ~08:50 by the user's rule "only the ones real projects hit" (verified or suspected Chromium differences no real-world suite or common library is known to hit)

- t514: see tasks/t514.json brief.
- t523: see tasks/t523.json brief.
- t527: see tasks/t527.json brief.
- t531: see tasks/t531.json brief.
- t532: see tasks/t532.json brief.

## From t516 (Preact browser mode), 2026-12-09

- Young generation in browser mode: the largest per-file lever left (GC about 42 ms per file in Preact's workers; the retiming worker measured nativeDom()'s 32-64 MB semi-space at 11.84 -> 11.31 s for +37 MB PSS on Preact). defaults.md keeps it off for Vuetify's +340 MB peak PSS. A smaller starting semi-space (for example 4-8 MB) might take most of the load-phase scavenges for a fraction of the memory; it needs Vuetify, Umbraco.UI and base-ui-solid PSS and wall before any default changes (t517/t518 territory, memory-first).
- Runtime top-level evaluation (11.8 ms per worker, about 1.5 MB allocated) grows with every feature: installInterfaceTags defines Symbol.toStringTag on about 400 prototypes per worker (2 ms, 190 KB) and defineStyleAttributes builds about 1,600 accessors (1.5 ms, 0.5 MB). Making tags part of the class definitions, or building the style accessors from fewer closures, is a broad refactor with a few ms per file at stake; worth a task only together with a budget for per-file load (for example a screen counter for import-runtime jsAllocatedBytes in CI).
- Exit-time full GC: native-dom workers end with a 5-7 ms Mark-Compact ('external finalize; GC in old space requested') once undici or webstreams are loaded next to the runtime (a plain worker or the runtime alone doesn't). Off the load path, but CPU every file pays on a busy 4-core run; cause not identified (timeboxed).
- Vitest's inlined browser setup graph (@vitest/browser context, locators, expect-element and @native-dom/vitest/browser, about 300 KB) compiles without a code cache in every worker: 9.9 ms per worker; a prototype vm code cache took it to 6.4 ms. Not pursued: it needs a vm.runInThisContext patch and the V8 < 13.7 code-cache miscompile hazard applies to code native-dom doesn't check at build time.

## From t524, 2026-12-09

- Optional (only if a real project hits it): land e237a86 (keyword maps) and 93191e6 (StaticRangeInit conversion) from wip/perf-2-t524; both passed the full gate and WPT with 6aed6c9's parent fix.
- Pre-existing (review): DOMTokenList.forEach and NodeList.forEach replace an undefined/null thisArg with the window, so a strict-mode callback sees window (Chromium: undefined / null).
- Pre-existing (review): Range/StaticRange Node checks duck-type nodeType, so {nodeType: 1} passes where Chromium throws.

## From t522, 2026-12-09

- Pre-existing: an element in a connected shadow tree that gets an id through setAttribute becomes a window named candidate (element.ts installs on isConnected, which is shadow-including), so `"id" in window` is true though the lookup excludes shadow trees, and removing its host leaves the name (the removal walk doesn't enter shadow roots). Install names only for document-tree elements.
- Without external buffers (Electron) removedWindowNamesFlag is null, so every mutation in a document with a named element calls takeLostWindowNames (one napi call per bump). Mutation calls could report a pending flag instead if Electron matters.
- Removal of a non-leaf subtree from a detached parent in a watched document now walks to the root (is_connected) first; no screen or timing was run (a behavior fix with no allocation on that path). Worth a bench screen if removal-heavy suites move.
- The cross-realm-callback-report-exception named subtests (dom/nodes MutationObserver, custom-elements, intersection-observer, resize-observer) ran but failed in this container, so they're recorded under fail; t512/t524 reported them passing. Check whether they flip between runs or environments.

## From t529 (platform), 2026-12-09

- Below the real-project bar, Chromium-confirmed, fixes with regression tests ready on wip/perf-2-t529-full (cd4da78, based before 46c1c71; cherry-pick the relevant hunks): Permissions.query rejects instead of throwing; Clipboard.read new array; FormData get/getAll/has convert name once and 'FormData Iterator' iterator objects without return(); XHR send(document) serialization + Content-Type, progress in bytes (and upload total in bytes), a request generation counter so open() during send() drops the old fetch, open() fires readystatechange only when the state changes, abort() ends a sent request UNSENT and leaves an unsent one OPENED (Chromium 0 and 1; native-dom 4 and 0); navigator.languages one frozen array.
- Not a bug to fix: Permissions.query returns a new PermissionStatus per call in Chromium; native-dom keeps one per name on purpose because tests deny a permission by setting status.state (platform.test.ts clipboard denial).
- Non-node EventTargets (FileReader, XHR, WebSocket, ...) run on* property handlers after all listeners; Chromium runs them in their registration slot (onload set before addEventListener runs first). Nodes already use defineEventHandlerAttributes slots; non-node targets use plain fields.
- document.cookie ordering: Chromium lists longer paths first (at /foobar/baz: 'q=1; y=1; d=1; p=1; r=1; s=1'); native-dom keeps creation order. Keying cookies by path needs a per-document cookie URL fixed at load (Chromium's doesn't follow pushState: o=1; path=/other stays hidden after pushState('/other/x')), else deleting a cookie after pushState/setURL would miss it.
- Pre-existing, from review: XHR decodes text as UTF-8 regardless of charset/overrideMimeType; FileReader.readAsText ignores its encoding argument; XHR total uses encoded Content-Length while loaded is decoded (gzip).

## From t513, 2026-12-09

- Possible bug from t500 (insertBefore's fragment fast path lacks the custom-element candidate marks and #rethrowAppendMutationError that appendChild's has): not reproduced. customElements.define() after an insertBefore of a contextual fragment upgrades both elements, as with appendChild. Merging _appendChild into _insertBefore is still open.
- native-dom never loads an iframe's src document, so WPT files that wait for an iframe's onload now complete and fail on the frame's content (frames[0].doParse in domparsing; moveBefore iframe-document-preserve's cross-origin cases) instead of timing out.
- Chromium fires load for a stylesheet link even when an earlier iframe's load handler removed it during the same insertion; native-dom's link load task requires the link to still be connected.
- iframes in a new Window's initial markup now create their frame Window during construction (about:blank fires load synchronously, as in Chromium). That costs a Window per iframe in options.html; no suite measured here has one.
- dom/nodes/NodeList-static-length-getter-tampered-1/2/3 (CPU-bound loops, meta timeout=long) time out under the 10 s runner limit on main and head alike.

## From t525, 2026-12-09 (Chromium-confirmed, below the real-project bar)

- Bug (Chromium mismatch, parsing): tabindex is tested with /^\s*[+-]?\d+/ in html-interaction isFocusableArea and sequentialTabIndex: Unicode whitespace (\u00A0, \u000B) and out-of-long-range values (99999999999) make an element focusable; Chromium gives tabIndex -1 and no focus. Use idl-reflection parseHTMLInteger plus the long range. The SVG tabIndex getter (svg/members.ts) has the same out-of-range gap (Chromium: rect tabindex=99999999999 -> -1, svg a -> 0); reflectedLong fixes it. A tested patch is on wip/perf-2-t525's history (commit bcb2809).
- Bug (Chromium mismatch, parsing): html-interaction isFocusableArea trims the input type before comparing with "hidden"; Chromium treats type=" hidden" as a focusable text input. Drop the trim (forms.ts is right).
- Bug (Chromium mismatch, parsing): step parsing: input-values allowedValueStep (Number.parseFloat, trimmed any) and native-core validity::allowed_step (js_parse_float, trimmed any) must both change together to StepRange::ParseStep's rules: valid floating-point number (isValidNumberValue / is_valid_number), any matched untrimmed and ASCII case-insensitively. Chromium: step=" 2" value=1 -> no stepMismatch; step=" any" value=0.5 -> stepMismatch. Tested patch in bcb2809 (wip/perf-2-t525 history; js_parse_float becomes dead).
- Bug (pre-existing): a details element's toggle event is queued only by the open setter (html/html-element.ts); Chromium fires toggle on setAttribute('open') too (1 event after a task). Once fixed there, activateDetailsForClick should toggle the open attribute, not the page-overridable property (Chromium HTMLDetailsElement::ToggleOpen; a page-defined open getter/setter doesn't stop a summary click from opening it).
- Check (Chromium mismatch, unverified scope): in Chromium a click on a text input inside <a href=#y> follows the link (location.hash becomes #y), while forms.ts hasActivationBehavior gives every non-hidden input activation behavior, so native-dom stops at the input.

## From t526, 2026-12-09

- Layout: floats among list-box rows: reused blocks keep a stale float context (verify panics); one-line fix + test on wip/perf-2-t526-deferred (1dbd6fc, reuse.rs shares). Rare in real pages
- Layout: legends follow justify-self where Chromium 158 follows text-align (fieldset text-align:center centres the legend in Chromium, not in native-dom); fix + test + doc edits on wip/perf-2-t526-deferred (1dbd6fc, fieldset.rs)
- Layout: an empty list box is 6 px wide in native-dom, 2 px in Chromium (an empty drop-down is 22 px in Chromium)
- Layout (pre-existing, from review): drop-down select widths omit Chromium's group indent for grouped options and the option's text-transform; option labels include <script> text (Chromium's option text skips script and SVG script)
- Docs: browser-profiles-inventory.md cites layout/replaced.rs line numbers that were already stale on main (e.g. :167 now points into a different function)

## From t528, 2026-12-09

- Real per Chromium 158, left under the 'only the ones real projects hit' bar (probe: research/t528/probe.mjs on wip/perf-2-t528, Chromium vs native at 67f9ceb): undo pruning: `history.undo.length % 32` never hits 0 once the stack is capped at 1000 (length stays 1000), so steps of disconnected elements are no longer dropped (memory only; use a counter). | Selection.modify in designMode: <p>ab<span contenteditable=false>XY</span>cd</p>, caret after 'ab', modify(move,forward,character): Chromium designMode=on -> ('cd',0) (skips the non-editable span), native ('XY',1); editingScope ignores designMode and non-HTML elements (editingHostOf in editing.ts handles both). | popoverTargetAction: attribute 'SHOW' -> Chromium 'show', native 'toggle' (ASCII case-insensitive keyword). | HTMLInputElement.type: type='chec\u212Abox' (KELVIN SIGN) -> Chromium 'text', native 'checkbox' (forms.ts get type uses toLowerCase; canonicalInputType is ASCII). | select.value = {toString} calls toString per option: Chromium 1 call, native 2. | select.selectedIndex = v (IDL long): Chromium NaN->0, 1.5->1, 2.9->2, -0.5->0, Infinity->0, 4294967297->1; native NaN->1 and Infinity->1 (ignored), 1.5->0, 2.9->0, -0.5->-1, 4294967297->-1. | defineHTMLElementForwarders: methods are named 'value' with length 0 (Chromium select/0, setRangeText/1, setSelectionRange/2, setCustomValidity/1, add/1, remove/0); accessors named getForwardedHTMLElementProperty (Chromium 'get value'/'set value'); textarea textLength getter named 'get'. | Error messages: textarea.setRangeText(x,5,2) says 'on HTMLInputElement' (Chromium HTMLTextAreaElement); checkbox setRangeText lacks "type ('checkbox')"; button.popoverTargetElement = {} says HTMLInputElement (Chromium HTMLButtonElement). | title text: SVG/XHTML title with Text 'a', CDATA 'b', Text 'c' -> Chromium document.title 'abc', native 'ac' (titleTextContent skips CDATA; CDATASection is a Text). | fieldset.elements misses form-associated custom elements: Chromium [input, x-face, object, output], native [input, object, output] (form.elements includes it). | class A extends HTMLElement defined with extends:'input': new A() -> Chromium TypeError 'Illegal constructor', native constructs an <input>; createElement('input',{is}) -> Chromium plain HTMLInputElement (upgrade throws), native an A; same for extends:'div'.
- WPT dom/nodes: NodeList-static-length-getter-tampered-1/2/3 time out (harness TIMEOUT, 'worker did not finish'; ~125M NodeList index reads) in this container on main's own runtime too (checked with main's packages/runtime/src at 6135d9d, same release binding), though c996282 recorded them as passing: they are timing-dependent; either reclassify them as timing-sensitive or keep their record out of pass-counts.
- From /code-review (pre-existing, not changed here): forms.ts submissionUrl uses `formaction || action || URL`, so action=' ' submits against the base URL and formaction='' falls through to the form's action (Chromium: document URL); share formActionUrl (t525's file). resolveUrlAgainst parses without a base for about:/data: bases, so in an about:blank document a href='' / '#x' reflect '' / '#x' (Chromium about:blank, about:blank#x) while a.pathname uses about:blank. <script src=''> is skipped without the error event Chromium fires.

## From t530, 2026-12-09

- One element's simultaneous transitions fire transitionrun in a different order: native-dom opacity then color, Chromium 158 color then opacity (transition: color 100ms, opacity 100ms, both started by one style update). The order comes from the native transition set's iteration in settle_animations; Chromium's rule (transition-property order or property name) unverified.
- Chromium 158 fires animationcancel before transitioncancel when one task cancels a transition on a button (transition: none) and an animation on a later div; native-dom orders by element (transitioncancel first). Not covered by tests.
- Chromium 158 fired no transitioncancel when a read-applied class removal reversed a transition that the previous frame's restyle had started (only run, start); native-dom not checked for that case.
- Parsed inline style attributes with transitions (innerHTML '<div style="transition: ...">') may still not mark the document as may-animate until a style read; check whether cc769b6f covers them.

## Realm per test file (t534 research), not shipping — 2026-12-09

User: "i don't want to ship it since user can't migrate it with some reasons". Prototype and data on wip/perf-2-t534; results/t534-a1.json has the numbers (0.39-0.49x wall, identical pass counts on Preact/VueUse, 1.8-2.5x peak PSS), the cross-realm hazards (toThrow(Class), toStrictEqual on runtime arrays, toBeInstanceOf(Promise)) and the cost (setupVM 1-2 days; realm correctness 1-2 weeks). Revisit only if those migration blockers are solved.

## From t535 (:dir()), 2026-12-09

- Style: a text or value change under a dir=auto element doesn't restyle what :dir() matched there (Chromium 158 restyles: prepending a Hebrew letter to <div dir=auto> turns #e:dir(rtl) red). It needs either an ancestor walk on each child-list change or a 'sheets use :dir()' flag; recorded in stylo-servo-gaps.md. No real project is known to hit it
- Style: :dir() with an escaped identifier (:dir(r\74l)) isn't carried, so its rule is still dropped (Chromium accepts it). Rare

## From t517 (Umbraco.UI perf), 2026-12-09

- querySelectorAll overhead under Vitest's locators: the selector generator (locators' Wn) calls querySelectorAll repeatedly; about 0.35 s of native-dom self time per run goes to building the result (NodeCollection, _querySelectorAllResult, pinAll/pinWhileAlive, compileAndCacheSelector) rather than matching. A lighter result path for internal or short-lived lists could take part of it; measured-win only.
- The per-file runtime load stays the largest native-dom item in Umbraco too (loadRuntime 2.7 s CPU over 87 files); see t516's follow-ups (top-level evaluation, installInterfaceTags, defineStyleAttributes).
- Young generation in browser mode: on threads pools workers already start at 4 MB; 8-16 MB looked 1-4% faster for 23-34 MB peak PSS on Umbraco but within noise. If the user wants it pursued, it needs more rounds and Vuetify/base-ui-solid PSS (memory-first) before any default change.
- Backlog (no real project known to hit it): ResizeObserver entries within one callback follow the order targets were marked dirty, not observation order as in Chromium and the spec (a target resized by its own style write comes before one resized through layout).

## From t533, 2026-12-09 (inputs for t539)

- napi's generated loader (packages/native-core/index.js) costs about 1.5 ms per worker on top of the .node's own 0.6 ms (musl detection reading /usr/bin/ldd, an 850-line script compiled without a cache). Loading the platform .node directly on the known platforms (from the runtime, or a slimmer generated loader) would save most of it; it touches native-core packaging, so it needs its own task.
- Scavenges during runtime import (about 3.3 ms, 4 scavenges): everything the top level allocates survives, so each scavenge copies it. Cutting top-level allocation (defineStyleAttributes' 1,566 accessors and their closures, the 256 indexed accessors per installIndexedCollectionAccessors call) or a larger starting semi-space for workers would remove some; t516's young-generation follow-up covers the latter.
- defineStyleAttributes (2.0 ms excluding GC) can't become lazy without changing CSSStyleDeclaration.prototype's own keys before the first instance; a cheaper build needs fewer defineProperty calls, for example from an object-literal boilerplate, which also changes getter identity across the 2-3 names of one property (now shared).
- Preact's wall time doesn't move: the saved 4-6 ms per file is under 1% of a 4-worker run. Larger per-file costs there are Vitest's own (t516: GC 42 ms, module compile).

## Parked finished work on remote branches (checked 2026-12-09 10:23)

- wip/perf-2-t524 93191e6 (keyword maps e237a86, StaticRange 93191e6)
- wip/perf-2-t529-full cd4da78 (six below-the-bar platform fixes)
- wip/perf-2-t526-deferred 1dbd6fc (list-box float context, rtl legend)
- wip/perf-2-t534 0e032a9 (realm-per-file prototype, not shipping)

## From t538, 2026-12-09

- Decision for the user: item 4 (code cache for @native-dom/vitest/browser's worker chunks) is worth about 1.4 ms per browser-mode worker (~0.3% of Preact's wall) and needs a build change (a code-cached script for the commands/support/vitest-internals chunks, loaded by Node instead of Vite) in t537's area. Recommend not pursuing alone; reconsider if t537 moves these chunks out of Vite's module fetching anyway.
- register() loads undici (~20 ms per process) only to record Node's MessageEvent/CloseEvent/ErrorEvent/FormData for unregister(). Avoiding it would change what unregister() restores, so it isn't a drop-in change; no task proposed.
- Unexplained: skipping the web streams load moved most of its ~2 ms from setup to the worker's exit after terminate() (load bench, both modes). If a later task chases the exit-time cost (t516 follow-up 2), note that it isn't a builtin load at exit.

## From t536 (WPT runner), 2026-12-09

- The worker's runner timeout (input.timeoutMs) and testharness's own timeout are both 10 s, and the runner's timer starts first, so a timed-out async test never reports by name (559 runner-timeout files in report.json). Letting testharness time out first, or having the worker report the harness's registered but unfinished tests as TIMEOUT, would keep names; either rewrites the records of those files across the manifest.
- A count-recorded file that times out before any subtest now reports '(harness)' as lost plus N-1 missing (before: N missing); still a drop, only the label differs.
- Pre-existing: a timeout that drops some (not all) of a file's subtests still shrinks the record when accepted with --allow-pass-drops; the unreached names come back as 'added'.
- EventListener-incumbent-global-1/-2 now spend the full runner timeout on every dom/events run (no cross-origin subframe loading).

## From t518 (base-ui-solid perf), 2026-12-09

- Layout is O(document) per change: after a style change on one absolutely positioned element, the next geometry read takes 32 us (empty document), 170 us (200 rows), 1.9 ms (2000 rows), because the box tree is rebuilt on every layout (layout/reuse.rs) and the containing block's children are walked again (micro/scale.mjs). Small on base-ui-solid's documents, large on big ones; an incremental box-tree build is a large native project.
- Inline style setProperty (3-3.7 us) re-serializes the whole declaration block on every write (css_text, about half of the napi call), then Stylo re-parses the style attribute on the next flush; Chromium serializes the attribute lazily. About 7 ms/file on base-ui-solid; a fix needs the native attribute store to hold the CSSOM block.
- Pre-existing, backlog (no real suite hits it): the CSSStyleDeclaration length and cssText accessors called with the Proxy as receiver, e.g. Reflect.get(CSSStyleDeclaration.prototype, 'length', el.style), throw 'Cannot read private member' where Chromium returns the value.
- Flaky test: packages/runtime/src/animations/animations.test.ts:921 got 2.2737e-13 for an animation's currentTime where 0 is expected, once, under the gate's load (34ccf79c); it passed 5 of 5 reruns.

## From t540, 2026-12-09

- Chromium difference (backlog unless a real project hits it): a bare `new Window()` lacks ReadableStreamDefaultReader, ReadableStreamBYOBReader/BYOBRequest, ReadableByteStreamController, ReadableStreamDefaultController, WritableStreamDefaultWriter/Controller, TransformStreamDefaultController, ByteLengthQueuingStrategy, CountQueuingStrategy, TextEncoderStream, TextDecoderStream, CompressionStream, DecompressionStream, which Chromium's window has. The Vitest/Jest/register globals have them (Node's own). Adding them as lazy host accessors is a few lines but adds per-Window defineProperty work.
- Pre-existing WPT: domparsing/DOMParser-parseFromString-url{,-base,-pushstate,-base-pushstate}.html each lose 9 recorded subtests ('... created using another iframe's DOMParser from that frame') and report 36 '(a recorded subtest)' as added, on main (50c5d3e runtime) as well, so `wpt --folders=domparsing` exits 1 on main. Looks like the recorded subtest names in pass-counts.json no longer match what the runner reports; not investigated.

## From t539, 2026-12-09

- Resolving @native-dom/native-core (0.6-1.6 ms per worker, partly first-use CJS resolver setup and realpath of pnpm symlinks) is now most of the binding load besides the 0.67 ms dlopen. Avoiding it needs the binary's path without resolution (for example recorded next to the code cache, validated by stat), which trades exactness for about 1 ms; not done.
- Scavenges during the runtime's top level (about 3 ms, 4 scavenges of 3.8 MB that all survives) remain the largest item native-dom controls in import; the per-statement allocation list is in t539/data/alloc-st-base.txt (binding 432 KB, legacy reflection 245 KB, style attributes 141 KB + 47 KB names, aria members 133 KB, indexed collection accessors 92+75 KB).
- The ESM wrapper and the code-cache loader run before the runtime: preLoader about 5-7 ms in a bare worker (ESM import of node:fs loads fs/promises, streams, readline via the namespace; node:module loads source_map; zlib). In a real Vitest worker most are already loaded; measuring that split in a real worker would show whether importing fs/module through createRequire would save anything.

## From t542, 2026-12-09

- The explicit youngGeneration: false in packages/vitest/src/browser/index.test.ts and fixtures/reuse is now redundant; left untouched (t537's area) and harmless.

## From t537, 2026-12-09

- base-ui-solid's per-file cost is load, not fetch: summed setup 258 ms/file vs Chromium 49 ms, of which fetch wait is only 5-13 ms (matches t518's finding that @testing-library/dom and aria-query are required through Node's CJS loader uncached, ~95 ms/file). A code cache for Node-required externals or loading them through Vite is a separate task; both need a drop-in check (module instances, the V8 < 13.7 class hazard).
- Preact's remaining fetch wait (~50 ms/file) is mostly the test file's own server transform, now overlapped with setup; with 4 workers the main process transforms serially, so the next lever there is server-side (fsModuleCache, which nativeDomBrowser can't turn on as a drop-in: it writes a persistent cache).
- fetch-ahead only starts entries for one-file workers (default isolation); reused workers still get the parallel static-import fetches but not the early entry.

## From the ecosystem WPT timeout fix (2ea2d75), 2026-12-09

- 59 dom/events/non-cancelable-when-passive/* files run from document.body.onload, which never fires in native-dom (runtime gap; check whether <body>'s onload handler forwards to the window's load as in browsers). Plus custom-elements/pseudo-class-defined-customized-builtins registers no test before timing out.

## Testing-library pre-bundling (t543 option B, t544): not doing — 2026-12-09

User: "no, don't do this". Data: results/t543-a1.json (base-ui-solid -8..-12% wall, setup 328 -> 220 ms/file, PSS -8..-15%), prototype wip/perf-2-t543.

## From t520b, 2026-12-09

- packages/bench/README.md ('Browser-mode suites') still says the latest numbers are in the 134257f shared baseline and points to the research branch's rotating scripts. It is outside t520b's file area; the t520b scripts (scripts/bm.sh, bothpass.cjs, summ.cjs, mem-run.mjs on the research branch) could replace that pointer.

## From t545, 2026-12-09

- dlopen and init of the 18 MB native_dom_native_core .node takes 1.5-2.1 ms per worker in a real Vitest worker, and its JS-side init allocates about 326 KB (14 exports, 317 class members). Linker relocation packing (-z pack-relative-relocs) or fewer exported members might cut it. Native-core packaging, so it needs its own task.
- Real Vitest workers reach the old-generation limit around the runtime import (mark-compact right after it in forks, incremental marking inside it in threads). The code cache's deserialized objects land in old space; how much of that GC the runtime triggers vs just shifts hasn't been measured.
- installSVGElementAccessors still allocates about 400 KB per import, mostly descriptor objects from getOwnPropertyDescriptor/spread per member, which are garbage. It could define from the holder's descriptors without copying. A small win; garbage barely affects scavenge time.

## From t546, 2026-12-09

- Layout invalidation scope (largest per-op cost, a native project): one style change then a geometry read costs ~220 us on a 600-element document because layout rebuilds the whole box tree (layout::build and inline content collection ~30%+, reuse::carry_over/float_hazard ~7%, Taffy ~2%). Skipping clean subtrees needs per-node dirty tracking from the store and Stylo (docs/design/incremental-layout.md, t258 D10). Small in real suites (native style+layout <2% of base-ui-solid CPU), large on big documents.
- Inline setProperty (2-3.6 us): native serialization (Stylo to_css with shorthand grouping, plus Chromium fix-ups and uncarry passes) on every write, then the attribute write, then Stylo re-parses the style attribute on the next flush. A worthwhile fix keeps the parsed block on the element for Stylo and serializes the attribute lazily, which needs the native attribute store to hold the CSSOM block and every attribute reader (getAttribute, serialization, [style] selectors, mutation records' old values, attributeChangedCallback) to serialize on demand.
- getComputedStyle still builds a new declaration, Proxy and private field per call (~20% of a cached read); Chromium also returns a new object per call, so only a cheaper object (not a cache) can help.
- The pin-group bound (64 id lists per task and version) is a judgment call: if a memory screen ever shows retained removed trees from long-lived querySelectorAll results, lower it.

## From t520a (final Node-mode numbers), 2026-12-09

- ariakit: native-dom's test execution is 2.5x happy-dom's (wall 518 s vs 259 s) although own cost is 2.4x lower; profile what the tests hit (same at 134257f).
- Vitest environment setup (environmentMs) is 7-27% slower at 2ea2d75 than 134257f in 10 suites; bisect with bench:load.
- mui-material: wall +8.3% and peak PSS +6.3% vs 134257f (A/A -2.0%/-2.8%); confirm with more rounds.
- react-hook-form (Jest): wall 6% behind happy-dom, 4% behind jsdom.
- svelte: native-dom's DOM CPU time (7.8 s) is above happy-dom's (7.0 s); own cost only 1.20x lower.
- Harness: --compare stops timed and profiled runs at the first failing DOM, so one DOM's known test failures (happy-dom in svelte, jsdom in element-web) lose the others' own cost; and jsdom wrote no own-cost profile for element-web's failing run. Worth an option to keep going.
- element-web peak PSS swings up to 1.9x between runs of one build; needs several rounds before any PSS claim.

## From t548, 2026-12-10

- README's react-hook-form row (wall 0.94x vs happy-dom, 0.96x vs jsdom at 2ea2d75) reflects 3 noisy rounds; 16 paired rounds give about 1.01x vs happy-dom and 1.06x vs jsdom. Update the row at the next README refresh, or with more rounds for this suite.

## From t932, 2026-12-22 (recorded, not queued)

- Caret line move: a host ending in a contenteditable=false block. Chromium doesn't move the caret down from the last editable line; native goes to the line's end (on main too) or the host's end.
- From a position before a widget that starts the line, Chromium's next Down uses the remembered x on that same line (' ab'|2); native goes to the line's end (|3).
- From an editable island in a contenteditable=false inline-block, Chromium's next Down leaves the island's host for the outer <br>; native stays at the island's end.
- designMode documents don't filter by editability, so contenteditable=false content is still entered, as before.
- packages/vitest crypto.test.ts 'forks' failed once under load in a gate run (passed twice alone and in the final full run).

## From t919, 2026-12-22 (recorded, not queued)

- A CSS animation restarted while still in its delay (run id 0 until its start is delivered) reuses the old CSSAnimation object; Chromium makes a new one. Pre-existing; assigning run ids at creation would fix it.

## From t933, 2026-12-22 (recorded, not queued; scope frozen)

- Caret line move from a nested editing host (contenteditable inside contenteditable=false inside a host): Chromium leaves for the outer host's lines; native clamps to the inner host. Pre-existing.
- A document boundary end before a trailing placeholder: Chromium puts the end of `<p>bc<br></p>` at ('bc',2), of `a<br><br>` between the brs, of `<pre>a\nb\n</pre>` at 3, of `<p><br></p>` at (p,0); native goes after the last br or newline. Pre-existing.
- A table followed by empty blocks, or nested in a div: the document boundary end is (host, childCount), not right after the table; a start before a leading table goes into its first cell (Chromium: (host, 0)); Down from a table's last row goes to the next cell's text (Chromium: after the table). Pre-existing.

## From t936, 2026-12-22 (candidate, recorded, not queued)

- A table height taller than its rows doesn't stretch the rows: a 100px table keeps its one row at 20px; Chromium stretches it. Pre-existing.

## From t957, 2026-12-22 (candidate, recorded, not queued)

- A ratio-only svg with horizontal % padding differs from Chromium 159 on fresh layout (brief repro with the svg `padding:0 5%`, row `padding:0 10%`, wrapper 400px): native-dom 239.09x119.55, Chromium 245.77x106.88. The ratio is applied to the border box and the padding resolves differently. Predates t957; v0.0.14 not checked.

## From t937, 2026-12-22 (candidates, recorded, not queued)

- Collapsing tables with huge span products allocate a dense rows x columns border grid, copied whole on each column growth: 100 `td colspan=1000` over 1,000 bordered rows takes 2.9 s on 091d3c8 vs 27 ms on base (Chromium 159 crashes); 200 rows of `rowspan=65534 colspan=1000` takes 65.7 s vs 5 ms on base and 28.8 s in Chromium. Idea: grow a storage stride geometrically, or keep edges sparse.
- A row child that isn't a cell gets no share of the row, column and table edges; Chromium's anonymous cell takes half. Not new.
- table-layout:fixed collapsing table with colspan=99999 cells: widths 250/248.5 vs Chromium 234.4/264.1. `colgroup span=4` with borders plus an empty tbody: cells 2px narrower.
- No anonymous table around orphan table parts, and `img` with display:table-cell in a row is sized as a cell; same on 305a1f1.
- `rowspan=0` over 3,000 rows takes 112 ms (Chromium 165 ms).

## From t958, 2026-12-22 (candidates, recorded, not queued)

- `LayoutEngine::ratio_only_built` is never reset, so once any ratio-only box was built every flex row scans its children (+0.28% on the 250-row width-change bench). A per-box bit (has an in-flow auto-width ratio-only child, also derived for moved children) would drop the row scan.
- A flex row stretched in a content-height column flex container (400px wrapper) with a 100px `min-width:0` item and a viewBox-only svg: item 95.23, svg 304.75x160; Chromium gives 80 and 320x160. Same on 702a760. No real suite is known to hit it.

## From t966, 2026-12-22 (candidate, recorded, not queued)

- A tbody or tr with `display:block` or `flex` as a direct child of a table after another row group: full layout drops the box (no anonymous table wrapper, CSS 2 17.2.1) and incremental layout keeps its descendants' stale geometry; both differ from Chromium 159. Same on v0.0.14 and main 1950207. Repro in results/t966-a1.json.

## From t969, 2026-12-22 (candidate for after v0.0.15, not queued)

- Patch Taffy's `determine_content_based_container_width` so max-content adds floats to a following float-avoiding child (vendor taffy-0.16.1 with `[patch.crates-io]`): a 240px float and a 100px image in a `width:max-content` box give 240, Chromium 340, so the image goes below the float.
- An atomic inline that doesn't fit beside a float stays beside it.
- Both are recorded in layout-precision.md Known differences; coordinator's call for v0.0.15 is to leave them unless t970 disagrees.

## v0.0.16: the table task (from t971/t972, 2026-12-23; postponed, not queued)

- Start from b86884e on wip/perf-2-t971 (on main 18024db). It does not land as it stands (decisions.md, r23 pass 111; t943 stays blocked).
- Must-fix causes, counted over t971's 2,000 sequences (results/t972-a1.json); main is right in each:
  - C1 (69): anonymous cell or row in a collapsing table loses its half borders.
  - C2 (26): nested table in a baseline-aligned cell.
  - C3 (14): cell baseline taken from a later line.
  - C4 (7): colspan past the last column, collapsed borders.
  - C5 (6): blockified td in a flex row is shifted.
  - C6 (13): rowspan with non-row children.
  - C7 (3 of the 8 worse cases of t972's own generator; needs no table): static position of an out-of-flow box after a span edge.
- Gaps main also has: 10 of the sequences (D). A further 11 are unclear, mostly under 2px (E).
- Research: research/t972-probe on wip/perf-2-t972-data (proposed-fixes.diff, the one-line fixes for C4, C5 and C7, untested beyond the repros; min/; final_classes.json).
- t971's data: wip/perf-2-t971-data 29e1623 (research/t971-probe). Its known gaps: `known_gaps` in results/t971-a1.json.
- Every fix needs an independent review.

## After the v0.0.15 release (proposals for the user, not started)

- State the minimum Rust version: `rust-version = "1.96"` and a CONTRIBUTING setup line (the user's rustc 1.91 failed `pnpm release`; stylo_taffy needs 1.96).
- Have CI run native-core `notices:check`. Only the release gate (`release:unified:check`) runs it today; ci.yml and native-core.yml don't (checked at 8d91280b).

## From t978 (Dify web on v0.0.15; report research/t978/REPORT.md at 27d3037 on wip/perf-2-t978)

All proposed; only the realmPool formData() bug is approved by the user (2026-12-23).

- A FormData body in Node's Request/Response is sent as text/plain under forks/threads: the documented gap (environments.md "One FormData"), 25 Dify tests. Idea: link lazily without loading undici at setup; open question how to reach Node's Request after `delete`. Also there (t979): formData() results still fail `instanceof FormData` under forks/threads (now stated in environments.md).
- Done at ddbdaa9 + 3f88222 (t979; reviews t980, t981). Was: under realmPool, Request/Response.formData() returns undici's FormData, not instanceof the window's (2 tests; repro research/t978/repro/vt/formdata-parse.spec.mjs). Likely packages/runtime platform/form-data.ts, with Symbol.hasInstance as Blob/File do. VM pools and Jest not checked.
  - Minor known gaps (t981): an arguments object per FormData method call in unoptimized code; error message wording on a wrong `this`; generator iterators throw on the first next().
- DragEvent accepts a non-DataTransfer dataTransfer; Chromium throws (0 tests).
- Answered by t982 (landed 2026-12-24): realmPool's 0.95x of happy-dom's wall on Dify (t978) came from t978's setup, which lacked nativeDom(), so Vitest kept isolate: true and started a fork per file. With the plugin, medians of 3 rounds on 319 files (wall / peak memory): happy-dom threads 250 s / 1,479 MB, realmPool without the plugin 230 s / 1,580 MB, realmPool with the plugin 147 s / 2,162 MB, vmThreads 171 s / 2,184 MB. Worker restarts are under 1%, GC 4-5% of CPU.
  - Done at dab0f4b (t983; review t984). Was approved 2026-12-24 -> t983: (a, done at dab0f4b) warn once when realmPool() runs under implicit isolate: true and no plugin configured the project, naming nativeDom() or isolate: false (packages/vitest/src/node/realm-pool.ts, docs/diagnostics.md; low risk). (b, done at dab0f4b) Docs: put that rule into the README's Managed forks example and docs/agents.md.
  - Rejected by t982's recommendation: reusing the child process without the plugin (a second lifecycle path).
- Docs: a line on react-sortablejs 6.1.4 failing to load in Vitest's VM pools (171 Dify files, same with happy-dom vmThreads), as nativeDom() defaults to realmPool.
- Add Dify to monitor-native-dom as an extended suite. It must use nativeDom() or isolate: false (t982).
