# Environments and the test global

A test reads the DOM through globals: `document`, `window`, `Element`, `setTimeout`. A browser makes those the window's own, in one realm per page. A test environment has a global it doesn't own: Vitest's is Node's global, Jest's is a vm context's, and `@native-dom/runtime/register` uses Node's. This page describes how the environments put a native-dom window behind that global and what they change for tests. Code: `packages/runtime/src/register-globals.ts` (shared by every environment), `packages/vitest/src/node/environment.ts` and `packages/jest-environment/src/index.ts`.

## Default document

The Vitest and Jest environments start every test with a `<!DOCTYPE html>` document, so `document.compatMode` is `"CSS1Compat"` and `document.doctype` is an `html` doctype, as on the app pages tests stand in for and as in Vitest's jsdom environment. A `new Window()` given no markup, or markup without a doctype, is in quirks mode (`"BackCompat"`), as Chromium puts a page without a doctype. Documents created by script (`createHTMLDocument()`, `createDocument()`, `new Document()`) are in no-quirks mode.

Quirks mode applies only in part. As in Chromium, class and ID selectors match case-insensitively (style rules, `querySelector()`, `matches()`, `closest()`, `getElementsByClassName()`), and a `style` attribute accepts unitless lengths and hex colors without `#`. Not applied: those parsing quirks in style sheets and in CSSOM setters (`element.style.width = "100"`), Chromium's quirks UA rules, and layout quirks (such as `body` filling the viewport's height).

## Focus in Vitest browser mode

The tester starts unfocused, like Vitest's iframe in Chromium. Click and keyboard commands call `window.focus()` first when no control in the tester has focus (`browser/commands.ts`). Hovering a control leaves focus unchanged. Calling `window.focus()` blurs a focused parent input and makes the iframe the parent's active element without firing a focus event on the iframe. The pointer stays in place. Plain DOM environments start in a focused top-level window.

Reading `parent`, `top` or `frameElement` first creates a same-origin parent and attaches the existing tester to an iframe. If the tester already has focus, the parent reflects it without replaying events. The tester and ordinary frames use the same focus steps. The global and backing window share listeners so a focus event targets the public `window`. Reset and teardown disconnect the frame and close the parent and its timers. The parent supplies no runner UI, cross-origin isolation or viewport scaling.

## Dynamically inserted scripts

The Vitest browser plugin runs inline classic scripts created by the test document with `document.createElement("script")`. A script runs synchronously once on connection, with the test worker's Node privileges. Only insert trusted code. Plain DOM environments leave scripts inert by default, even with layout enabled. Unlike happy-dom, which runs scripts only with its `enableJavaScriptEvaluation` setting, the browser plugin needs no flag.

The native insertion walk collects scripts with other elements that need post-connection steps. Moving a script parsed by `innerHTML` into the document leaves it inert. External scripts and modules don't execute. Once an external script or a nonempty module connects, removing its attributes and reinserting it can't turn it into a classic script. A data block can become executable if its type changes before reinsertion.

The runtime reports exceptions to the window and restores `document.currentScript` after nested insertions. A script in a shadow tree sees a null current script. The evaluator uses indirect `eval`, so top-level `let` and `const` bindings don't persist across scripts as they do in Chromium.

## Timer handles

`setTimeout()` and `setInterval()` return Node's `Timeout` objects, not the integer ids Chromium returns. Test environments make the window's timers the globals, and Node code in a test process calls `.unref()`, `.ref()` or `.refresh()` on what they return: Node's bundled undici (behind `fetch()`), undici from npm, database clients, `ws`. Vitest's jsdom and happy-dom environments leave Node's timers in place, so suites moving from them expect `Timeout` objects. Integer ids would also need a timer-free undici Agent behind the window's `fetch()`, which drops undici's connect, headers and body timeouts, kept-alive connections and HTTP/2. Integer ids broke real suites with undici's `this.timeout.unref is not a function` (f7e3407). The window still tracks a `Timeout` it returns and clears it on close.

Integer ids are an internal mode that only browser mode selects, since browser-mode tests are written against a browser. There the window's `fetch()` uses the timer-free Agent (`window-options.ts`). There is no user option for it.

Callbacks of undici's own timers (Node's bundled copy and npm's) still get a Node `Timeout` the window doesn't track. A closed window skips the callbacks of its timers, which would stop undici's shared timer tick for every later window in the worker, and happy-dom's `whenAsyncComplete()` would wait for undici's keep-alive timers.

## Window named properties

