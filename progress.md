# Progress for perf-2

- 2026-11-28 coordinator: board written at main 75111f1. Conversation-mode worker session_018ogydc3XnS4dF8xHV8KB8p (own-cost table, packages/bench) is still running under the coordinator, not this board.
- 2026-11-28 14:57 dispatcher session_018ogydb5Z3NuRfdXWQKk599: started t01 (session_018ogydZVBo8sskdA3bn9JPt), t02 (session_018ogydYe8Hgztf54tdr5Vnr), t03 (session_018ogydcuqTJG6qjrLQSx3XK). t04 waits on t02; t05 on t02-t04. Nothing blocked; no decisions needed. Check trig_01WpK5tRRyomGXnpwHk8a1ws at 16:12Z.
- 2026-11-28 14:58 dispatcher: report session request applied: decision recorded, t06 and t07 added (depend on t01). Running t01-t03; nothing blocked.
- 2026-11-28 15:19 dispatcher: added t08 (no deps; starts when a slot frees), decision recorded. Running t01-t03; nothing blocked.
- 2026-11-28 15:20 dispatcher: own rate_limit_info shows seven_day allowed_warning (resets 2026-12-01T01:00:00Z). Per the report session's rule, new workers are paused; t01-t03 keep running. t04-t08 wait until the report session lifts the pause or the warning clears.
- 2026-11-28 15:21 dispatcher: pause lifted per the user. t01-t03 still running (no results yet); t04-t08 start as slots free.
- 2026-11-28 15:27 dispatcher: added t09 (no deps; research only). Running t01-t03; queued t04-t09; nothing blocked.
- 2026-11-28 15:35 dispatcher: t09 brief extended (not started yet). Running t01-t03.
