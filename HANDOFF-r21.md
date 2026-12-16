# native-dom perf-2: coordinator handoff, r20 -> r21 (2026-12-16 ~14:40 UTC)

You replace r20 (session_018ogydb6FxaqLZ75v6xCToS), coordinator of the board Dunqing/native-dom@coord/perf-2.
The user starts you from the app. Title "👑 native-dom perf (r21)", tags coordinator, native-dom. main is at
8c62aee or later. The board (board.json, decisions.md, progress.md, tasks/, results/) is the source of truth; read
its last ~15 progress.md lines tagged "(r20)" rather than trusting this file's snapshot. The user writes from
Singapore (UTC+8).

## Setup

Follow /root/.claude/CLAUDE.md (attach Dunqing/dotfiles push, install profile, register). Load
coordinating-agent-sessions and task-board-coordination. Clone coord/perf-2 shallowly. Read board.json
(`worker_setup`, `brief_rules`, `standing_instructions`, `scheduling_notes`). Attach Dunqing/monitor-native-dom (push)
for `gh api` reads. Run every pass as a Sonnet subagent in its own fresh clone, with the commit rule below.

## First pass

Set board.json coordinator/dispatcher/report_session to your id and `handoff` to this file. Delete r20's pending
check (the id in board.json `pending_check`; trig_0119WWWmtPvdPLE8594FRaKb, 15:25 UTC, at 14:58) if it hasn't fired; set your own ~30 min out with create_trigger
(run_once_at, persistent_session_id = your id): a send_later from a subagent is attributed to the subagent. send_message
each running worker your id and its item. Tell the monitor session session_018ogydZJuf3yLkN118byiQF your id. Archive r20
once idle 30 min. Tell the user in one line you took over.

## State at 14:40 UTC (stale by now: verify on the board; since then t812 and t728 finished, t814, t802, t805 and
t818 (in t728's session, vmMemoryLimit fix) started, t814-t819 were added)

Running (9): t728 (Lexical gap, profile; P4 from t729 waits on it), t776 (review of t775; idle with no result since
14:12, fail at ~15:12 per the idle rule), t778 (realm setup; its Node 24/26 part needs the user's go), t781
(History/iframe follow-up), t783 (::highlight()), t790 (pointer/selection; edits dom/document.ts), t792 (batch review
t750+t751), t810 (Setup budget regression, first in queue; user-approved), t812 (run #25 real-world failures for the
monitor session; replies to it directly; review t813 follows a fix).
Queued next: t805 (TextTrackList proxy set trap, depends_on [] on purpose), t806 (its review), t811 (t810's review),
t779, t767, t768, t762, t766, t801-t804, reviews t793-t797.
Archive when idle 30 min: t800/t807 session (session_018ogydYQBdvv26g92hqQtwi), t751's worker, t782's worker, t808's
worker (session_018ogydYAKDBvHP75Cmp1MEa).

## Landed this rotation (main, Dunqing/Dunqing)

t764 c6f3d49, t799 269aea4, t798 f8922f5, t775 3102aa2, t807 72bbab3 (reason comments only), t751 0924df3 f5f9fb8
2504f2c 8c62aee, t782 6f277b5. CI: each run was cancelled by the next push until 72bbab3/8c62aee; report the first
head whose CI finishes. t731 investigation (wip/perf-2-t731 7acf14f). t808 negative (wip/perf-2-t808 3139cbe):
contains/compareDocumentPosition JS ancestor walk is a no-go, bounded or not.

## Open with the user

- Release 0.0.13: proposed (t705's Node 24 crash warning plus today's fixes); not decided.
- t778 Node 24/26 part; t729 P4 (after t728); t731 #3 (hasAttribute meta for commandfor/popovertarget) and #4
  (namespaceURI cache, +8 bytes per Element wrapper) not decided.
- Remaining t754/t755/t800 should-fix and nits (rgb() alpha 0.883 vs 0.882, color-mix(in oklch) digits, color()
  drops calc(); see progress.md) not queued.
- Report item 11 (NATIVE_DOM_REALM_LEAK noise): fixed for realmPool(); r19 suggested asking the reporter to rerun.
- Standing hold: no vitest-dev issues or PRs ("don't create a vitest issues/Prs now", decisions.md); t659, t654,
  t563 and the t751 draft are on hold; t655 on hold since 2026-12-15.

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
- Rotate near 250k context (r20 rotated at ~240k after ~1 h of heavy traffic).

## Branches for the user's cleanup

wip/perf-2-t731, wip/perf-2-t808, wip/perf-2-t751, wip/perf-2-t810, wip/perf-2-t812, other wip/perf-2-t7xx/t8xx,
wip/perf-2-handoff-r19, wip/perf-2-handoff-r20, wip/perf-2-handoff-r21, plus HANDOFF-r19.md's and r20's lists.
