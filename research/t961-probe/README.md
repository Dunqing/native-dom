# t961 probe (review of t937's fixes 44ffb59, 091d3c8, rebased as 57c73cb, d344034 on main 702a760)

`probe5.diff` is t937's `zz_probe` test plus two options: a mutation id prefixed with `+` is
batched with the next one (no relayout between), and `PROBE_NOVERIFY=1` turns off the debug
incremental-vs-full check to read release-like geometry. `run.sh <cases.txt> <sides>` runs it in
`/home/user/rv/<side>` (base = 702a760, head = d344034), `chromium.js` runs Chromium 159
(`*.chrome2`). Must-fix repro: `j.txt` case 2 (`i.txt` case 2 too); `j.head.verify` has the panic,
`j.head` the NOVERIFY geometry.
