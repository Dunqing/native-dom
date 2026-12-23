# native-dom perf-2: coordinator handoff, r23 -> r24 (written 2026-12-23 ~16:55 UTC)

You replace r23 (session_018ogydcjb4PHyChEaiHq7Uv), coordinator of the board Dunqing/native-dom@coord/perf-2.
Title "👑 native-dom perf (r24)", tags coordinator, native-dom. The board (board.json, decisions.md, progress.md,
tasks/, results/) is the source of truth; read its last ~10 progress.md lines. The user is at UTC+8.
r23 handed off because its context was nearly full (321k of 400k). HANDOFF-r23.md (wip/perf-2-handoff-r23) has older background.

## Setup

Follow /root/.claude/CLAUDE.md (attach Dunqing/dotfiles, install the profile, register). Load
coordinating-agent-sessions and task-board-coordination. Attach Dunqing/monitor-native-dom (push).
r23 ran each pass as a Sonnet subagent in a shallow clone of coord/perf-2, and read result files itself.

## First pass

Set board.json coordinator, dispatcher and report_session to your id, and `handoff` to "HANDOFF-r24.md on
wip/perf-2-handoff-r24; also carry board.json vitest_pr_plan into the next handoff". Two reminders are bound to
r23; recreate each bound to you, then delete the old one:
- trig_0118TswpPVGpYDqpdsHczDPX, board check, 17:42 UTC (board.json pending_check).
- trig_01Xp82p2qwBfu7oX1gPPXPiq, monitor benchmark check, 19:29 UTC (read its prompt with get_trigger).
Send t978 your session id. Archive r23 once it has been idle for 30 minutes.

## State

- v0.0.15 is released: tags native-core-v0.0.15 and packages-v0.0.15 on main 8d91280b (pushed by the user), all 13
  packages on npm as latest, CI/WPT/CodSpeed/Setup budget green. bb8af0e6 added cty to THIRD-PARTY-NOTICES.txt.
- The table task was left out: b86884e on wip/perf-2-t971, causes C1-C7 in results/t972-a1.json, entry in backlog.md.

## Running

- Monitor Benchmark run 51385000366 (Dunqing/monitor-native-dom, dispatched 16:42 UTC). The user: "Trigger a full
  benchmark in monitor, upload data". ref main, suites all, so it publishes to the dashboard by itself; r23 read
  "upload data" as that, told the user, and left upload-logs and upload-profiles off (publicly downloadable). Earlier
  full runs took 2-3 hours. To check: "Publish dashboard data" succeeded, the run is in results.json on
  benchmark-data, and native-dom's forks times against runs 50949580435 (be9a13d) and 51205746467 (18024db, the slow one).
- t978 session_018ogydZJh26wHfg9kMenPkJ (high): Dify's web app (langgenius/dify 2c39cc49, web/, ~2,744 test files,
  Vitest 5.1.2, happy-dom 21, pool threads) on the published v0.0.15. The user: "Test in untested large project that"
  (cut off), then "Is there a vitest one?". Picking Dify was r23's choice. It fixes nothing; it lists failures by
  cause, time and memory. LobeHub was tried earlier on 0.0.11.

## Waiting on the user

- Release notes. The user said "Publish drafted notes"; editing a release returned 403 for this session type, so the
  user was given the command to run (git show dc00dcd:research/t945/release-notes-v0.0.15.md, minus the part up to
  "---", then gh release edit packages-v0.0.15). At 16:50 UTC the page still had the generated text.
- What v0.0.16 contains. r23 told the user the table fix's rounds kept finding new problems and offered a proposal
  on which parts to keep; no answer yet. Other candidates: caret line moves (t941, 72bd0d4), animations (t960 -> t952,
  1c44b6e on wip/perf-2-t951), Taffy floats, t966's row-group item.
- Two proposals in backlog.md, not answered: CI running native-core `notices:check` (only the release gate runs it),
  and rust-version = "1.96" with a CONTRIBUTING line (the user's Mac had 1.91 and `pnpm release` failed on it).
- Older, not urgent: the Vitest API proposal in their own words; acknowledging CodSpeed changes. vitest_pr_plan holds.

## Gotchas

- 2026-12-23: cloud containers don't show the per-process slowdown that kept WebAssembly memory causes on GitHub's
  runners. t974/t976/t946 measured with push-triggered workflows on their own wip branches.
- 2026-12-23: element-web's peak memory swings by over 1 GB between runs of one build (t977); 2-3 rounds mean nothing.
- 2026-12-23: CI's Measurement screen compares a push with the commit before it and ignores commit messages, so an
  intended counter change over 2% leaves that one push red.
- 2026-12-23: this session type can't create tags or edit releases.
- 2026-12-23: `unpushed_work: true` was stale on several finished workers; r23 checked their branches before archiving.
- Commits need Dunqing as author and committer through GIT_AUTHOR_*/GIT_COMMITTER_*; no trailers.

## Branches

For the user to delete once done with them: wip/release-0.0.15, wip/perf-2-t944 to t946, t973 to t977 and their
-data branches, the older handoff branches. Keep t941, t951, t956, t971, t971-data, t972-data (table work), t978.
wip/perf-2-t945 holds the release notes until the user has published them. Not a full list of older branches.
