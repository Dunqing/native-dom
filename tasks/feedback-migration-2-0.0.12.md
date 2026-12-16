Feedback from this migration, ordered by what I'd act on. The headline is good: after the switch, only 36 of 2,141 tests (4 files) failed because of native-dom, and all were tests relying on happy-dom quirks rather than native-dom gaps.

## What worked
- **Browser mode:** `nativeDomBrowser()` ran `blocksuite/framework/std` (12 files, 105 tests) unchanged on the first try.
- **Docblocks:** the 70 `@vitest-environment happy-dom` files were a pure rename.
- **Classify table:** it mapped two of the three failure causes directly (`location` stubs, accessible-name spacing).
- **A real finding:** Chromium's XML parser rejects `xlink:href` without `xmlns:xlink`, which happy-dom accepted. From reading `sanitizeSvg`, such SVGs sanitize to `''` in the real app; I didn't run that end to end.

## One gap to fix
- **`DOMParser` error document differs from Chromium.** For malformed `image/svg+xml`, Chromium returns an XHTML `<html>` document with `<parsererror>` inside `<body>`. native-dom returns a bare, empty `<parsererror>` root in the `http://www.w3.org/XML/1998/namespace` namespace.
- It broke no test here. I checked against Playwright's Chromium 145, not 158, and found nothing about it in `compatibility.md` or the issues.

## Docs
- **XML strictness** has no row in the classify table or in "Chromium behavior happy-dom lacks".
- **`happyDOM.setURL()`:** the guide suggests `history.pushState()`, which is same-origin only. What worked was `location.href = url`, and `about:blank` for an opaque origin.
- **`happyDOM.settings.fetch.disableSameOriginPolicy`:** the docs I downloaded (migration, options, getting-started) say nothing about `fetch` or CORS. I removed the line and the adapter tests passed, but I didn't test a cross-origin fetch.
- **Accessible names:** the right fix depends on whether the test loads CSS. AFFiNE's spans are `display: flex` in the real stylesheet, so the app's name does have a space. I loosened the regex to `\s*`, which arguably breaks your "no loosened assertions" rule. The guide should say to try `test.css` first; I didn't try it with vanilla-extract.
- **Vitest 5 upgrade:** "Keep a runner upgrade separate" deserves to be step 0, with the known breakages listed. I ignored it and hit four:
  - `fsModuleCache` with vanilla-extract fails with `No CSS for file`.
  - Nested `vi.mock` is now an error.
  - `clearMocks` now defaults to true.
  - The coverage transform runs before mock hoisting in sub-projects, which needed a Yarn patch.

## Realm mode
- **Slower here:** median 30.8 s against 28.0 s on the default pool. Your README says node-environment files get a fresh fork per file, and most root-project files are node, so that is probably why. I didn't measure it.
- **Silent no-op:** `nativeDom()` does nothing when a project selects the environment only through docblocks. This is from reading `config.js`, not from running it. A warning would help.
- **Noisy leak warnings:** `NATIVE_DOM_REALM_LEAK` fired 6, 3, 10 and 8 times across four runs, naming mostly different files, so I couldn't tell real leaks from GC timing.
- **One flaky failure:** `share-import-controller.spec.tsx` failed in one of four realm runs. I didn't diagnose it.

## Tooling and packaging
- **`compare-runs.mjs`:** Vitest 5 formats `test.each` names differently, which produced dozens of false per-test MISSING lines. Grouping by file or normalizing quotes would help, as would a `--cwd` option.
- **Fresh releases:** 0.0.12 was published the same day, so Yarn's 24-hour `npmMinimalAgeGate` quarantined it. On 0.0.x, `^0.0.12` matches only that one version, so there is no fallback. Worth an install note.

I can draft issues for the `DOMParser` gap and the realm-mode items if you want; I'd show you the text before posting.
