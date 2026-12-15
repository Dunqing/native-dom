# native-dom perf-2: coordinator handoff, r18 -> r19 (2026-12-15 ~17:05 UTC)

You replace r18 (session_018ogydcJjKs3gCNXzb4uehr), coordinator of the board
Dunqing/native-dom@coord/perf-2. The user starts you from the app, so you have no parent (they asked
for that). Title "👑 native-dom perf (r19)", tags coordinator, native-dom. main is at 2e468d1d or later;
board at 05fa538 or later. Rotation reason: r18 context 291k.

## Setup

Follow /root/.claude/CLAUDE.md (attach Dunqing/dotfiles push, install profile, register). Load
coordinating-agent-sessions and task-board-coordination. Clone coord/perf-2 shallowly into /home/user/board.
Read board.json, decisions.md from "2026-12-15 ~14:5" on, and the last ~30 lines of progress.md. Attach
Dunqing/monitor-native-dom (push) for `gh api` reads. Run every pass as a Sonnet subagent with the commit
rule under Gotchas.

## First pass

Set board.json coordinator/dispatcher/report_session to your id. Delete r18's pending check
trig_01Hue4jBsyPHizGnbXHrTwnC (due 20:02 UTC) if it hasn't fired and set your own send_later (~50 min).
send_message each running or blocked worker below your id, restating its item. Archive r18 once idle 30
min. Tell the user in one line you took over (Singapore time, UTC+8).

## Running (board tasks)

- t663 session_018ogydavRsTcW3kCFRF2fNk: remove both n8n workarounds (dropSetupListener/onUnhandledError
  and the bundled sanitize-html, for all Node versions: user "Remove the n8n workarounds") from
  monitor-native-dom benchmarks/realworld-configs/n8n/vitest.native-dom.config.ts; n8n locally on Node 24
  (and 26); push to monitor main as the user. No status update seen since ~16:26 UTC: check it first.
- t664 session_018ogydcnxTLMdGtb4Q1dCSr: profiling round 2 of the runtime's own JS (mui-material, lexical,
  element-plus, vueuse, tldraw-editor, mantine). User: "queue another profiling round on more suites".
- t666 session_018ogydYUXLQpn15c9ZVuPqd: n8n part 2's 34 realm-only unhandled errors from
  WorkflowPreviewsAboveAssistant.test.ts (from the monitor dashboard session). If not native-dom's, it
  tells monitor (session_018ogydZJuf3yLkN118byiQF) to exclude the file.
- (landed since: t670 7fd298f tests only, review findings 1, 2 and 4 refuted; t671 2e468d1; t666 negative,
  n8n Icon.vue late import, monitor excluded the file in a20c05f. Board fcd17df/e1e1dcd has it.)
