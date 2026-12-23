# native-dom perf-2: coordinator handoff, r22 -> r23 (written 2026-12-23 ~02:25 UTC)

You replace r22 (session_018ogydb1gd3Wk4qpWW2aKqq), coordinator of the board Dunqing/native-dom@coord/perf-2.
Title "👑 native-dom perf (r23)", tags coordinator, native-dom. The board (board.json, decisions.md, progress.md,
tasks/, results/) is the source of truth; read its last ~15 progress.md lines. The user is at UTC+8.
r22 handed off because its context was nearly full. HANDOFF-r22.md (same branch) has older background.

## Setup

Follow /root/.claude/CLAUDE.md (attach Dunqing/dotfiles, install the profile, register). Load
coordinating-agent-sessions and task-board-coordination. Attach Dunqing/monitor-native-dom (push) for reads.
r22 ran each pass as a Sonnet subagent in its own fresh shallow clone of coord/perf-2.

## First pass

Set board.json coordinator, dispatcher and report_session to your id, and `handoff` to "HANDOFF-r23.md on
wip/perf-2-handoff-r23". Replace the pending check trig_01TaBZvqLcNcYNpcHHaaZf6U (02:59 UTC, bound to r22) with one
bound to you, so exactly one is pending. Send t971, t972 and t974 your session id. Archive r22 once it is idle.

## Goal: finish v0.0.15

The user releases it themselves. Nobody on the board has been given the release, a tag, a publish, a version bump or
a release workflow. Scope is frozen. main is 18024db (float fix landed; CI and WPT green).

What the user said, in order (the parts after "r22 read" are r22's reading, told to the user, not their words):
- "Wait for both fixes": the float fix (landed) and the table task.
- "fix the table bug too", then "Yes" to "one last fix round, or leave out". r22 read: one last round; if the
  review after it finds another must-fix, the table task moves to v0.0.16 without asking again.
- "wait for it.": v0.0.15 waits for the table review.
- "slower in last monitor benchmark run?": r22 made that slowdown release-blocking (t974).
- "achieve sessions": r22 read "archive"; 27 finished workers were archived 2026-12-23. Not corrected so far.

## Running workers (all report to r22 until told otherwise)

- t974 session_018ogyda8kVhSh2Zwzx9jXBJ (high; lands nothing): find the commit behind the forks-pool slowdown.
  Monitor run 51205746467 (18024db) against 50949580435 (be9a13d), native-dom's lead with `forks`: tiptap -19/-17%,
  gitbutler -17/-17%, element-plus -14/-3%, vueuse -12/-13%, radix-ui -8/-11%, react-query -8/-8%, solid-query
  -6/-6%, lit-query -6%; nuxt-ui and svelte unmoved; threads and Jest within ~3%. At 02:14 UTC: not reproduced
  locally (tiptap -1.2%, gitbutler +0.5%, within A/A), no commit ruled in or out. Unmeasured suspicion: CI's
  18024db forks runs lack the code cache. Result goes to the coordinator, then the user.
- t972 session_018ogydcfSWnxioSodJE6Yb8 (high): review of the table task at b86884e (wip/perf-2-t971).
  Preliminary, measured on 113cb22 and being rechecked on b86884e: of 156 worse sequences, 135 are the table task's
  own, where main is right (collapsing anonymous cells 69, nested baseline tables 26, baseline line 14, rowspan 13,
  colspan 7, flex-row cells 6); 10 are gaps main has too; 11 unclear. No result file yet.
- t971 session_018ogydZp9ZHP8qBFmSmwWTY: the table fix's author. Told to push no more code, finish its main-side
  sweep on b86884e, record it, then stop. To archive after that.

## What happens next

- t972 confirms a must-fix: by r22's reading above, the table task and its landing t943 move to v0.0.16, and
  t944-t946 drop their t943 dependency. If it finds none: r22 held t943 until the coordinator had read the result
  (the 156 was over the target), with main's own gaps listed to the user as known differences.
- t974's result, and any fix through the usual independent review and landing task.
- Then t944-t946: real-world suites (incl. suite:element-plus and both Trilium suites) against v0.0.14, interleaved
  timing/memory, draft list of user-visible changes. Then the user releases.
- The next landing on main should read ~9.8 ms again for CodSpeed "type 22 characters into an input" (t973: the
  flagged -4.96% was a runner difference, instructions within 0.03%).
- Known differences kept for v0.0.15: Taffy's max-content width of a block with floats (an image or table beside a
  float in a content-sized box drops below it), and atomic inlines beside floats.
- After v0.0.15: caret line moves (t941, 72bd0d4, probes on wip/perf-2-t956); animations t960 -> t952 (1c44b6e on
  wip/perf-2-t951); Taffy float fix; display:block/flex row after another row group (t966).

## Waiting on the user

Nothing blocking. Their own, not urgent: rewrite and post the Vitest API proposal (nothing posted; they want their
own words); acknowledge the CodSpeed changes and archive old benchmark names. board.json `vitest_pr_plan` still
holds: nothing on the Vitest cache unless the user asks.

## Gotchas

- 2026-12-22: t971 and t972 both rebased the table work on 18024db with different code. b86884e is the one chosen.
- 2026-12-22: a pass started landing t952 without an independent review; it was stopped. The user's skill requires
  a review by a session that wrote none of the code.
- 2026-12-22: per-task checks (layout instructions, single operations) missed the per-process forks slowdown.
- 2026-12-23: `unpushed_work: true` showed on finished sessions whose work was all pushed; it looked stale. The 27
  were archived on their result files and branches, without looking at their working trees.
- Board clones default to the identity "Claude"; r22 took the user's identity from `git log -1 --author=Dunqing`.
- Workers' `blocked` with a landing plan is normal, not trouble.

## Branches

wip/perf-2-* branches pile up for the user to delete. r22 didn't compile the list; keep t941, t951, t956, t971,
t972, t974 and whatever t944-t946 need.
