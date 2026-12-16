# t728 Lexical data

Lexical b753a6ad, native-dom afbaf17 (release binding, packed), monitor-native-dom c5ab77a harness,
Linux 4 vCPU, Node 22.23.5, known failures removed (raw run, one run per DOM).

- `vitest-json-*.json.gz`: Vitest JSON reporter output per DOM.
- `lex-failures-main-afbaf17.json`: every test failing in either DOM, with its known-failure group.
- `lex-attrcheck.txt`: Expected/Received check of native-dom's failures (attribute order after
  normalizing attribute order in every tag).
- `attr.cjs`: Chromium probe of style-attribute order after CSSOM writes.