A test environment's global is not the window, so it gets the window's named properties from a named properties object put between the global and its prototype. The object has an accessor for each name an element of the document has had as an id or exposed name, and for each frame index, added when the document first sees the name. The accessor looks the name up in the tree when it is read. It finds the window of the first frame with that name, otherwise the elements with that id or with that name on an HTML embed, form, img or object element, in tree order, outside shadow trees, as Chromium does. Bare identifiers then follow insertion by any path, removal and renaming.

Inserting an element adds its id or name to a set, and a name new to the document also adds an accessor. When the last element with a name goes (it leaves the tree, or its id or name changes or is removed), the accessor goes too, so `"name" in window` is false again, as in Chromium. Once the document has a name, native-core records the names connected elements lose (`document/window_names.rs`) and raises a flag in a one-word buffer. The runtime reads the flag after each mutation (a typed-array read when nothing was lost) and then looks each recorded name up.

The object isn't a Proxy, which could answer `in` without that. V8 doesn't call a `has` trap in the global's prototype chain for an assignment to an undeclared name, so with a Proxy there strict code creates a global instead of throwing a ReferenceError. The global's own properties shadow named ones. The `Window` object itself gets an own accessor per name, dropped the same way, which costs about 300 B per name while it has an element. The accessor pairs are shared by every window through a process-wide cache of 1024 names, cleared when full, so generated ids (`useId`, uuid labels) don't keep a pair each for the life of a worker. A named properties object in the `Window`'s own prototype chain would drop the per-name accessor, but both places for it cost. Above `Window.prototype`, which every window shares, a proxy's `has` trap gets no receiver, so `"name" in window` can't find the window. Below it, every read of a `Window.prototype` member (`getComputedStyle`) goes through the proxy.

## Unforgeable location

The runtime's `Window` has `window`, `document`, `location` and `top` as own, non-configurable accessors (WebIDL `[LegacyUnforgeable]`), each document has its own `location`, and each `Location` has its own members, `valueOf` and `@@toPrimitive`. Assigning `location` navigates (`[PutForwards=href]`). Tests that redefine, delete or `vi.stubGlobal` the location fail, as they do in Chromium. A replaced `location` also broke later files that shared the global (4683989).

- **Vitest and `register()`.** The global is Node's, so only `location` is non-configurable. Suites delete or stub `window` and `document` to run code as it runs on a server (`vi.stubGlobal("window", undefined)`, `delete globalThis.document`), which no browser can do, so those two stay replaceable there. Teardown and `unregister()` can't remove a non-configurable property, so the global keeps the accessor, reading `undefined`, and a later setup on the same global points it at its own window. The Vitest environment uses `register()`'s accessor and state, looked up as an own property only, so the two can take turns on one global.
- **Jest.** The Jest global is the window, so `window`, `document`, `location` and `top` are all non-configurable, as on Chromium's window and on jest-environment-jsdom's (699bd4b). The server-imitation reason doesn't apply, because a Jest suite that imitates a server switches to `@jest-environment node`, and jsdom never allowed deleting them. `self`, `parent` and `frames` stay configurable (`[Replaceable]`). Jest makes a new global per test file, so teardown leaves them as they are.

On Vitest's global, a listener added with `window.addEventListener` sees the runtime's `Window` as `event.target`, `event.currentTarget` and `this`, not `window`, since the window's methods are bound to the `Window`. In Chromium all three are `window`. Jest's environment behaves the same way. Making the global the event target would change what existing suites see.

## Same-document history

Chromium checks a traversal against the active entry's bounds before applying its delta to any pending destination. A synchronous `pushState()` starts a new sequence of requests. An earlier `back()` can still reach its destination and report the length from when it was requested. The entries are kept separate from that visible length, so a later `forward()` can reveal the pushed entry again.

Traversal and `hashchange` run in separate window tasks. Closing the window cancels both. Resetting a reused window keeps timers alive, so it invalidates the old history and any queued fragment events, including a `hashchange` still pending after `popstate`. Both events are fired from those tasks with a microtask checkpoint after each listener (`fireLocationEvent` in `platform/platform.ts`, `dispatchFromTask` in `events/event.ts`), as browsers run one when a callback returns to an empty stack: vue-router's `popstate` listener starts its navigation guards in a microtask, and Vuetify's dialogs listen after it and expect the guard to have started. A `dispatchEvent()` call from script runs no checkpoint between listeners, and neither does a task on a fake clock, which runs inside the test's call that advances it. The environments' windows keep their own timers, so their traversals always get the checkpoints.

