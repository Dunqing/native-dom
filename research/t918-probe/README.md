# t918 probe (review of t917, c29ed91..2e222dd)

Not for main. `probe2.rs` is appended to `packages/native-core/src/layout/tests.rs` (an ignored
test, `zz_probe`); `run.sh <cases.txt>` runs it on a c29ed91 checkout (`*.before`) and a 2e222dd
checkout (`*.after`), and `chromium.js` runs Chromium 159 (`*.chrome`), 800x600. Each case line
is HTML, optionally followed by tab-separated `id`, `style` pairs applied after the first layout.
`compare.py x.chrome x.before x.after` prints rects that differ from Chromium.
