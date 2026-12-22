# native-dom perf-2: coordinator handoff, r21 -> r22 (written 2026-12-22 ~01:05 UTC)

You replace r21 (session_018ogydbwGVxBjpTnWYrQ6Cj), coordinator of the board Dunqing/native-dom@coord/perf-2.
Title "👑 native-dom perf (r22)", tags coordinator, native-dom. The board (board.json, decisions.md, progress.md,
tasks/, results/) is the source of truth; read its last ~15 progress.md lines. The user writes from Singapore (UTC+8).
r21 handed off because the user hit a usage limit, not for context.

## Setup

Follow /root/.claude/CLAUDE.md (attach Dunqing/dotfiles push, install profile, register). Load
coordinating-agent-sessions and task-board-coordination. Attach Dunqing/monitor-native-dom (push) for `gh api`
reads. Run every pass as a Sonnet subagent in its own fresh shallow clone of coord/perf-2, with the commit rule
under Gotchas.

## First pass

Set board.json coordinator/dispatcher/report_session to your id and `handoff` to "HANDOFF-r22.md on
wip/perf-2-handoff-r22". No pending check exists (pending_check null; r21 deleted none and left none). No workers
are running. Archive r21 once it has been idle 30 min (no unpushed work at handoff). Then tell the user in one line
that you took over, and give them the release question below first.

## State at handoff

- Board HEAD ae87650. No running workers. Open idle sessions kept on purpose: t848
  session_018ogydZL38iiPYJJ4SbuJZQ (release plan, blocked on the user), t835 session_018ogydbDmQ4oDXZPupunHvb
  (archive needs the user's OK), t829 session_018ogydYDooAJJv7odX5ynw4 (blocked on the user's #12322 question).
  All other r21 workers (t849-t853) are archived.
- v0.0.14 is NOT released: tags native-core-v0.0.14 / packages-v0.0.14 don't exist (latest v0.0.13).
- main moved past the audited release candidate. The plan in pending_user_items names ac52bdc (audited: t848
  checks, t849 SVG fix b8c046e, t853 review of 4865c13, docs fix ac52bdc; CI/WPT/CodSpeed green). Since then 10
  commits landed from outside the board (2026-12-19..21), main HEAD be9a13d, CI 18 success / 2 skipped:
  20ea41e, 9b7896c, 9aeedfe, cfb1e31 (perf runtime/native-core), 1103cb6 (#2), efe6156 (#3), a34424f (#4)
  (perf, merged as PRs #2-#4: the repo may now use PRs; check AGENTS.md before briefing), 9b60e45 "fix: repair
  release readiness regressions", d84b184, be9a13d (vitest realm leak warnings).
  `pnpm release` commits on top of main, so releasing means releasing the current head, not ac52bdc.

## Waiting on the user (also in board.json pending_user_items)

1. Release v0.0.14. Ask: re-audit the 10 new commits (a short task: CI on head, the real-world suites they can
   reach, Trilium/browser-mode with the same-commit binding, release:unified:check, an addendum to
   RELEASE-AUDIT-0.0.14.md) and then release head, or did the user already audit them (9b60e45 suggests they ran
   their own readiness pass)? The user runs `pnpm release --release 0.0.14` on a clean checkout and pushes the
   tags themselves (cloud sessions get 403 on tags). After the tags, a pass checks the Release: native core and
   Release: JS packages workflows and the npm publish. Update pending_user_items to the new head first.
2. P3 upstream: lift the Vitest PR rule for Dunqing/vitest wip/perf-2-t844-p3 836933b (forks only: VueUse forks
   wall 0.907 happy-dom / 0.974 native-dom on top of #12135; threads NO-GO), or keep it on the fork.
3. t829: approve the one-PR-after-#12322 plan in its session, or fold it into #12322.
4. After the release: t842 follow-ups `<col>`/`<colgroup>` widths (8-9 ckeditor tests) and verifying the 23
   unverified ckeditor failures. Also t853's minor known gaps (results/t853-a1.json) and t852/t850's: SVG with only
   viewBox or only width, and input type=image, lay out at 0x0.
5. t835 session: OK to archive?

## Findings from r21 (details in results/)

- t849 b8c046e: `<img>` with layout on now uses the loaded natural size (was 0x0 without both width/height attrs).
- t850's "266deb5 breaks Trilium" was a harness error (t851, t852): pnpm nested the npm 0.0.13 native-core binding
  (1024-node link chunks) under the runtime, which reads 256-node chunks since 266deb5. Same-commit binding:
  content_embed_caret 29/29; ckeditor 3261/63 on b8c046e vs 3259/65 on b9b0ec64. 4865c13 now throws on a
  mismatched binding. t837, t842, t849 and t850's bisect measured 0.0.13 for Trilium (board.json scheduling_notes).
- t848: 12 realm-mode suites x vmThreads/vmForks match v0.0.13 exactly; published 0.0.13 smoke install passes.

## Gotchas

- Board commits: export GIT_AUTHOR_*/GIT_COMMITTER_* from `git log -1 --author=Dunqing --format=%an/%ae` in the same
  command; never type the email; check %an/%cn. Stage paths explicitly. Clones default to identity "Claude".
- Browser-mode/Trilium harness runs: confirm the native-core binding is the same-commit build (pnpm override,
  linkChunk(0).length 2048), not the nested npm one, before trusting a result (2026-12-18).
- A pass skipped the separate review for a fix a review worker landed (4865c13); r21 queued it (t853). Passes
  should add a review task for any code a review task lands.
- A worker idle with no result may be waiting on its own background CI watcher (t853 2026-12-18): read its last
  events before treating it as failed.
- get_session's post_turn_summary can misstate a worker's result; trust the result file.
- archive_session doesn't refuse unpushed work: check unpushed_work first.

## Branches for the user's cleanup

native-dom: everything listed in HANDOFF-r21 plus wip/perf-2-t840, t841, t842(-research), t843, t844, t845, t846,
t847, t848, t849, t850, t851, t852, t853, wip/perf-2-handoff-r17..r21. Keep t837, t829, t832(-research), t835.
Dunqing/vitest: wip/perf-2-t844-head (keep wip/perf-2-t844-p3 while item 2 is open).