## Location and History

`Location` is a Proxy, the only way to give an object the HTML Standard's own [[SetPrototypeOf]] and [[PreventExtensions]]: `Object.setPrototypeOf(location, x)` and `Object.preventExtensions(location)` throw, as in Chromium, and a prototype chain through `location` passes the cycle check. Its private fields sit on the Proxy (`LocationImpl` in `platform/platform.ts`), and a read through it costs about 30 ns more than a plain getter (Node 22, 1e7 reads of `href`: 302 ms against 9 ms), so `document.URL` and the runtime read the URL with `locationHref`.

The rest follows Chromium 158 (Playwright's build), checked against it:

- A fragment navigation pushes a history entry with null state, and `location.replace()` replaces the current one. A fragment the URL already has changes neither the entry nor its state, where the HTML Standard would replace the entry.
- A removed iframe's window keeps its `Location` and `History`. `Location`'s setters and methods do nothing, and its getters still read the document's URL. Every `History` member throws `SecurityError`. `Window._isDetached()` walks the iframes that own the frame (`_frameOwner`).
- An `about:blank` or `srcdoc` frame's `window.origin` is its parent's (unless the `sandbox` attribute leaves out `allow-same-origin`, whose tokens match case-insensitively), while `location.origin` stays `"null"`. A frame at a `URL.createObjectURL` URL gets its parent's origin too: Chromium's `blob:` document has the origin of the document that created the URL, and Node's `blob:nodedata:` URLs record none. `pushState()` checks a URL against the window's origin.
- An iframe with a `srcdoc` attribute is at `about:srcdoc`, even with `src`. In an iframe's initial `about:blank` document, fragment navigations and `pushState()` replace the session history entry until the frame navigates elsewhere or `document.open()` runs, as in Chromium 158.
- `pushState()` and `replaceState()` have no rate limit. Blink's `NavigationRateLimiter` allows 200 per 10 s, but Playwright 1.66 launches Chromium with `--disable-ipc-flooding-protection`, which turns it off, so Vitest's browser mode has none.
- `document.domain`'s setter checks the new domain as Chromium does, with its messages, and the getter returns the relaxed domain. Without a public suffix list, only a single-label domain counts as a top-level domain.

## Window members on the global

A window's operations (`setTimeout`, `matchMedia`, `requestIdleCallback`, ...) are its own configurable properties, as WebIDL's `[Global]` and Chromium have them, so `delete window.requestIdleCallback` removes one. `EventTarget`'s methods stay on `EventTarget.prototype`. Every window defines its operations and its other own accessors (`scrollX`, `origin`, the bar props, ...) from one shared descriptor map. The same functions keep windows on one hidden class, and accessor pairs live in that class, so they cost a window no bytes.

The Vitest environment installs globals itself, with the keys and accessors of Vitest's `populateGlobal`, without touching Node's lazy globals (`Headers`, `Request`, the web streams and others load a module on first read; see [Per-window setup](performance.md#per-window-setup)). The window's ECMAScript built-ins and the host classes it shares (`Math`, `Promise`, `Map`) stay the global's own data properties rather than forwarding accessors. Every other accessor except `document`'s goes on the global without its getter running: reading them ran `pageXOffset` (a scroll read) and `length` (an iframe query) in every file, and cutting that took the measurement screen's `env-setup` retained bytes per file down 21% (126f186). Only a function value is captured and bound, and the window's accessors that return functions are all classes, which setup skips.

`register()` installs the rest of the window's own and inherited members after its fixed list, as `@native-dom/jest-environment` does: operations bound to the window, interfaces as themselves, other members forwarded to it. Node's own globals that the window doesn't replace (`fetch`, `URL`, `console`) stay. `register()` saves the Node lazy globals it replaces (`Event`, `Headers`, ...) by reading them, which loads undici once per process (about 14 ms and 4 MB). The Vitest environment's call-site guard isn't worth it for a runner without per-file setup. `unregister()` doesn't close the window, so the caller closes it to stop its timers.

`Window` has `reportError()`, but the Vitest environment doesn't install it as a global, so `window.reportError` is absent there too. Vitest's jsdom environment doesn't have it either, and React's default error reporting and VueUse's `useAsyncState` call a global `reportError` when there is one, so installing it would change which errors fail a test. The Jest environment and `register()` install every window member, `reportError` included.

## Test assignments to read-only members

Chromium makes some members that test setups mock by assignment getter-only, so strict code that assigns to them throws. jsdom and happy-dom lack these members or define them as plain properties, so the assignment works there. The Vitest and Jest environments (and `nativeDomBrowser()`, which runs the Vitest environment) let tests do it, because strict Chromium behavior would have left those suites with known failures. `register()`, the web-platform-tests runner and code that makes its own `Window` outside them keep Chromium's behavior. `navigator`'s attributes are writable everywhere for the same reason.

The members are an explicit list in `register-globals.ts` (`testAssignableMembers`), each found in a real suite: `document.fonts` (tldraw's setup assigns a mock font set), `document.fullscreenElement` (Element Web) and `InputEvent.prototype.dataTransfer` (Element Web's composer test, through `Object.assign`).

`allowTestAssignments()` gives each of these accessors a setter. The assignment defines the value as an own data property of the object assigned to (writable, enumerable, configurable, as a plain assignment makes), so later reads of that object return it and other objects read the runtime's value. The getter is unchanged. Assigning on the interface's prototype itself, or to a member not on the list, still throws. The prototypes are shared, so the setters go on once per process and stay for every window in the worker, including one a test makes with `new Window()`. Under Jest they go on before the interface baseline is recorded, so teardown keeps them.

`CanvasRenderingContext2D` is constructible in the environments: `new CanvasRenderingContext2D(canvas)` makes a context for `canvas`. vitest-canvas-mock and jest-canvas-mock install their own class only when the window has none, and their `getContext` constructs whichever global `CanvasRenderingContext2D` there is. The environment's window and global name one shared function whose fixed `prototype` is the runtime's, and contexts' `constructor` names it. Contexts from `getContext` are then instances of it and subclasses work. Calling it without `new` throws, as Chromium's does. The mocks' own class still isn't installed, so tests that read its recorded draw calls (`__getDrawCalls`) fail, as in Chromium. Windows the runtime makes for frames keep the runtime's class.

## The global of shared interfaces

Every window shares the runtime's interface objects, where a browser makes them per realm, so an operation can't tell which window's global it belongs to. Three places where Chromium relies on the realm use the test environment's window instead:

- An `EventTarget` method called with an undefined or null `this` (a detached `document.body.removeEventListener`) runs on the global object, as WebIDL's operations do. The global is the latest window created with `uncaughtErrors: "host"`, which every test environment uses. Without one, the call throws Chromium's "Illegal invocation" TypeError.
- Under `@native-dom/jest-environment`, `DOMException` is Node's, whose prototype inherits from the worker's `Error.prototype`, not the test file's. Setup points it at the file's `Error.prototype`, as a browser's inherits from its window's, so `new DOMException() instanceof Error` holds in a test. Teardown puts the worker's back, so the prototype doesn't keep the file's context alive.
- An exception thrown by a listener of a target with no window of its own (a plain or subclassed `EventTarget`, a node of a document without a browsing context) is reported, as Chromium reports it at the listener's global. It becomes an `error` event at the global `document`'s window, else at the window whose globals a test environment installed, else at the newest open window with a browsing context. With none, Node sees it as uncaught, as with Node's own `EventTarget`. Either way the dispatch goes on to the next listener.

Realm mode gives each file its own runtime instance, and with it its own interfaces ([Realm mode](realm-mode.md)).

## One Blob

The window's `Blob` and `File` extend Node's classes. Node converts the parts as Chromium does, Node APIs accept the instances, and `name` and `lastModified` stay on the prototype. Both constructors make Node's internal symbols non-enumerable. Reflection can still see them, but object spread and deep comparisons skip them. This keeps timestamps out of React Hook Form's `toEqual` comparison of two files created milliseconds apart. `Object.getPrototypeOf(File)` is Node's `File`, so a patch to the window's `Blob.prototype` doesn't reach Files.

Node still hands out its own: `Response` and `Request` return Node's Blob from `blob()`, and `formData()` and Node's `File` constructor give Node's File. So the window's `Blob` and `File` count Node's as instances (`Symbol.hasInstance`; a subclass of them keeps the ordinary check), which makes `instanceof`, `expect.any(Blob)`, `FileReader` and `XMLHttpRequest` take them. `FormData` stores them as the window's `File`, as Chromium stores a File. Every environment installs the window's `Blob` and `File` as globals, so a test's own Blobs are the window's. Wrapping Node's `Response` to return the window's Blob would also have to cover `fetch()` results, `clone()` and the static methods, which undici builds. So `blob().constructor` is still Node's Blob, and `toStrictEqual` against a window Blob fails. Structured cloning a File returns a Blob in Node 22.24 and a File in Node 24.19, Node 26.15 and Chromium.

## happy-dom's window API

A native-dom window has no `window.happyDOM`. Chromium has none, and libraries that find one assume happy-dom and apply workarounds native-dom doesn't need. The settings, virtual console and viewport helpers a `Window` keeps for happy-dom's options live under an internal symbol. The happy-dom upstream comparison's shim (`scripts/happy-dom-upstream-compat.mjs`) exposes them as `window.happyDOM`. A library may then take native-dom for a real browser: `@ariakit/test` skips its `getClientRects` and focus shims for any environment that is neither jsdom nor happy-dom, and waits 150 ms instead of 4 ms after each interaction.

## Jest

Jest runs each test file in a vm context of its own inside a worker that runs many files. The runtime and its interface objects are loaded once per worker and shared by those files, so `@native-dom/jest-environment` has to undo what a file left on them. Its teardown restores an interface baseline recorded at setup: a member a file replaced goes back, one it added is removed, and one it deleted comes back. Three more parts keep finished files from staying alive or loading the wrong builds.

### Map retention

The environment turns off V8's map retention (`--retain-maps-for-n-gc=0`) once per worker (1420438), unless Node's command line sets a value (`node --retain-maps-for-n-gc=2 node_modules/jest/bin/jest.js`, which Jest's workers inherit; Node refuses the flag in `NODE_OPTIONS`).

V8 keeps a map that optimized code embeds alive while the map's constructor lives, and doesn't age it out while the map's prototype is alive either. The interface objects are shared by every test file in a worker, and test libraries patch them per file: `@testing-library/user-event` redefines `focus` and `blur` on `HTMLElement.prototype`, with a marker symbol that is new in each file. Each patch gives the shared prototype a new map whose descriptors hold the file's functions. Teardown removes the patch, but not that map. When optimized runtime code had embedded it, the map kept the finished file's whole context alive until a memory-reducing collection.

Runtime code embedded it through `super`. TurboFan specializes `super.dispatchEvent(event)` on the home object's map (here the patched prototype) and checks it, while an ordinary property read on an element depends on the prototype chain without holding its maps. So runtime methods on the element interfaces don't read members through `super`. They call the parent's method or accessor directly ([Garbage collection](performance.md#garbage-collection)), and the element steps of `dispatchEvent` run from `EventTarget.dispatchEvent` (`setElementDispatchSteps`), with no `dispatchEvent` override on the element prototypes, as in Chromium. The flag stays as a backstop for the rest: on Mattermost it still saved about 8% of peak PSS (1420438), and on Mantine it changed nothing.

A full `gc()` and a heap snapshot don't retain maps, so neither shows this. A snapshot written by `--heap-snapshot-on-gc=N` (N counts major collections) keeps the heap as a regular collection left it. `html-element.test.ts` checks that the element prototypes have no own `dispatchEvent`.

Vitest isn't affected. Its environment runs test files in the runtime's realm, and the retention needs the patch's functions to belong to another native context, as Jest's vm contexts make them.

### Built-in module restore

The baseline also covers Node's `http` and `https` module objects. Jest gives each file a new module registry, but `require("http")` returns the worker's one module in every file. nock replaces `http.ClientRequest`, `request` and `get` and `https.request` and `get` in each file that loads it, and its replacements call the members they found. Each file's nock kept the previous file's, and the chain kept every such file's context. After the restore, each file's nock starts from Node's own (90cef57). jest-environment-jsdom doesn't do this, though Node's modules are shared under it too. The restore only undoes what a finished file left behind. On Mattermost it took about 1.3 GB (25%) off peak PSS (1420438).

Other built-in modules aren't covered, because on the suites measured, files changed only nock's five members. Add one when a suite's files are measured patching it. Also not covered: a setter that keeps its value inside Node (`http.globalAgent = agent`), changes inside a member (`http.globalAgent.maxSockets`), and a patch that a file of another environment left in the same worker before the first native-dom file, which the baseline then records.

### Export conditions

The environment resolves packages with `customExportConditions` `["browser"]`, as jest-environment-jsdom does, not jest-environment-node's `["node", "node-addons"]`, which it extends. A suite moving from jsdom then loads the builds it loaded before (a package's `browser` build where it has one), and native-dom stands in for a browser, as its user agent does (ba57936). Mantine and Mattermost passed the same tests with either condition. `testEnvironmentOptions.customExportConditions` replaces the default.
