# Residual Dify failures on native-dom 0.0.15 (vs happy-dom 21.0.4)

Investigation only: nothing in native-dom or Dify was changed. Every temporary probe edit in Dify was reverted (`git status` shows only package.json, pnpm-lock.yaml, pnpm-workspace.yaml, web/vite.config.ts and the untracked web/test/t978-exp-inline-display.ts, all from before). Chromium is 159.0.8154.112 (Playwright). Repro files are in /home/user/t978/repro (Chromium scripts) and /home/user/t978/repro/vt (Vitest specs).

How to run them:

- Vitest specs: `cd /home/user/t978/repro/vt && SPEC=<x>.spec.mjs TEST_DOM=native-dom|happy-dom node_modules/.bin/vitest run --silent=false`. For realm mode, add `--config vitest.realm.config.mjs TEST_POOL=realm` (new config that is the same as vitest.config.mjs plus `realmPool()`).
- Chromium page scripts: `cd /home/user/t978/repro && node chromium-tl.cjs <x>.js`. This is a new runner that loads @testing-library/dom's UMD build (global `TestingLibraryDom`) into a blank page, evaluates the script and prints its value.

| #   | Tests                                                                                              | Category                                                         | Cause in one line                                                                                                                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | detail-page-clipboard: 4 drag tests                                                                | (b)                                                              | `fireEvent.dragX(el, { dataTransfer: plainObject })` copies the object's fields onto a real `DataTransfer` as read-only own properties. The app's `dataTransfer.effectAllowed = …` / `dropEffect = …` then throws in a handler. happy-dom's DataTransfer has writable own fields, so the assignment works there. |
| 2   | detail-page-uploads: 2 "Upload to" tests                                                           | (b)                                                              | Same as 1 (`dropEffect` assignment in the root and folder dragover handlers).                                                                                                                                                                                        |
| 3   | use-chat-layout "syncs footer width…"                                                              | (b), Vitest + happy-dom globals quirk                            | `vi.spyOn(window, 'requestAnimationFrame')` followed by `vi.useFakeTimers()`: fake timers replace the spy. On native-dom (and in Chromium) `requestAnimationFrame` is an own data property of the global. Vitest's happy-dom globals are accessors, and the spy survives there. |
| 4   | use-workflow-organize "applies layout…"                                                            | (b)                                                              | reactflow's `setViewport` runs a d3 transition, which applies on the next animation frame. happy-dom runs rAF before React act's closing macrotask. native-dom and Chromium run that task first, so the viewport is still the old one right after `await act()`.   |
| 5   | workflow-panel "clamps keyboard resizing…"                                                         | (b), documented                                                  | The `ResizeObserver` delivers its initial 0×0 observation, as in Chromium; layout is off. This overwrites the store's `workflowCanvasWidth: 1200` with 0, so the max width becomes the default 720. happy-dom never delivers.                                         |
| 6   | step-by-step-tour "moves focus to Dismiss…"                                                        | (b)                                                              | Removing the focused button fires `blur`/`focusout` in Chromium and native-dom (not in happy-dom). Base UI's dialog handles that focusout by focusing the popup, so the app's "focus Dismiss if activeElement is body" effect no longer runs its focus call.         |
| 7   | dify-builder "selects Edit for a connected canvas…"                                                | Documented native-dom deviation (frame cadence). Test has a race | `findByText` returns the transient streaming-reply node, and the finished reply replaces it before the assertion. Frames that run back to back (native-dom, about 1.3 ms apart) hit the race. happy-dom (all frames before timers) and 16 ms frames (Chromium-like, simulated) don't. Fails 3/3 alone, not flaky. |
| 8   | AvatarWithEdit "uploads the bounded crop…"                                                         | (b), documented                                                  | react-easy-crop renders its crop area (the `role="group"`) only if `img.complete` is true at mount. For the mocked `blob:avatar-preview` URL it is false in Chromium and native-dom, and true in happy-dom.                                                         |
| 9a  | share-human-input-upload, xhr-fetch (2), fake-api "XMLHttpRequest uploads" + "JSON endpoint…"      | Known FormData gap                                               | Node's `Request`/`Response` send a native-dom `FormData` as `[object FormData]` (`text/plain`). All pass under `TEST_POOL=realm`.                                                                                                                                       |
| 9b  | fake-api "accepts a form body on an upload endpoint…" + "…one of the body variants is an upload" | **(a) native-dom bug (realm mode)**                              | Under `realmPool()`, `await request.formData()` and `await response.formData()` return undici's `FormData`, which is not `instanceof` the realm's `FormData`. oRPC's `deserialize` checks `data instanceof FormData`, sees false, and the parsed body loses `file`. |
| 10  | configuration-flow: 2 model tests                                                                  | Known cause (accname inline display)                             | The trigger is unstyled inline spans `GPT-4` + `CHAT`. Chromium names it "GPT-4CHAT", as native-dom does. happy-dom's `display: ""` makes dom-accessibility-api insert a space. The rest of the file fails only because `window.happyDOM` is missing (known).                                 |

