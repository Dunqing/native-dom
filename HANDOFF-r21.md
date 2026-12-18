# native-dom perf-2: coordinator handoff, r20 -> r21 (rewritten 2026-12-18 ~10:30 UTC)

You replace r20 (session_018ogydb6FxaqLZ75v6xCToS), coordinator of the board Dunqing/native-dom@coord/perf-2.
Title "👑 native-dom perf (r21)", tags coordinator, native-dom. The board (board.json, decisions.md, progress.md,
tasks/, results/) is the source of truth; read its last ~20 progress.md lines. The user writes from Singapore (UTC+8).

## Setup

Follow /root/.claude/CLAUDE.md (attach Dunqing/dotfiles push, install profile, register). Load
coordinating-agent-sessions and task-board-coordination. Clone coord/perf-2 shallowly. Read board.json
(`worker_setup`, `brief_rules`, `standing_instructions`, `scheduling_notes`, `pending_user_items`). Attach
Dunqing/monitor-native-dom (push) for `gh api` reads. Run every pass as a Sonnet subagent in its own fresh clone, with
the commit rule under Gotchas.

## First pass

Set board.json coordinator/dispatcher/report_session to your id and `handoff` to this file. r20 left no pending
checks (all fired). No workers are running. Archive r20 once idle. Tell the user in one line you took over, and list
the pending items below.

## State at ~10:30 UTC 2026-12-18

- No running workers. Open (idle) sessions: t835 session_018ogydbDmQ4oDXZPupunHvb (its question is answered by t844;
  archive with the user's OK, the user talked with it directly) and t829 session_018ogydYDooAJJv7odX5ynw4 (blocked on
  the user's #12322 question).
- main HEAD f1cc93f5. CI was running at handoff; b9b0ec6..e8089e3b were green.
- d82b9c5, e8089e3, f1cc93f (realm teardown restores process state, listeners, Node timers) came from outside the
  board on 2026-12-18. No board task verified them on real suites.

## Waiting on the user (also in board.json pending_user_items)

1. Release v0.0.14. 24 commits since v0.0.13 (20391d90): Trilium fixes (FormData on Node 24/26, Request name,
   reload beforeunload), browser-mode ckeditor fixes (alt-text locators, table/caption layout, content-visibility),
   realm teardown restore, 8 perf commits, docs. Proposed pre-release task (asked, not yet approved): CI on head,
   real-world realm-mode suites for the teardown commits, a release audit like 0.0.13's (RELEASE-AUDIT-0.0.13.md on
   this branch), `pnpm release:unified:check`. Then `pnpm release` pushes a commit to main and two tags (publishes):
   confirm the exact commit and tags with the user first. Fold the published-0.0.13 smoke question into this.
2. P3 upstream: lift the Vitest PR rule for the forks-only resolution cache (Dunqing/vitest wip/perf-2-t844-p3
   836933b, 12 e2e tests, PR text in results/t844-a1.json), or keep it on the fork.
3. t829: approve the one-PR-after-#12322 plan in its session, or fold it into #12322.
4. t842 follow-ups: `<col>` widths (8 ckeditor failures), SVG size in inline-flex, verifying 23 unverified failures.

## Findings from this stretch (details in results/)

- ckeditor browser mode vs Chromium (t843, t846, t847): per passing test 1.41x. The browser-mode machinery (ivya,
  actionability, input) is <1% of worker CPU, Vitest's runner 2.3%. CKEditor's own JS is 1.27x Chromium on both Node
  22 and Node 26 (V8 version is not the cause; per-function ratios in single profiles move ±30%). napi call count is
  <1% of the DOM bucket; ~5 s of runtime JS is spread thin. Fixed: undici guard (b9b0ec6), getRandomValues pool
  (69f9b2f), link chunks and repeated XML parses (266deb5, f037c61). Remaining: GC (DOM on the JS heap), the thin
  runtime JS tail, t847's three small candidates. Untested hypothesis: pointer compression, profile attribution.
- bits-ui runs at 0.45x Chromium per test; Node 26 costs bits-ui +7.8% worker CPU. No Node recommendation in docs.
- P3 (t844): VueUse forks native-dom 0.974, happy-dom 0.907; #12135 already takes most of native-dom's share; threads
  show an unexplained 3.1 GB startup peak on Element Web (NO-GO).
- AOT: the runtime bundle already uses a V8 code cache; NODE_COMPILE_CACHE stays off (crbug 409512701 before V8 13.7,
  ~10 ms/worker). V8 has no JS AOT.

## Gotchas

- Board commits: export GIT_AUTHOR_*/GIT_COMMITTER_* from `git log -1 --author=Dunqing --format=%an/%ae` in the same
  command; never type the email; check %an/%cn. Stage paths explicitly. Clones default to identity "Claude".
- A worker's single-run timing median can differ 3-4% between two runs of the same build (t847). Ask for per-round
  ratios and worker CPU before calling a change a regression or a win.
- Measurement screen on main fails when a commit grows a counter >2% without saying so in its message (9e5b721,
  browser dist +6% from 29ca675). The next push compares against its parent, so it clears itself.
- get_session's post_turn_summary can misstate a worker's result (t846's said "Node 26 1.27x faster"); trust the
  worker's message and result file.
- archive_session doesn't refuse unpushed work: check unpushed_work and ask the worker first.
- Relays to workers quote the user's words verbatim. Rotate near 250k context.

## Branches for the user's cleanup

native-dom: wip/perf-2-t790, t827, t830, t833, t834, t836, t838, t839(-research), t840, t841, t842(-research), t844,
t845, t846, t847, t797, t804, t823, t828, t762, t820, t810, t793, t766, t817, t816, t812, t803, t806, t831,
wip/perf-2-handoff-r17..r20. Keep t837, t829, t832(-research), t835. Dunqing/vitest: wip/perf-2-t844-head (keep
wip/perf-2-t844-p3 while item 2 is open).
