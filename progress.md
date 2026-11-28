# Progress for perf-2

- 2026-11-28 coordinator: board written at main 75111f1. Conversation-mode worker session_018ogydc3XnS4dF8xHV8KB8p (own-cost table, packages/bench) is still running under the coordinator, not this board.
- 2026-11-28 14:57 dispatcher session_018ogydb5Z3NuRfdXWQKk599: started t01 (session_018ogydZVBo8sskdA3bn9JPt), t02 (session_018ogydYe8Hgztf54tdr5Vnr), t03 (session_018ogydcuqTJG6qjrLQSx3XK). t04 waits on t02; t05 on t02-t04. Nothing blocked; no decisions needed. Check trig_01WpK5tRRyomGXnpwHk8a1ws at 16:12Z.
- 2026-11-28 14:58 dispatcher: report session request applied: decision recorded, t06 and t07 added (depend on t01). Running t01-t03; nothing blocked.
- 2026-11-28 15:19 dispatcher: added t08 (no deps; starts when a slot frees), decision recorded. Running t01-t03; nothing blocked.
- 2026-11-28 15:20 dispatcher: own rate_limit_info shows seven_day allowed_warning (resets 2026-12-01T01:00:00Z). Per the report session's rule, new workers are paused; t01-t03 keep running. t04-t08 wait until the report session lifts the pause or the warning clears.
- 2026-11-28 15:21 dispatcher: pause lifted per the user. t01-t03 still running (no results yet); t04-t08 start as slots free.
- 2026-11-28 15:27 dispatcher: added t09 (no deps; research only). Running t01-t03; queued t04-t09; nothing blocked.
- 2026-11-28 15:35 dispatcher: t09 brief extended (not started yet). Running t01-t03.
- 2026-11-28 15:41 dispatcher: t02 landed 6ec5bf6 (checked: on main, Dunqing/Dunqing; CI not checked). Import 71.7->40.7 ms; tldraw-editor own cost 2.88x vs happy-dom (target 2x met); Vuetify browser mode unchanged, 1.17-1.18x vs Chromium (target 1.5x not met). Worker cost $7.16, peak context 221k (still finishing; archive later). Started t04 (session_018ogydcC5yRM4UrKgK4nK3m). Running t01, t03, t04. Gotcha for the user: module.enableCompileCache() cut import ~50->33 ms but writes a cache from users' processes; needs a decision. Check trig_01WpK5tRRyomGXnpwHk8a1ws at 16:12Z.
- 2026-11-28 15:48 dispatcher: added t10 (no deps). Running t01, t03, t04; queued t05-t10.
- 2026-11-28 15:56 dispatcher: t01 landed research bfe4d5e (checked: on research branch, Dunqing/Dunqing). Vuetify 1.17x, bits-ui 1.28x Chromium; own cost tldraw-editor 2.25x (met), nuxt-ui 1.63x (needs -6.26 s). Worker finding: browser mode 1.5x is out of reach through native-dom alone (module loading and forks-pool IPC dominate); t09 covers that. t01 cost $5.04+, peak 226k (still finishing; archive later). t02 worker archived (final $7.94, 232k). Started t06 (session_018ogydc2juYwZvWYDpJ857v). Running t03, t04, t06. t07 next when a slot frees.
- 2026-11-28 15:57 dispatcher: added t11 (report session request). Queue order for free slots, overriding id order: t07, t11, t08, t09, t10 (t05 when t03/t04 land).
- 2026-11-28 15:57 dispatcher: report session confirms its own-cost worker finished (cb4449d) and is archived; realworld*.ts free for t08/t11.