---

## 1. features/skills/__tests__/detail-page-clipboard.spec.tsx (4 tests)

Tests: 'moves the complete multi-selection into the dropped folder', 'moves the full file range selected with Shift-click', 'clears the previous multi-selection before dragging from the file-list blank area', 'expands a collapsed folder after a two-second drag hover'.

Category: (b). native-dom matches Chromium, and the test depends on happy-dom.

Cause: the fixture's `createDataTransfer()` returns a plain object, which the tests pass as `fireEvent.dragStart/dragOver(el, { dataTransfer })`. When `window.DataTransfer` exists, @testing-library/dom 10.4.2 (`dist/events.js` lines 76-97) builds `new window.DataTransfer()` and copies each field onto it with `Object.defineProperty(acc, name, { value })`. On a fresh property that makes a non-writable own property. The app then assigns:

- `features/skills/detail/files/tree-items.tsx:452`: `event.dataTransfer.effectAllowed = 'move'` (dragstart)
- `tree-items.tsx:480`: `event.dataTransfer.dropEffect = …` (dragover; it runs before `onSetDropTarget` and before the 2 s expand timer starts)

These throw `TypeError: Cannot assign to read only property`. As a result, no "Move to …" hint appears, no drop target is set, nothing is moved and the folder doesn't expand. In Chromium and native-dom, `dropEffect`/`effectAllowed` are accessors on `DataTransfer.prototype`. In happy-dom they are own writable class fields, so `defineProperty` keeps them writable.

Evidence:

```
$ SPEC=drag.spec.mjs TEST_DOM=native-dom …   (repro/vt/drag.spec.mjs)
{"startErr":"TypeError: Cannot assign to read only property 'effectAllowed' of object '#<DataTransfer>'", …,"overErr":"TypeError: Cannot assign to read only property 'dropEffect' of object '#<DataTransfer>'", …,"freshOwnDropEffect":"none (prototype accessor)"}
$ SPEC=drag.spec.mjs TEST_DOM=happy-dom …
{"startTypes":["x/y"],"isDT":true,"effectAllowed":"move", …,"dropEffect":"move", …,"freshOwnDropEffect":{"writable":true}}
$ node chromium-tl.cjs drag-chromium.js
chromium 159.0.8154.112 {"fireStartErr":"TypeError: Failed to construct 'DragEvent': Failed to read the 'dataTransfer' property from 'DragEventInit': Failed to convert value to 'DataTransfer'.", "fireOverErr": (same), …,
  "ownDropEffectWritable":false,"protoDropEffectIsAccessor":true,"manualAssign":"TypeError: Cannot assign to read only property 'dropEffect' of object '#<DataTransfer>'"}
```

In Chromium the test fails even earlier: `new DragEvent(type, { dataTransfer: plainObject })` throws, so `fireEvent` itself throws. Doing testing-library's copy by hand on a real `DragEvent` throws the same read-only TypeError as native-dom.

Confirmation in Dify (temporary edit, reverted): adding `beforeEach(() => { window.DataTransfer = undefined })` makes testing-library attach the plain, writable object. The clipboard file then gives `Tests 19 passed (19)` on native-dom, against `4 failed | 15 passed` unpatched.

Side note (not the cause): native-dom's `new DragEvent('dragover', { dataTransfer: {} })` doesn't throw, while Chromium throws a TypeError. That is a small WebIDL-conversion leniency in native-dom's DragEvent constructor (`ctorPlain: "ok"` in drag.spec.mjs).

Repro: /home/user/t978/repro/vt/drag.spec.mjs, /home/user/t978/repro/drag-chromium.js

## 2. features/skills/__tests__/detail-page-uploads.spec.tsx (2 tests)

