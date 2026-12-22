# t854: review of ac52bdc..be9a13d

`/code-review medium` on the range (fresh context) reported two findings, both in `9b60e45`
(`fix: repair release readiness regressions`). Neither changes the result of any suite run in
this task. Both are follow-ups, not release blockers.

1. `packages/runtime/src/window-options.ts:388`: a fetch that replaced Node's global before the
   Window was created (a mock or a wrapper such as an interceptor) now gets `withHostBody(init)`,
   a Proxy over the caller's init, instead of the init itself. A window FormData made before the
   host link reaches it as a multipart Blob. This is deliberate: the comment above it names
   withHostBody, and the new test "sends FormData through a replaced host fetch as multipart"
   covers a wrapper that forwards to Node's fetch. What it costs: a mock that asserts identity
   (`toBe(init)`) or `body instanceof FormData` on an unlinked FormData now fails. Deep equality
   of other fields still holds. Only Windows created after the global fetch was replaced take
   this path. The Vitest environment creates its Window before setup files run, so a test that
   mocks fetch in a setup file or test calls the mock directly. No real suite here hit it.
2. `packages/runtime/src/document-io.ts:165`: DOMParser's XML copy cache now parses and keeps
   a copy the first time it sees a string, where before it did so on the second sight. A
   one-off parse now costs a parse plus a native import (about 260 + 110 us by t847's numbers,
   against 260 us before). Each window keeps up to 128 copies of at most 64 KB of markup. The
   doc comment on line 153 still says "null the first time". This is a performance trade-off,
   not a correctness bug: the copy is what the same parse makes, and markup with an error isn't
   kept.

Link mirror contract (4865c13's check): head's `link_mirror.rs` hands out mirror chunks of
`CHUNK_LEN + LINK_CHUNK_NODES` = 256*8 + 256 = 2304 words: link slots followed by one name
code per node (efe6156). `tree-links.ts` checks `MIRROR_CHUNK_WORDS` = (1<<8)<<3 + (1<<8) =
2304 when it loads a chunk, and held chunks keep their 24 words. The 132 name codes in
`html_name_code` (link_mirror.rs) match `MIRRORED_HTML_NAMES` (element-names.ts) in name and
order, checked by script. mirror-names.test.ts covers the same, and `STATUS_MAY_HAVE_FORM` = 11
matches on both sides (STATUS_WORDS 12). The binding that Trilium loaded reports
`linkChunk(0).length` 2304.
