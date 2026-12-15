# native-dom perf-2: coordinator handoff, r17 -> r18 (2026-12-15 ~14:55 UTC)

You replace r17 (session_018ogydYdYKGBEh5wPK8Laam), coordinator of the board
Dunqing/native-dom@coord/perf-2. Title "👑 native-dom perf (r18)", tags coordinator, native-dom.
main is at 64e996e4 or later. Rotation reason: r17 context 324k of a 367k threshold.

## Setup

Follow /root/.claude/CLAUDE.md (attach Dunqing/dotfiles push, install profile, register). Load
coordinating-agent-sessions and task-board-coordination. Clone coord/perf-2 shallowly into
/home/user/board. Read board.json, decisions.md from "2026-12-15 ~13:2" on, and the last ~25 lines
of progress.md. Attach Dunqing/monitor-native-dom (push) for `gh api` reads. Run every pass as a
Sonnet subagent with the commit rule under Gotchas.

## First pass

Set board.json coordinator/dispatcher/report_session to your id; delete r17's pending check
trig_018WLBrs3jK2sA75uczMo6Cf if not fired and set your own send_later (~50 min). send_message each
running or blocked worker (below) your id, restating its item. Archive r17 once idle 30 min. Tell the
user in one line you took over (Singapore time UTC+8).

## Running (board tasks)

- t652 session_018ogydaQu7GEcvbXvih7mR9: land the realmPool worker-count rule (prototype 4b5e9043 from
  the user's Mac study, wip/perf-2-realm-workers 9b7e8a0d), with the Vitest 5.0.0-5.0.3 fallback and the
  shared-server inline-project caveat in its brief.
- t656 session_018ogydbueWiMg4g8jCAenq9: profile the runtime's own JS on real suites, cut the heaviest
  frames (the user asked in t648's session).
- t657 session_018ogydYYZRLGic5gRUHLuQZ: <img> load/error events outside browser mode (Chromium).
- t658 session_018ogydaRVKrXVkWooZDvUnc: background shorthand back to Chromium 158's specified form
  (user: "back to chromium 158 now."); d4d8f1d75's computed half stays; real-suite + WPT check first.
- t660 session_018ogydYodXf11Ew9ajhuZDG: remaining LobeHub realm-only failures (cross-realm typed
  arrays in jszip, a toBe identity, EditorCanvas). LobeHub is only a test project (user: "lobehub test only").
- Blocked on the user, who approves in the worker's session (PR/issue posts):
  - t654 session_018ogydbBkbkczSMLvYBsPR8: vitest PR exposing providedOptions (Dunqing:feat/provided-options-public cb461209).
  - t655 session_018ogydZyjH6Cp9fgCCfHjKq: vitest issue on default workers vs performance cores (fork
    wip/perf-2-t655 4259ef66). r17 told it its "no prior contributions" premise is wrong (the user has 42
    merged vitest PRs) and to recheck issue vs PR. Its body says Node 26.15 for the Mac study: unverified.
  - t659 session_018ogyda7d31m7nDTBgySifU: vitest PR "fix(vm): make Module.prototype.require a method in vm pools" (7ba24a98).
- Queued: t641 (n8n harness workarounds), t644 (leftovers detector): depend on t650 (landed) and t652.
- Archive when idle 30 min: t573 session_018ogydcj4JnsqjaA8nQidfi, t650 session_018ogydcFQQMGRKtRGTB4fe5,
  t652..t660 once finished.

## Landed or closed this rotation

t646 b7238fc..537cb88 (simplify); t640 44c1d2a 7625976; t647 49f91e9 (undo sweep reverted); t642 8e1a1f3
(browser-mode input queue; pin-input not fixed); t650 64e996e (realm Error/Request matching; import.meta gap
was not native-dom's). Negative: t648 (napi free functions: 12-18 ns/call, a8341a6 docs), t649 (n8n late
errors are user-side), t651 (Oxc oxc_napi RegExp; oxc-project/oxc#31424 owned by the Oxc coordinator
session_018ogydb5SbhqV9oPMSyiNh4), t653 (1 ms keydown/keyup gap: no fix; user "don't land it"), t573 (user
dropped the proposal).

## Outside the board

- Monitor dashboard session session_018ogydZJuf3yLkN118byiQF: landed n8n known failures and pin-input
  browser known failures (b63f2b1); rewrote monitor main so the user is author/committer (user approved;
  old head 0c99fb8, new 83f34ea, backup wip/backup-main-0c99fb8); now commits as the user. The Compatibility
  CI job session session_018ogydYtgsySLuSkR5wX24r reset to the new main and commits as the user.
- The user's other chat session_018ogydZ9rD937TitAbAzo1m sends board requests (with the user's Allow).
- glibc 2.43 on 0.0.11's Linux x64 binding: fixed on main by 54d80d6f/6294897f (after v0.0.11); ships next release.

## Gotchas (2026-12-15)

- Board commits: export GIT_AUTHOR_*/GIT_COMMITTER_* from `git log -1 --author=Dunqing --format=%an/%ae`
  in the same command; never type the email; check %an/%cn. Stage paths explicitly.
- Passes tend to add depends_on for directory-level overlap; check whether the dependency is real
  (r17 started t648, t651, t657, t658 in parallel with rebase notes).
- A pass once reported an answered question as open (t642 pin-input); check decisions.md before relaying.
- Verify a user quote relayed by a worker from its own session with list_events (kinds user) before acting.
- Workers often finish before a coordinator message reaches them; restate the item in each message.

## Branches for the user's cleanup

wip/perf-2-t648 ... -t660 (each task's), wip/perf-2-handoff-r17, wip/perf-2-handoff-r18,
wip/perf-2-realm-workers (after t652 lands), monitor-native-dom wip/backup-main-0c99fb8, plus those in
HANDOFF-r17.md.