Tests: 'uploads externally dragged files to the highlighted folder', 'uploads externally dragged files to the root file list'.

Category: (b). Same cause as item 1. The root list's `handleRootDragOver` (`features/skills/detail/files/tree.tsx:1076`) and the folder's dragover handler (`tree-items.tsx:480`) assign `event.dataTransfer.dropEffect` before setting the drop target, so "Upload to …" never renders.

Evidence: unpatched native-dom gives `2 failed | 5 passed (7)`. With the same `window.DataTransfer = undefined` probe it gives `7 passed (7)`. The edit was reverted.

## 3. app/components/base/chat/chat/__tests__/use-chat-layout.spec.tsx

Test: 'syncs footer width only when container width or sidebarCollapseState changes' (`expected [] to deeply equal ['720px']`). It fails alone too.

Category: (b). This is an artifact of how Vitest's happy-dom environment installs globals, not a DOM behavior difference.

Cause: `beforeEach` spies `vi.spyOn(window, 'requestAnimationFrame').mockImplementation(push to rafQueue)`, then this test calls `vi.useFakeTimers()`. Vitest 5 fakes every present timer by default, `requestAnimationFrame` included. Fake timers then assign their own `requestAnimationFrame` over the spy, so the hook's frame never reaches `rafQueue`, and `flushRaf()` does nothing.

- native-dom: `requestAnimationFrame` is an own writable data property of the global, as on Chromium's `window`, so fake timers replace the spy.
- happy-dom: Vitest's `populateGlobal` installs a get/set accessor. The spy and the fake-timer assignment go through it, and the spy is what the getter keeps returning.

Evidence:

```
$ SPEC=raf-fake3.spec.mjs TEST_DOM=native-dom …   (repro/vt/raf-fake3.spec.mjs)
{"before":{"value":"fn","writable":true,…},"afterSpy":{"value":"mock",…},"afterFake":{"value":"fn",…},"getterValueIsMock":false}
$ SPEC=raf-fake3.spec.mjs TEST_DOM=happy-dom …
{"before":{"get":"fn","set":"fn",…},"afterSpy":{"get":"fn","set":"fn",…},"afterFake":{"get":"fn","set":"fn",…},"getterValueIsMock":true}
$ SPEC=raf-fake.spec.mjs …   native-dom: {"fakeTimersReplacedSpy":true,"spyQueued":0}   happy-dom: {"fakeTimersReplacedSpy":false,"spyQueued":1}
$ node chromium-tl.cjs raf-desc-chromium.js
chromium 159.0.8154.112 {"windowIsGlobal":true,"own":true,"kind":"data","writable":true,"configurable":true}
```

Without the spy, fake timers fake rAF in both environments (raf-fake2.spec.mjs: `rafReplacedByFakeTimers: true` for both).

Confirmation in Dify (temporary, reverted): changing the test's `vi.useFakeTimers()` to `vi.useFakeTimers({ toFake: ['setTimeout','clearTimeout','setInterval','clearInterval','Date'] })` gives `3 passed (3)` on native-dom.

Repro: /home/user/t978/repro/vt/raf-fake.spec.mjs, raf-fake2.spec.mjs, raf-fake3.spec.mjs, raf-spy.spec.mjs, /home/user/t978/repro/raf-desc-chromium.js

## 4. app/components/workflow/hooks/__tests__/use-workflow-organize.spec.tsx

Test: 'applies layout and container bounds to the canvas and records the resulting graph' (`expected {x:40,y:60,zoom:1.2} to equal {x:0,y:0,zoom:0.7}`).

Category: (b).

Cause: `useWorkflowOrganize` calls `reactflow.setViewport({x:0,y:0,zoom:0.7})`. In @reactflow/core 11.11.4 (`dist/esm/index.mjs:1596`) that is `d3Zoom.transform(getD3Transition(d3Selection, duration), …)`, which is always a d3 transition, even with duration 0. The transition applies inside a d3-timer wake, which runs on `requestAnimationFrame`. The test reads `getViewport()` synchronously after `await act(async () => handleLayout())`. React's async `act` resolves after one macrotask (setImmediate in Node, a MessageChannel task in browsers):

- happy-dom runs rAF callbacks on its setImmediate queue, ahead of React's task, so the viewport has already moved.
- native-dom runs the frame after that task. So does Chromium: a posted task runs before the next frame.

