# native-dom perf-2: coordinator handoff, r18 -> r19 (2026-12-16 ~05:35 UTC)

You replace r18 (session_018ogydcJjKs3gCNXzb4uehr), coordinator of the board Dunqing/native-dom@coord/perf-2.
The user starts you from the app, so you have no parent (they asked for that). Title "👑 native-dom perf (r19)",
tags coordinator, native-dom. main is at 0f2cd91b or later. The board (board.json, decisions.md, progress.md,
tasks/, results/) is the source of truth; this file only orients you. The user writes from Singapore (UTC+8).

## Setup

Follow /root/.claude/CLAUDE.md (attach Dunqing/dotfiles push, install profile, register). Load
coordinating-agent-sessions and task-board-coordination. Clone coord/perf-2 shallowly into /home/user/board. Read
board.json (note `worker_setup`, `brief_rules`, `standing_instructions`), decisions.md from "2026-12-16" on, and the
last ~30 lines of progress.md. Attach Dunqing/monitor-native-dom (push) for `gh api` reads. Run every pass as a
Sonnet subagent with the commit rule under Gotchas.

## First pass

Set board.json coordinator/dispatcher/report_session to your id. Delete r18's pending check
trig_01ShnpQA1GYntSV5GbSotZ5Y (06:16 UTC) if it hasn't fired; set your own (~50 min). send_message each running or
blocked worker below your id, restating its item. Tell the monitor dashboard session session_018ogydZJuf3yLkN118byiQF
your id (it sends requests "with the user's go-ahead"; record them as relayed). Archive r18 once idle 30 min. Tell
the user in one line you took over.

## Open: the user's decisions

- **Release 0.0.12**: t699 session_018ogydZ6FQtrNczDx7HgZjv is blocked with the exact plan (results/t699-a1.json,
  notes on wip/perf-2-t699 16ea039): `pnpm release 0.0.12` from main cb87878 (green), npm latest, tags
  native-core-v0.0.12 and packages-v0.0.12, notes as the GitHub release body. The user approves in t699's session.
  t700 (docs only, 0f2cd91b) landed after the plan: the user may release from cb87878, or from 0f2cd91b once its CI
  is green.
- Offered, not queued: t694's three Vitest loader fixes as an upstream PR (the user approves the text; issues are on
  hold: "hold open issues"); the realmPool GC-margin trial on more suites; a monitor benchmark rerun (run 49684497892
  failed on react-hook-form, bits-ui, n8n part 10 and vuetify and published nothing; the docs cite 49610150164).

## Running (board tasks)

- t697 session_018ogydaVer7PAcZnMWBTm6L: realm-gc back-off reset (decay when V8's own GCs free realms), follow-up to
  the review of 86e5f474; its comment fix 14931de is on main; measurement running (idle note 05:11 UTC, deadline 06:11).
- t698 session_018ogydb7Y6bLduzTzQ2kXZQ: browser-like animation-frame timing (~16.7 ms), relayed from monitor. It
  measures real waits against virtual timestamps on frame-heavy suites and element-plus and brings the user the
  choice before landing if the cost is material. On landing, tell monitor to drop its Vuetify reversed-carousel skip
  (075cd1c).
- Blocked on the user: t699 (above); t659 and t654 (Vitest PRs; Vitest allows one open PR per non-member, t659
  first); t655 on hold ("hold open issues").

## Landed this rotation (main, Dunqing/Dunqing unless noted)

t644 bbeedad; t652 1c9d82a; t656 a5447b3; t657 b72e402; t658 315bf913; t660 80c65d2; t661 3cded53; t662 27d9d67;
t664 19d4b60; t665 2fcde51; t667 7006750 (negative); t668 0c07e94; t670 7fd298f; t671 2e468d1; t672 943376a;
t675 91a0136; t676 c379cb50; t677 1f9b70c; t680 docs 23ae62ab..92a04782; t681 cde837f4; t683 f529ff3; t684 d79bb92;
t685 7cac727; t689 2758429; t690 docs 660e630..b2740c2; t691 449250e9; t693 692735c2; t695 f531073a; t696 cb87878;
t700 0f2cd91b. Monitor (worker-pushed): t663 a570e9c6, t686 5ffccd1, t687 87c759e/6c7da9b, t692 d2adeb2..4dc5890
(now 075cd1c by the monitor session). Research and audits: t669, t673, t674, t678, t679, t682, t688, t694 (results/).
The user's own commits: cd8b2b4 (isolate), 7242352 and f5b2335 (in t688's session), 6e686c6 and 86e5f474
(managed-fork GC; reviewed: correct with nits, leading to t697).

## Standing rules from the user (board.json; quote them in briefs)

- Every optimization gets a code comment with the reason and the measurement ("For all optimizations changes need a
  comment with reason").
- Docs and user-facing text are deslopped before every push to main ("The most important thing is to deslop content
  before push to main").
- Workers attach Dunqing/dotfiles themselves (create_session takes one source_url); never write "dotfiles is set up".
- Docs compare native-dom with happy-dom and jsdom only, with no day-over-day numbers ("native dom doesn't share
  publicly yet").
- realmPool stays nativeDom()'s default ("yes, still default"); memory-for-time trade-offs are deliberate.
- Known failures are only Chromium matches and test-project bugs; native-dom bugs get fixed.

## Gotchas (2026-12-16)

- Board commits: export GIT_AUTHOR_*/GIT_COMMITTER_* from `git log -1 --author=Dunqing --format=%an/%ae` in the same
  command; never type the email; check %an/%cn. Stage paths explicitly.
- Workers sometimes stop after the dotfiles add_repo step (its tool text says to ask the user); nudge them on.
- The session-start hook (setup-repo) can fast-forward local main mid-task; squash onto origin/main, not local main.
- Passes report stale answered questions as open; tell passes which results are already answered.
- Verify user quotes relayed by workers with list_events (kinds user) before recording them.
- CI is on: CI, CodSpeed and WPT run on every push to main; superseded runs are cancelled; release tags never are.
- test:consumer can fail with npm ETARGET right after a dependency publishes; rerun ("ignore it now").

## Branches for the user's cleanup

wip/perf-2-t6xx (each task's), wip/perf-2-t657-base, wip/perf-2-t683-b-negative, wip/perf-2-t679-release,
wip/perf-2-t699, wip/perf-2-handoff-r18, wip/perf-2-handoff-r19, wip/perf-2-realm-workers, plus HANDOFF-r18.md's list.