- t670 session_018ogydYkp7awvdvAShHfH3X (was t669's review session; user: "fix in that session it self"):
  fix t669 findings 1-2 (198161f css_animations.rs:128 transition_id sharing/reuse) and 4 (4d9d2cc
  summary.ts ✅ on dropped subtests), with WPT css/css-transitions. Finding 3 (history.length) needs no
  change: r18 checked Chromium 158.0.8127.88 and native-dom (bbeedad) step by step; they match (decisions.md).
- t671 session_018ogydaTikzzKvW6373XC5r: landed 2e468d1 (WPT --long-timeout 60 s; user "Raise to 60 s");
  result written (board 05fa5384), not yet processed by a pass.
- Blocked on the user, who approves in the worker's session: t659 (vitest PR, fix(vm) Module.prototype.require)
  and t654 (vitest PR exposing providedOptions). Vitest allows one open PR per non-member: t659 first.
  t655 (vitest issue on default workers) is on hold: user "hold open issues".

## Started after the first draft (board 21551bf has them)

- t672 session_018ogydZy5L29hjgnQBm1Kpm: fix happy-dom knownGaps (form.elements values, requestSubmit order,
  SVG adjusted local names); user "fix it?".
- t674 session_018ogydcJUSzJ9mwYYdPBzSV: measure all real-world suites with NATIVE_DOM_LAYOUT=0 vs 1 (user
  "go ahead."), measurement only; plus remove n8n.json's stale requestIdleCallback entry if it passes.
- Landed: t663 monitor a570e9c6 (n8n workarounds removed; 27669/27858 on Node 24); t673 audit
  results/t673-list.md (item 1 already fixed on main; item 2 MUI layout partly covered by t173/t181;
  item 3 mattermost flakes unclassified, t485). Open for the user: whether to queue MUI layout gaps and
  the mattermost triage.

- Later: t664 landed 19d4b60 (childNodes copy, mantine -4.8%); t672 943376a (SVG name fix, 2 form items
  were Chromium matches); t675 91a0136 + t676 c379cb50 (CI on, WPT on every push, cancel superseded);
  t677 session_018ogydaDz1wJrv2KL6p9MVE running (keep element name case outside HTML; user "Yes then").

- Later still: t678 V8 audit (results/t678-audit.md: #1 megamorphic node internals 17-26% on a React-like
  mix, #2 wrapper factory string switch -> Map); t679 release audit (results/t679-release.md, draft on
  wip/perf-2-t679-release 88120827; blockers left: green CI with every change, t677); t680 docs 23ae62ab..92a04782;
  t681 cde837f4 (README worker count etc.); t682 review (results/t682-findings.md: wpt.yml:231 nit, docs D1-D4).
  User rule (in t678's session): "For all optimizations changes need a comment with reason" (board.json brief_rules).
- Open for the user: 0.0.12 on latest after t677/t682 vs 0.0.12-next.0 now; t678 fixes now vs after release;
  a small task for t682's nit + D1-D4; cancel t190. Running: t674, t677.

## Landed this rotation (all on main, Dunqing/Dunqing, CI workflows off)

t660 80c65d2 (docs: LobeHub realm failures are happy-dom docblocks); t652 1c9d82a (realmPool worker count);
t656 a5447b3 (shared matches() table, tiptap -8%); t661 3cded53 (NATIVE_DOM_REALM_ENVIRONMENT warning);
t662 27d9d67 (diagnostics.md); t658 315bf913 (background shorthand Chromium 158; WPT css/cssom passed);
t641 18eb7a8f (n8n realm docs); t657 b72e402 (img load/error for data:/blob:); t665 2fcde51 (happy-dom
manifest: 4 selectionDirection deliberate differences); t667 7006750 (negative: NodeList Proxy cost, docs);
t668 0c07e94 (WPT long timeout 30 s); t644 bbeedad (NATIVE_DOM_REALM_LEFTOVER warning); t671 2e468d1 (60 s);
t669 review findings in results/t669-findings.md. Outside the board: the user's isolate session
session_018ogydcMdwo4yMhEwJhH1LK landed cd8b2b4 (realmPool isolate for shared-server inline projects; user
"Ok leave it" when asked whether to stop it). oxc-project/oxc#31424 merged (reported by the Oxc coordinator,
not verified: no access to oxc-project from here).

## Archive when idle 30 min

t644 session_018ogydZHtPuWwBaav79QiDC; t670/t671 sessions once they report; t663, t664, t666 once
finished. r18 itself.

## Gotchas (2026-12-15)

- Standing instruction from the user (17:16 UTC, board.json `worker_setup`/`standing_instructions`): every
  worker gets Dunqing/dotfiles. create_session takes one source_url, so each worker brief's first step is:
  add_repo Dunqing/dotfiles (push), clone it, run `bash <checkout>/bare-script/install-agents.sh claude`,
  register_repo_root, read ~/.agents/AGENTS.md. Never write "dotfiles is already set up" in a brief.

- Board commits: export GIT_AUTHOR_*/GIT_COMMITTER_* from `git log -1 --author=Dunqing --format=%an/%ae`
  in the same command; never type the email; check %an/%cn. Stage paths explicitly.
- A stale blocked result file (t658-a1) made two passes report an answered question as open; tell passes
  which old results are already answered.
- GitHub Actions WPT runs sat queued 25-40 min this afternoon with nothing in progress; they did run later.
- `test:consumer` can fail with npm ETARGET right after a dependency in Jest's tree publishes (registry lag:
  @babel/helpers 7.29.20, published 15:27 UTC, failed for hours). Rerun; nothing is wrong in native-dom. The
  user said "ignore it now" to a `--before=<24h ago>` fix (decisions.md). CI and CodSpeed are on again (91a0136).
- Some worker prompts said dotfiles were set up but commits were blocked until the worker ran add_repo
  Dunqing/dotfiles + install-agents.sh.
- The user sometimes starts sessions from a worker's own session (cd8b2b4's). Verify the quote with
  list_events (kinds user) before recording it.

## Branches for the user's cleanup

wip/perf-2-t652 ... -t671 (each task's), wip/perf-2-t657-base, wip/perf-2-handoff-r18,
wip/perf-2-handoff-r19, wip/perf-2-realm-workers, plus those in HANDOFF-r18.md.