Evidence:

```
$ SPEC=raf-order.spec.mjs TEST_DOM=native-dom …   (repro/vt/raf-order.spec.mjs; includes a real ReactFlow)
{"order":["setImmediate","act resolved","raf1","setTimeout0","raf2"]}
{"afterAct":{"x":40,"y":60,"zoom":1.2},"after50ms":{"x":0,"y":0,"zoom":0.7}}
$ … TEST_DOM=happy-dom …
{"order":["raf1","setImmediate","act resolved","setTimeout0","raf2"]}
{"afterAct":{"x":0,"y":0,"zoom":0.7},"after50ms":{"x":0,"y":0,"zoom":0.7}}
$ node chromium-tl.cjs raf-order-chromium.js   (40 trials at different points in the frame)
chromium 159.0.8154.112 {"message>timeout0>raf":3,"message>raf>timeout0":37}   # the MessageChannel task runs before rAF 40/40
```

Confirmation in Dify (temporary, reverted): wrapping the assertion in `await waitFor(() => expect(getViewport()).toEqual({x:0,y:0,zoom:0.7}))` gives `2 passed (2)` on native-dom.

Repro: /home/user/t978/repro/vt/raf-order.spec.mjs, /home/user/t978/repro/raf-order-chromium.js

## 5. app/components/workflow/nodes/_base/components/workflow-panel/__tests__/index.spec.tsx

Test: 'clamps keyboard resizing to the available width and preserves unrelated keys' (`aria-valuenow` expected 600, received 720). It fails alone too.

Category: (b). This is documented: docs/migration.md "ResizeObserver and IntersectionObserver deliver" and docs/compatibility.md "Observers". Layout is off by default.

Cause: `renderPanel` seeds the store with `workflowCanvasWidth: 1200, otherPanelWidth: 200`, so the max width is 1200 − 200 − 400 = 600. The real `Workflow` component (`app/components/workflow/index.tsx:197-203`) observes its container with a `ResizeObserver` and writes `borderBoxSize[0].inlineSize` to the store in a frame. native-dom delivers the initial observation, as Chromium does. With layout off the size is 0, so `workflowCanvasWidth` becomes 0 and `getMaxNodePanelWidth` falls back to `DEFAULT_MAX_NODE_PANEL_WIDTH = 720`. happy-dom 21 never delivers. In Chromium the observation would carry the container's real width, not the seeded 1200, so the test only works where the observer is silent.

Evidence:

```
$ SPEC=ro.spec.mjs …   native-dom: {"observations":[0]}   happy-dom: {"observations":[]}
$ node chromium-tl.cjs ro-chromium.js
chromium 159.0.8154.112 {"innerWidth":1280,"observations":{"zeroWidthBox":[0],"displayNone":[0],"blockInBody":[1264]}}
```

Confirmation in Dify (temporary, reverted): `beforeEach(() => { globalThis.ResizeObserver = class { observe(){} unobserve(){} disconnect(){} } })` before the test gives `1 passed`. Unpatched gives `1 failed`.

Repro: /home/user/t978/repro/vt/ro.spec.mjs, /home/user/t978/repro/ro-chromium.js

## 6. app/components/step-by-step-tour/__tests__/mount.spec.tsx

Test: 'moves focus to Dismiss when completion removes the focused checklist control' (toHaveFocus). It fails alone (native-dom `1 failed`, happy-dom `1 passed`).

