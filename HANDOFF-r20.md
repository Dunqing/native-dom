# native-dom perf-2: coordinator handoff, r19 -> r20 (2026-12-16 ~07:35 UTC)

You replace r19 (session_018ogyda9jHBE3QVcZygcAcz), coordinator of the board Dunqing/native-dom@coord/perf-2.
The user starts you from the app (no parent). Title "👑 native-dom perf (r20)", tags coordinator, native-dom.
main is at 1dc02483 or later. The board (board.json, decisions.md, progress.md, tasks/, results/) is the source of
truth; this file only orients you. The user writes from Singapore (UTC+8).

## Setup

Follow /root/.claude/CLAUDE.md (attach Dunqing/dotfiles push, install profile, register). Load
coordinating-agent-sessions and task-board-coordination. Clone coord/perf-2 shallowly. Read board.json
(`worker_setup`, `brief_rules`, `standing_instructions`), decisions.md from "2026-12-16 ~05:45" on, and the last
~25 lines of progress.md. Attach Dunqing/monitor-native-dom (push) for `gh api` reads. Run every pass as a Sonnet
subagent with the commit rule under Gotchas; give concurrent passes their own fresh clone.

## First pass

Set board.json coordinator/dispatcher/report_session to your id. Delete r19's pending check
trig_01LwAx6EoozQZPF7fctaWaa8 (08:14 UTC) if it hasn't fired; set your own (~50 min). send_message each running
worker below with your id and its item. Tell the monitor session session_018ogydZJuf3yLkN118byiQF your id. Archive
r19 once idle 30 min. Tell the user in one line you took over.

## Running

- t697 session_018ogydaVer7PAcZnMWBTm6L: landing the trimmed realm-gc change 8c94564 + one-line fix 635ec89
  (high-water restart when the committed heap shrank) after a gate rerun, no further review (user: "Yes and skip
  gate?"; r19 kept the gate: AGENTS.md requires it). Unblocks t702 (Linux check of 86e5f474 + t697), t703 (flaky
  realm-gc.test.ts, expected 1 got 2, rerun passed), t704 (batch review t697+t703).
- t706 session_018ogydZQGsPyFnbxvQKHkxb: migration docs from both feedbacks (tasks/feedback-*.md), no 0.0.11 section.
- t709 session_018ogydckWcQ9ainqxxCLKSV: one end-of-run NATIVE_DOM_REALM_LEAK summary; check GC-timing false
  positives. Overlaps t697 on realm-mode.md. t713 (realm mode on mixed projects) waits on it; t710 reviews t705/t707/t709.
- t712 session_018ogydccRhaBn7kBL4b9xkE: DOMParser error document for malformed XML like Chromium.
- t714 session_018ogydZkeyNdWq469QercVX: compare-runs.mjs quotes, grouping, --cwd.
- t715 session_018ogydYe2pZcB631WPYDiCs: bits-ui Chromium-reference failures for the monitor session (user:
  "Queue t715"); replies to monitor directly.
- t711 (todo, after t706): agents.md tries realm mode after the clean run, and migrating agents investigate a
  failure's source (Chromium run, minimal repro, measured claims) before reporting (user, 2026-12-16 ~07:20).
- Finished, not yet archived: t698, t705, t707, t708 (archive once idle 30 min).
- Blocked on the user: t659, t654 (Vitest PRs, t659 first); t655 on hold ("hold open issues"); older t563, t566.

## Landed this rotation (main, Dunqing/Dunqing)

0.0.12 released (478486e; npm latest; packages-v0.0.12 body set by the user). t701 674dc5dc (release workflow
display names "Release: native core"/"Release: JS packages"; file names unchanged for npm trusted publishing).
t698 negative (no runtime change; docs 0b752cb; wip/perf-2-t698, -t698-b). t707 Chromium match (wip/perf-2-t707).
t708 3a2bc1e. t705 1dc0248 (NATIVE_DOM_REALM_NODE warning on Node >=24 <24.22 without --no-sparkplug; CI was pending).

## Open with the user

- Release 0.0.13: proposed once t697, t705, t706, t709, t712 land (t705's Node 24 crash warning is the reason to
  ship soon). Not decided.
- Offered earlier, not queued: t694's Vitest loader fixes upstream; realmPool GC-margin trial; monitor benchmark rerun.

## Gotchas (2026-12-16)

- Board commits: export GIT_AUTHOR_*/GIT_COMMITTER_* from `git log -1 --author=Dunqing --format=%an/%ae` in the same
  command; never type the email; check %an/%cn. Stage paths explicitly.
- Passes read stale result files (t699 "tags refused" after the release had published): verify tags/runs/npm.
- Auto mode blocks queuing tasks from pasted or other-session text without the user's own request: ask first.
- Cloud sessions can't edit GitHub releases or push tags (403); the user does those.
- Coordinator context reached 300k by ~07:30 after ~2 h: rotate earlier (about 250k).

## Branches for the user's cleanup

wip/perf-2-t697, wip/perf-2-t698, wip/perf-2-t698-b, wip/perf-2-t699, wip/perf-2-t707, the other wip/perf-2-t7xx
branches, wip/perf-2-handoff-r19, wip/perf-2-handoff-r20, plus HANDOFF-r19.md's list.
