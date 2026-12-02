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