(The other mount.spec failures in the full run, the coachmark tests that look for `dialog` named "N of M …", were not in scope and weren't looked at.)

Category: (b).

Cause: the focused "Minimize tour" button is removed in the same commit that renders the completion prompt. `TourCompletionPrompt` (`app/components/step-by-step-tour/checklist.tsx:245-251`) focuses Dismiss in a passive effect only `if (activeElement === body)`. Chromium and native-dom fire `blur` and `focusout` synchronously when a focused element is removed. Base UI's `FloatingFocusManager.handleFocusOutside` (`@base-ui/react/utils/popups/focus/FloatingFocusManager.js:267-310`) catches that focusout. In a microtask it sees the target gone and `activeElement === body`, and it focuses the dialog popup. By the time React's passive effect runs, `activeElement` is the dialog, so Dismiss isn't focused. happy-dom fires no focusout on removal, so focus stays on body and the effect moves it to Dismiss.

Evidence (Dify trace through a temporary focusin/focusout + MutationObserver log, reverted):

```
native-dom: focusout BUTTON[Minimize tour] -> active BODY / mut active=BODY minimizeConnected=false / focusin DIV[role=dialog] -> active DIV[role=dialog]
happy-dom:  focusin BUTTON"Dismiss" -> active BUTTON"Dismiss" / mut active=BUTTON"Dismiss" minimizeConnected=false
```

Primitive check:

```
$ node chromium-tl.cjs focus-removal-chromium.js
chromium 159.0.8154.112 ["blur sync relatedTarget=null active=BODY connected=true","focusout sync relatedTarget=null active=BODY connected=true","after remove active=BODY","microtask"]
$ SPEC=focus-removal.spec.mjs TEST_DOM=native-dom …   (identical to Chromium)
$ SPEC=focus-removal.spec.mjs TEST_DOM=happy-dom …    ["after remove active=BODY","microtask"]
```

Repro: /home/user/t978/repro/vt/focus-removal.spec.mjs, /home/user/t978/repro/focus-removal-chromium.js

## 7. features/dify-builder/__tests__/flows.spec.tsx

Test: 'selects Edit for a connected canvas and sends the opening goal' (`expect(await screen.findByText('Edit impact analysis is ready.')).toBeInTheDocument()`: "element could not be found in the document").

Category: none of (a)-(d) exactly. This is native-dom's **documented frame-cadence deviation** (docs/design/stylo-servo-gaps.md "Animation frames": callbacks run on the next macrotask, about 1.7 ms apart; 16.7 ms frames were tried and rejected). It exposes a latent race in the test. Not flaky: it failed 3/3 alone and in the full file, and happy-dom passes 26/26.

Cause: the streamed reply is first rendered in a transient "running" `<article>`. When the turn finishes, a final `<article>` with an equal text node replaces it. The reveal is driven by `requestAnimationFrame` (`features/dify-builder/session/streaming-text.ts`, `use-streaming-turn-buffer.ts`). Trace (temporary waitFor/MutationObserver logging, reverted):

```
native-dom: 66.5 new match #0 / 66.6 click resolved / 67.5 check -> #0 / 75.7 new match #1 / 75.7 match #0 removed / 76.1 waitFor resolved to #0; isConnected=false
happy-dom:  72.6 new match #0 / 81.6 new match #1 / 81.6 match #0 removed / 81.7 click resolved / 82.4 check -> #1 / 85.4 waitFor resolved to #1; isConnected=true
```

- happy-dom runs every pending animation frame before any timer, so the whole stream finishes before `user.click`'s `setTimeout(0)` resolves, and `findByText` only ever sees the final node.
- native-dom runs a timer between frames, as Chromium does, so `user.click` resolves mid-stream. `findByText` matches the transient node, and its React `asyncWrapper` drain (`setTimeout(0)`) lets the next frames finish the stream and replace it, so a detached node is returned.

Frame vs timer ordering:

```
$ SPEC=raf-chain.spec.mjs …   native-dom: ["raf1@1.6","timeout0@1.7","raf2@2.9","raf3@4.3",…]   happy-dom: ["raf1@0.5",…,"raf6@0.8","timeout0@2.0"]
$ node chromium-tl.cjs raf-chain-chromium.js
chromium 159.0.8154.112 ["raf1@0.1","timeout0@0.3","raf2@5.1","raf3@17.3","raf4@33.9",…]
```

Native-dom's order matches Chromium's, but its frames are much closer together. Simulated Chromium cadence in Dify (temporary edit in the test, reverted): with `window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 16)`, the test passed 3/3 on native-dom. So with 60 Hz frames the transient node most likely survives the 0 ms drain and the test would pass in Chromium, though that couldn't be run directly. The test is fragile everywhere: `findByText` can return a node that is about to be replaced. Waiting for the final state (`await waitFor(() => expect(screen.getByText(…)).toBeInTheDocument())`) would make it robust.

Repro of the race mechanics: /home/user/t978/repro/vt/findbytext-race.spec.mjs (returns the replaced node in both native-dom and happy-dom when the replacement lands in the drain), raf-chain.spec.mjs, /home/user/t978/repro/raf-chain-chromium.js. MutationObserver timing is identical in all three (mo-timing.spec.mjs, mo-timing-chromium.js, mo-document.spec.mjs) and is not the cause.

## 8. app/account/account-page/__tests__/AvatarWithEdit.spec.tsx

Test: 'uploads the bounded crop for a static avatar' (`Unable to find role="group" name /iconPicker\.crop/i`).

Category: (b). Documented: docs/design/image-loading.md says a `blob:` URL that the host's registry doesn't have (a mocked `URL.createObjectURL`) stays inert outside browser mode.

Cause: the test mocks `URL.createObjectURL` to return `'blob:avatar-preview'`. `ImageIconInput` renders react-easy-crop's `Cropper`, whose `cropperProps` (`role="group"`, `aria-label`) go on the crop-area div. That div renders only once `state.cropSize` is set, which happens in `onMediaLoad`. `componentDidMount` calls `onMediaLoad` only `if (this.imageRef.current.complete)` (react-easy-crop `index.module.mjs:637`). The test looks for the group *before* it fires `load` by hand.

- happy-dom reports `complete === true` for the unloaded image.
- Chromium reports false at insertion (then fires `error`, `complete` becomes true).
- native-dom reports false and stays inert.

Evidence:

```
$ SPEC=img-complete.spec.mjs …
native-dom: ["after src set (detached) complete=false","after insert complete=false","after 200ms complete=false"]
happy-dom:  ["after src set (detached) complete=true","after insert complete=true","after 200ms complete=true"]
$ node chromium-tl.cjs img-complete-chromium.js
chromium 159.0.8154.112 ["after src set (detached) complete=false","after insert complete=false",…,"error complete=true",…]
```

In Chromium the test would fail too: no group at mount, then the `error` event runs `handleImageError` and removes the cropper. The native-dom failure DOM shows the cropper container and `<img>`, but no crop area.

Repro: /home/user/t978/repro/vt/img-complete.spec.mjs, /home/user/t978/repro/img-complete-chromium.js

## 9. FormData tests

Commands: `TEST_DOM=native-dom ../node_modules/.bin/vp test run --project unit <file>` (threads), the same with `TEST_POOL=realm`, and `TEST_DOM=happy-dom`.

| File                                            | threads                                                                                                                                            | realm                                                                                                     | happy-dom    |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------ |
| service/__tests__/share-human-input-upload.spec.ts | 1 failed / 9                                                                                                                                       | 9 passed                                                                                                  | 9 passed     |
| service/__tests__/xhr-fetch.spec.ts             | 2 failed / 8 ('sends the serialized request…': `text/plain;charset=UTF-8`; 'sends the body when the browser has no Request.body…': `[object FormData]`) | 8 passed                                                                                                  | 8 passed     |
| test/__tests__/fake-api.spec.ts                 | 4 failed / 50                                                                                                                                      | **2 failed** / 50 ('accepts a form body on an upload endpoint…', 'accepts a form body when one of the body variants is an upload') | 50 passed    |

### 9a. Known gap (fixed by realm): share-human-input-upload, xhr-fetch (2), fake-api 'answers XMLHttpRequest uploads with the uploaded form data' and 'fails the test when a form body is sent to a JSON endpoint…'

These match the documented gap (docs/compatibility.md "Known gaps", docs/design/environments.md "One FormData"). The share upload's swallowed error under threads is `SyntaxError: Unexpected token 'o', "[object FormData]" is not valid JSON` from undici's `parseJSONFromBytes` (captured with a temporary log in the test, reverted). The fake-api XHR test throws `Content-Type was not one of "multipart/form-data"…`. All of these pass under `TEST_POOL=realm`.

### 9b. (a) native-dom bug: `Request#formData()` / `Response#formData()` return a FormData that isn't the realm's `FormData` (realm mode)

Tests: fake-api 'accepts a form body on an upload endpoint, whose body has a file field' and 'accepts a form body when one of the body variants is an upload'. They fail under threads from the known gap, and they still fail under `realmPool()`.

Cause: under realm, the body is sent correctly as `multipart/form-data`. But `await request.formData()` (undici's, which native-dom keeps as `Request`) returns an undici `FormData` created by Node's constructor. Per docs/design/environments.md "One FormData", the window's `FormData.prototype` is linked *under* Node's, so a window FormData is `instanceof` Node's `FormData` but not the other way round. oRPC's server codec (`@orpc/openapi-client/dist/shared/openapi-client.DgkI_tTF.mjs:281`: `if (data instanceof URLSearchParams || data instanceof FormData) return bracketNotation.deserialize(...)`) therefore treats the parsed form as a plain object. The deserialized body has no `file`, and the zod check `z.custom((v) => v instanceof Blob || v instanceof File)` gets `undefined`. A temporary log in `packages/contracts/generated/api/console/files/zod.gen.ts` (reverted) showed the value is `[object Undefined]`. The fake API answers 400 `Input validation failed` at `["body","file"]`.

The File entries themselves are fine: `parsed.get('file') instanceof File` and `instanceof Blob` are true in the realm.

Minimal repro without Dify (repro/vt/formdata-parse.spec.mjs):

```
$ SPEC=formdata-parse.spec.mjs TEST_POOL=realm TEST_DOM=native-dom node_modules/.bin/vitest run --config vitest.realm.config.mjs --silent=false
{"contentType":"multipart/form-data; boundary=","requestFormDataIsFormData":false,"entryIsFile":true,"entryIsBlob":true,"responseFormDataIsFormData":false}
$ … TEST_POOL=threads TEST_DOM=native-dom …   (known gap)
{"contentType":"text/plain;charset=UTF-8","error":"TypeError: Content-Type was not one of \"multipart/form-data\" or \"application/x-www-form-urlencoded\"."}
$ … TEST_POOL=threads TEST_DOM=happy-dom …
{"contentType":"multipart/form-data; boundary=","requestFormDataIsFormData":true,"entryIsFile":true,"entryIsBlob":true,"responseFormDataIsFormData":true}
$ node chromium-tl.cjs formdata-parse-chromium.js
chromium 159.0.8154.112 {"contentType":"multipart/form-data; boundary=","requestFormDataIsFormData":true,"responseFormDataIsFormData":true,"entryIsFile":true,"entryIsBlob":true,"name":"report.pdf"}
```

Likely area: packages/runtime `platform/form-data.ts` (`linkHostFormData`, the "One FormData" link). The link only makes window FormData objects acceptable to undici. The FormData that undici's body mixin creates for `Request/Response.prototype.formData()` keeps Node's prototype. The window's `FormData[Symbol.hasInstance]` (or the result of `formData()`, by wrapping or re-prototyping the returned object) needs to accept it too. Plausibly the same applies under Vitest's VM pools and Jest, which use the same link; not checked.

Repro: /home/user/t978/repro/vt/formdata-parse.spec.mjs, /home/user/t978/repro/vt/vitest.realm.config.mjs, /home/user/t978/repro/formdata-parse-chromium.js

## 10. app/components/app/configuration/__tests__/configuration-flow.spec.tsx (2 tests)

Tests: 'selects another model and publishes only parameters supported by that model', 'publishes the selected comparison model and restores its parameters as the published snapshot'.

Category: known cause (dom-accessibility-api / inline display). native-dom matches Chromium.

Isolation: web/test/viewport.ts was temporarily replaced with `window.resizeTo(width, window.innerHeight)`, then restored from /home/user/t978/viewport.orig.ts (`git diff test/viewport.ts` is empty). Without that change, the file's 20+ failures cascade from `window.happyDOM` being absent (known): `resetViewportWidth()` throws in `afterEach`, which leaves pages mounted ("Found multiple elements…"). With it, native-dom gives `2 failed | 21 passed (23)`, the two tests above, each also failing alone.

Cause: the model trigger is a `<button>` of unstyled inline spans: `<span class="truncate" title="GPT-4">GPT-4</span><span class="flex …"><span class="inline-flex …">CHAT</span>…`. No style sheet is loaded (`document.styleSheets.length === 0`), and the computed `display` of each span is `inline`. dom-accessibility-api names it "GPT-4CHAT", so `getByRole('button', { name: /^GPT-4 CHAT$/ })` (and `/^GPT-4.1 CHAT$/`) finds nothing. Chromium gives the same name for that markup without CSS:

```
$ node /home/user/t978/repro/accname-model-trigger.cjs
159.0.8154.112 "- button \"GPT-4CHAT\""
```

Confirmation: with the patched viewport plus the existing diagnostic `TEST_EXP_SETUP=./test/t978-exp-inline-display.ts`, which reports `display: inline` as `""` like happy-dom, native-dom gives `23 passed (23)`.

Repro: /home/user/t978/repro/accname-model-trigger.cjs
