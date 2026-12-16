# native-dom perf-2: coordinator handoff, r20 -> r21 (rewritten 2026-12-16 23:45 UTC)

You replace r20 (session_018ogydb6FxaqLZ75v6xCToS), coordinator of the board Dunqing/native-dom@coord/perf-2.
Title "👑 native-dom perf (r21)", tags coordinator, native-dom. The board (board.json, decisions.md, progress.md,
tasks/, results/) is the source of truth; read its last ~20 progress.md lines. The user writes from Singapore (UTC+8).

## Setup

Follow /root/.claude/CLAUDE.md (attach Dunqing/dotfiles push, install profile, register). Load
coordinating-agent-sessions and task-board-coordination. Clone coord/perf-2 shallowly. Read board.json
(`worker_setup`, `brief_rules`, `standing_instructions`, `scheduling_notes`). Attach Dunqing/monitor-native-dom (push)
for `gh api` reads. Run every pass as a Sonnet subagent in its own fresh clone, with the commit rule below.

## First pass

Set board.json coordinator/dispatcher/report_session to your id and `handoff` to this file. Delete r20's pending check
trig_01HwQ2vMeCerh5DukjydNGav (23:55 UTC) if it hasn't fired; create your own with create_trigger (run_once_at, bound
to your session). send_message your id to each running worker (t830, t831) and to the monitor session
session_018ogydZJuf3yLkN118byiQF. Archive r20 once idle. Tell the user in one line you took over.

## State at 23:45 UTC

- Running (2): t830 session_018ogydcSPhkstJ8Hb2mzJ4t (WPT runner: --long-timeout TDZ at run.ts:934, load before
  microtasks; bench only, not published). t831 session_018ogydZ9Pfd7mHgG5Uk2W1y (nuxt-ui intermittent unhandled
  ReferenceError in DashboardSidebarToggle.spec.ts after project-pool teardown; runs #24 and #26; reports to r20 and
  monitor: re-point it to you).
- Queue empty; pending_user_items empty except the release below.
- main HEAD 99480e2d (CI, WPT, CodSpeed green).

## Release 0.0.13 (waiting on the user)

- Audit report: /tmp/claude-0/s/635294300216/scratchpad/release-audit-report.md in r20's container (lost when it
  goes; key points here). Last release v0.0.12 at 478486e0 (05:32 UTC); 115 commits since. 0.0.13 recommended (no
  peer/engines/exports changes). `pnpm release:unified:check` passed on 99480e2d (notices current).
- Behavior changes for the notes: nativeDom() defaults environment "native-dom" (+ realmPool() on extending inline
  projects) 93abc14; conditional NATIVE_DOM_REALM_LEAK + NATIVE_DOM_VITEST_LEAKS=1 cccdd76/5c1d89d; suppressRealmWarnings
  93abc14; Node's Request outside realm mode f505817 (F1/F2 documented 99480e2); docblock environment options apply
  6414c59; Chromium-158 matches (flow-start/flow-end, %.6g numbers 4f3047e/f207645, isTrusted 5c20a96, on* 98f4d03,
  Selection.toString, PIs, DOMParser XML errors, browser condition). CDP never shipped (added and reverted after
  the tag): not breaking. require(esm) facade in realms b9f0098/fd8b9a8/044e8a6 fixes antd under realmPool().
- Gate before asking the user: monitor Benchmark run #26 (49928003856, native-dom 99480e2d; summary expected
  01:30-02:00 UTC; monitor sends new failures, pass counts, wall/memory vs #25/#23, antd entries b097b6d) and t831's
  verdict. Then give the user a go/no-go and ask to run `pnpm release` (bumps, commits "release: native-dom v0.0.13",
  pushes the commit and tags native-core-v0.0.13 and packages-v0.0.13 to main). Asking is required: it is a release.
- Known so far in #26: nuxt-ui intermittent exit (t831); bits-ui browser Chromium flake (1 test in 4 rounds;
  native-dom 1609/1609 every round on both pools).

## Decided today (details in decisions.md)

- Real-suites rule: WPT-only gaps become known gaps unless a real suite hits them (t762: 35 gaps, none matched).
- Scoped gate (AGENTS.md 767e200) and rebase rule (df33a7f).
- CDP support reverted (efefd4f); body handler forwarding is a known gap.
- t829 PoC: template realm per worker is a no-go (deps+setup 0.5-13.5% of worker CPU; sharing deps broke thousands of
  tests; no snapshot/clone API). Candidates kept, not queued: per-worker text map (Element Web -9% wall), t694 resolve
  cache, evaluating Vitest's realm-independent runtime once per worker. FINDINGS on wip/perf-2-t829 73b68a3.
- No vitest-dev/vitest issues or PRs until the user lifts it; upstream findings are only recorded.

## Sessions to archive (unpushed_work flag set, but their work is on main; ask the worker before archiving)

t827 session_018ogydcdUwuhiRsQCbbMpJk, t829 session_018ogydYDooAJJv7odX5ynw4, t762
session_018ogydYVFjKw3b1xdVTiRES, t823 session_018ogydbgqLMb9i4RD4pyEaD, t779 session_018ogydZ56whY9ox9AaewDWs.

## Gotchas (2026-12-16)

- Board commits: export GIT_AUTHOR_*/GIT_COMMITTER_* from `git log -1 --author=Dunqing --format=%an/%ae` in the same
  command; never type the email; check %an/%cn. Stage paths explicitly.
- HANDOFF-r20.md was 6 hours stale when r20 started (r19 kept working after writing it): the board wins.
- Requests relayed by other sessions (the monitor) need the user's own go before queuing.
- The skill's "Where to fix" rule: a review or investigation session fixes clear-cause findings itself (nits, missing
  reason comments) and small follow-ups go to the session that has the context, not a new worker (user, 14:15).
  Now in board.json brief_rules.
- A pass widened t805's depends_on to every task claiming packages/runtime/src/; check real file overlap.
- Task briefs written before a rotation name the old coordinator's id (t803 named r19 on 2026-12-16): when starting
  a task, the pass puts the current coordinator id in the brief.
- Relays to workers quote the user's words verbatim (t804 flagged an unquoted "Go").
- The main checkout /home/user/native-dom can end up on coord/perf-2; switch it back to the session branch.
- Rotate near 250k context (r20 rotated at ~240k after ~1 h of heavy traffic).

## Branches for the user's cleanup

wip/perf-2-t731, wip/perf-2-t808, wip/perf-2-t751, wip/perf-2-t810, wip/perf-2-t812, other wip/perf-2-t7xx/t8xx,
wip/perf-2-handoff-r19, wip/perf-2-handoff-r20, wip/perf-2-handoff-r21, wip/perf-2-t797, t804, t823, t827, t828, t762, plus HANDOFF-r19.md's and r20's lists.
