# t812: run #25 real-world failures

monitor-native-dom benchmark run #25 (native-dom 4f3047e0) failed in element-web part 1 and mattermost parts 1 and 2, where run #23 (674dc5dc) passed. All three are one cause, and native-dom now matches Chromium. There is no native-dom regression to fix.

## Cause

6ef1705a (`fix(runtime): reject a MessageEvent source or port of the wrong type`) makes `new MessageEvent("message", { source })` throw a TypeError when `source` isn't a window or a MessagePort. Each failing test passes a plain object as a mock window:

- element-web `PdfViewer.test.tsx`: `receive()` (line 68) builds `new MessageEvent("message", { data, source, origin })` with the fake iframe's window, `{ postMessage: vi.fn(), ... }`. Every test that calls `ready()` or `receive()` fails: 26 of 29.
- mattermost `browser_popouts.test.ts` and `use_browser_popout.test.ts`: mock popouts and openers such as `{ closed: false, ... } as unknown as Window` (11 tests).
- mattermost `isolated_frame_firewall.test.ts`: the "closed source" case posts `{ closed: true, parent: null } as unknown as Window` (1 test).

3467229b (pushState SecurityError) isn't involved: "_navigate channel > should handle _navigate message and push to history" fails at the MessageEvent constructor, before it reaches pushState.

## Evidence

Measured with native-dom 6f277b5 (main), release binding (19,258,824 bytes), installed with `bench:real:install`. The suites were at their pins (element-web 2673d3f7, mattermost 6ef31b4b).

- `bench:real:raw --suite=mattermost --dom=native-dom --runner-arg=src/utils/popouts --runner-arg=src/utils/isolated_frame_firewall`: 12 unexpected failures (11 popouts and the firewall test). Each fails with `TypeError: Failed to construct 'MessageEvent': Failed to read the 'source' property from 'MessageEventInit': Failed to convert value to 'EventTarget'.`, thrown at `event-types.ts:351` (`messageSource`).
- `bench:real:raw --suite=element-web --dom=native-dom --runner-arg=src/components/views/right_panel/PdfViewer.test.tsx`: 26 unexpected failures with the same TypeError, thrown from the test's `receive` helper (`PdfViewer.test.tsx:68`).
- Chromium 158.0.8127.88 (Playwright, `chromium-message-event-source.cjs`) throws the same TypeError, word for word, for `{ closed: true, parent: null }` and `{ postMessage() {}, closed: false }` as `source`. It accepts `window`, `null` and an iframe's `contentWindow`.
- With the 38 tests in `proposed-known-failures.json` skipped (`--skip-tests`), both runs exit 0: mattermost passes 37 of 51 in those files and element-web passes 3 of 29 in PdfViewer.test.tsx. The other skipped tests are existing known failures.

## Proposed known failures

`proposed-known-failures.json` holds one group per suite, for `benchmarks/realworld-known-failures/{element-web,mattermost}.json` in monitor-native-dom. Each failure throws in the test itself and depends on no earlier test, so `runInPlace` isn't needed. These entries haven't been pushed to monitor-native-dom.
