# t678: V8 performance hazards in the bundled runtime

Audit of what users load (`packages/runtime/dist/index.script.js`, plus the Vitest and Jest environment dists), with each hazard checked in V8's source and measured on the bundled code. No product code changed.

- **Measured on:** native-dom `19d4b60` (`main`), built with `pnpm -w build` (release binding), 4-core Linux x64 container.
- **Node and V8:** Node 22.23.5 (V8 12.4.254.21), Node 24.22.3 (V8 13.6.233.17), Node 26.15.0 (V8 14.6.202.34).
- **V8 sources:** shallow clones of `v8/v8` at those three tags; citations are `file:line` per version.
- **Raw data and scripts:** `wip/perf-2-t678` at `b6251d4`, `research/v8-hazards-audit/` (README lists each script).
- **Profile weights:** the t664 frame tables (`wip/perf-2-t664`, `research/runtime-js-profile-2/frames-*.txt`, 18eb7a8, Node 22).
- **Not re-measured:** what `docs/design/performance.md` already settles (Proxies, `super` reads, WeakMap side tables, prototype dictionary mode, the static NodeList Proxy). As the user asked, `element.style`'s private-field idea (`performance.md:114`) was neither timed nor changed.

**User requirement for every fix below:** each optimization lands with a code comment that gives its reason: the V8 mechanism (with the V8 source reference) and the measurement it rests on. Relayed from the user during this task: "For all optimizations changes need a comment with reason".

## What the bundle looks like

- **No down-levelling.** `vp pack` (tsdown) targets the package's `engines` (Node ≥ 22.12), so the bundle keeps native class fields, private fields and methods, `#x in o`, async functions and spread. It has no helpers such as `__privateGet`, `__publicField`, `__spread`, `__rest`, `__async` or `__generator`. The Vitest, Jest and `vitest-environment` dists have none either.
- **Strict throughout.** `script-bundle.mjs` wraps the bundle in `(function (createRequire, __nd_import_url) {"use strict"; …})`, so no function gets sloppy-mode `arguments` or receiver boxing.
- **No `with` or `eval`.** The one `new Function` (`index.script.js:45035`) compiles inline event-handler attributes, as browsers do.
- **Stable shapes within a class.** `%HaveSameMap` holds between `createElement('div')` and divs made by the parser, `cloneNode`, `createElementNS`, after attributes and styles, after listeners, and after `childNodes`, `classList` and `dataset` reads (`maps.mjs`). Text nodes are fast-mode too. The "give an object its shape up front" rule holds.
- **No deopt loops.** Under `--trace-deopt --trace-opt`, 2,000 rounds of a DOM workload (one or two classes) deopted 14 times in total and aborted one optimization. 300 rounds of the 16-class mix deopted 7 times on Node 22 and 14 on Node 26, each function at most twice, all one-off (wrong map, out of bounds, insufficient feedback). Traces: `trace22.txt`, `trace-mix16-*.txt`.

The material hazards come from the shape of the DOM itself: polymorphism across element classes, plus one long string `switch`.

## Ranked findings

### 1. Megamorphic access to node internals across element classes (high)

**Hazard.** Every HTML element interface is its own class, so instances of each class have their own hidden class (map). The runtime reads and writes node internals at shared sites in `Node`, `Element` and `EventTarget` code:

- symbol-keyed fields: `NODE_DOCUMENT`, `NODE_ID`, `PENDING_INIT`, `RECORDED_NAMESPACE`, `LIFETIME_GROUP`;
- private fields: `#nodeName`, `#localName`, `#rare`, `#listeners`, among others;
- the brand checks of private methods: `this.#appendChild()` first loads `this[<Node brand>]`;
- `#x in o` checks.

React, Vue and Angular trees mix more than four element classes (div, span, button, input, label, svg, a, li…). Node-level sites also see Text, Comment, DocumentFragment and Document. So these sites go megamorphic. `--log-ic` on `poly2.mjs 16` lists them (`ic16-mega.txt`):

- `Node` constructor stores at `index.script.js:33634-33655`: 8 fields plus the `Node` brand.
- `Element` constructor stores at `38786-38797`: the `Element` brand, `#rare`, `#localName`, `RECORDED_NAMESPACE`, `#tagName` and two serials; also `_initHtmlNames` at `38806-38809`.
- The `HTMLElement` brand store at `40572`.
- `#setAttribute` at `39418-39429` (4 loads), and `setAttribute` at `39389-39391` (brand check and document).
- `getAttribute` at `39492-39498` (3 loads).
- The `parentNode`, `firstChild` and `isConnected` getters at `33788-33842` (2 loads each), and `nodeName` at `33658`.
- `#appendChild` at `33948`, `#assertInsertable` at `34828` and `#adoptForMutation` at `34914`.
- `appendPendingElementInit` and `flushPendingElementInit` at `15488-15533`, and `ensurePreInsertionValidity` at `15831-15837`.
- `EventTarget`'s `#listeners` table at `5477-5498`: `#listeners in t`, then `t.#listeners`, then a store.
- `deleteEmptyListenerList` at `6310`: a megamorphic probe for the usually absent `[listenerListEmptied]`.

`%DebugPrint` of a div shows 17 in-object fields, 3 of them private-method brands (`Node`, `Element`, `HTMLElement`), each a store at construction and a load per private-method call.

**V8 source.**

- **The polymorphic limit.** An IC keeps at most 4 maps, then goes megamorphic. Flag `max_valid_polymorphic_map_count` = 4: `src/flags/flag-definitions.h:2286` (12.4), `:2681-2682` (13.6, `DEFAULT_MAX_POLYMORPHIC_MAP_COUNT 4`), `:3113-3114` (14.6). The transition is in `src/ic/ic.cc:688` (12.4), `:674` (13.6), `:687` (14.6): `if (number_of_valid_maps >= v8_flags.max_valid_polymorphic_map_count) return false`, which leaves the IC megamorphic.
- **Megamorphic access in TurboFan.** TurboFan lowers a megamorphic property access to a call to `LoadIC_Megamorphic` / `KeyedLoadIC_Megamorphic`, with no inlined field load and no map check to reuse: `src/compiler/js-generic-lowering.cc:293,325` (12.4 and 13.6), `:269,301` (14.6). Those builtins probe the shared stub cache (`src/ic/stub-cache.h:88-90`: 2^11 primary and 2^9 secondary entries in all three versions) or search the receiver's descriptor array (`src/ic/accessor-assembler.cc:2840-2870`, 12.4). Repeated loads of the same field in one function each pay again, because a generic load is a call TurboFan can't eliminate.
- **Private-method brands.** Each instance private-method call is a keyed load of the class brand with its own IC slot: `BytecodeGenerator::BuildPrivateBrandCheck`, `src/interpreter/bytecode-generator.cc:5845` (12.4; the `LoadKeyedProperty(object, brand)` at `:5894-5896`), `:6315` (13.6), `:6583` (14.6). The brand is defined on every instance at construction (`BuildPrivateBrandInitialization`, `:3293` / `:3739` / `:3995`, a `DefineKeyedOwnProperty`). So every class in the chain that has a private method adds one own field per node and one store at creation.

**Microbenchmarks.** Script: `poly2.mjs`. Medians of 3 processes, 1M ops each. Calls go through captured prototype functions, so only the runtime's own sites see K maps. Times are ns per op; the classes are distinct plain element classes.

| op                         | K=1 → K=16, Node 22 | Node 24     | Node 26     |
| -------------------------- | ------------------- | ----------- | ----------- |
| `parentNode`               | 15.8 → 38.5         | 15.2 → 54.0 | 17.5 → 40.0 |
| `nodeName`                 | 6.0 → 26.1          | 5.8 → 29.5  | 5.5 → 29.1  |
| `firstChild`               | 10.9 → 44.3         | 9.6 → 45.0  | 9.4 → 42.0  |
| `isConnected`              | 28.5 → 50.1         | 28.2 → 51.2 | 27.1 → 47.0 |
| `getAttribute`             | 151 → 167           | 181 → 250   | 191 → 223   |
| `setAttribute`             | 223 → 262           | 238 → 348   | 230 → 316   |
| `add`+`removeEventListener` | 128 → 258           | 132 → 273   | 166 → 289   |
| `appendChild` (move)       | 471 → 763           | 545 → 887   | 543 → 773   |

The step comes between K=4 and K=8 on every version, as the limit predicts.

On an op mix shaped like a React commit (`mix.mjs`, 10 interleaved rounds per version), 16 tags of 16 plain classes ran 17-26% slower than 16 tags that are all `HTMLElement`. The work per tag is the same, so the difference is polymorphism alone.

| Node | 1 class (ms/round) | 16 classes (ms/round) | paired ratio | rounds where 16 classes was slower |
| ---- | ------------------ | --------------------- | ------------ | ---------------------------------- |
| 22   | 0.743              | 0.859                 | 1.20         | 8 of 10                            |
| 24   | 0.655              | 0.775                 | 1.17         | 9 of 10                            |
| 26   | 0.676              | 0.885                 | 1.26         | 9 of 10                            |

**Profile weight (estimate, not measured on suites).** The frames these sites live in carry about a third of the runtime's self time in the t664 profiles, measured as a share of runtime self time:

- **Attribute writes and reads:** `#setAttribute`/`setAttribute` 3-7%, `getAttribute` about 1%.
- **Insertion:** `#appendChild`/`#insertBefore` 3-5%, `flushPendingElementInit`/`appendPendingElementInit` about 3%.
- **Creation:** `#createHTMLElement` 2-3.4%, and the `Node`/`Element`/`HTMLElement` constructors 1.5-2%.
- **Listeners and traversal:** `addEventListener` 1.4-2.3%, and the traversal getters about 2%.

The mix puts the megamorphic share of such work at about 15-20%. That makes roughly 5-8% of runtime self time, for example 1.5-3 s of Mantine's 34.6 s; this is an estimate. The first megamorphic load per receiver per operation can't be avoided, but repeated loads, brand checks, `in`-then-load pairs and constructor stores can.

**Recovery measured on one path.** `patch-listeners.py` makes `EventTarget`'s `#listeners` a symbol-keyed field, measurement only. `eventListenersFor` and `addListenerList` then do one load with an `undefined` check instead of `#listeners in t` plus `t.#listeners`. Results for add plus remove at K=16 (`listeners-*.jsonl`, 5 rounds):

| Node | base (ns) | prototype (ns) | saved |
| ---- | --------- | -------------- | ----- |
| 22   | 264       | 191            | 73 ns |
| 24   | 306       | 242            | 64 ns |
| 26   | 346       | 234            | 112 ns |

That recovers 45-75% of the megamorphic penalty on this path. At K=1 the prototype was faster on Node 22 (134 to 120) and Node 26 (202 to 145) and noisy on Node 24 (144 to 208, one run set).

**Proposed fix (a follow-up per path, each screened and timed on suites).**

1. **`#x in o` followed by `o.#x`.** Replace the pair with one load of a field that foreign objects don't have, in `EventTarget` (`events/event.ts:1128-1150`) and elsewhere the scan finds it. A symbol-keyed field is enough: `performance.md` allows symbol keys for node internals.
2. **Repeated reads in one function.** Read each node field once into a local in the hot functions. Examples: `#appendChild` (`index.script.js:33941-34027`) reads `this[NODE_DOCUMENT]` 11 times across its branches, 3 on a plain append, besides the brand checks of the four private methods it calls, `getAttribute` and `#setAttribute` read `this[NODE_DOCUMENT]` and `this[NODE_ID]` separately on paths that also call helpers reading them again, and `appendPendingElementInit` and `flushPendingElementInit` re-read them.
3. **Private methods on the hot insertion and attribute paths.** These are `Node`'s `#appendChild`, `#assertInsertable`, `#adoptForMutation`, `#finishInsertion` and `#runInsertionSteps`, and `Element`'s `#setAttribute` and `#normalizeAttributeName`. Make them functions defined in the class's `static {}` block, which keeps them private, as `EventTarget` already does for `eventListenersFor`. Each call then loses its brand-check load. If a class keeps no private methods, every node also loses that class's brand field, up to 3 fields (24 bytes) per element and 3 megamorphic stores at creation.
4. **`deleteEmptyListenerList`.** Check `listenerListEmptied` only for the few classes that define it (`MediaQueryList`), not through a megamorphic probe on every node.

**Conflicts with `performance.md`.** None for 1, 2 and 4:

- Symbol keys are allowed ("Keep a node's internal fields out of its own enumerable keys": "keyed by a symbol … or private").
- "Give an object its shape up front" still holds: the field is set in the constructor.
- Item 3 keeps privacy through static-block closures.

Not proposed: one monomorphic per-node record (`node[STATE].id`). It would cut each operation to one megamorphic load, but it adds an object per node that lives as long as the node, against "Allocate less that lives".

### 2. `createBuiltinHTMLElementWrapper`'s 81-case string `switch` (medium)

**Hazard.** `index.script.js:35310` (`src/wrapper-factory.ts:160`) picks the wrapper class with a `switch (nodeName)` of 81 string cases. Every element the runtime wraps goes through it, whether made by `createElement` or the parser. V8 compiles a string `switch` to one strict-equality test per case, in order, so the cost grows with the case's position: DIV is case 1, SPAN 2, BUTTON 30, INPUT 48, LI 51, OL 57, TD 72, UL 80 and VIDEO 81. The node names are not internalized (`%DebugPrint` shows `#nodeName` "DIV" as a plain string, and they come from `asciiUppercase` or native), so each test is a string comparison, not a pointer compare.

**V8 source.** `IsSwitchOptimizable` builds a jump table only from Smi literal cases (`IsSmiLiteralSwitchCaseValue`). Other cases are emitted as a compare-and-jump chain. See `src/interpreter/bytecode-generator.cc:2087,2158` (12.4), `:2337,2408` (13.6) and `:2583,2654` (14.6).

**Microbenchmark.** The bundle's own case ladder, extracted to return the case index (`switchbench.mjs`, `ladder.js`), against one `Map` lookup (`mapbench.mjs`). Node names are made at run time; times are ns per call.

| tag (case #) | Node 22 switch / Map | Node 24 switch / Map | Node 26 switch / Map |
| ------------ | -------------------- | -------------------- | -------------------- |
| DIV (1)      | 6.4 / 7.4            | 8.7 / 11.7           | 8.2 / 6.1            |
| LI (51)      | 73 / 13              | 93 / 14              | 94 / 4.3             |
| TD (72)      | 97 / 7.2             | 122 / 9.2            | 121 / 4.7            |
| UL (80)      | 117 / 8.2            | 146 / 11.4           | 144 / 5.3            |

On Node 22 the chain costs about 1.4 ns per case passed. Literal (internalized) names are no faster.

**Profile weight.** The frame `createBuiltinHTMLElementWrapper` is 0.5-0.9% of runtime self time: Mantine 323 ms of 34.6 s, element-plus 136 ms, mui-material 94 ms. The switch is most of that frame for tags past the first few cases; constructors V8 doesn't inline have frames of their own.

**Proposed fix.** One `Map` from node name to constructor, built once per realm next to the classes, with the same fallback for unknown names. No conflict with `performance.md`: the "Cache derived strings" rule already uses a `Map` keyed by tag (`htmlNodeNames`).

### 3. `arguments` in `getAttribute`, `setAttribute`, `createTextNode` and `setTimeout` (low)

**Hazard.** These hot methods read `arguments.length` for WebIDL arity errors:

- `getAttribute`: `index.script.js:39488`, `src/dom/element.ts:1460`;
- `setAttribute`: `39376`, `element.ts:1198-1199`;
- `createTextNode`: `36851`;
- `setTimeout`: `42665`, which also uses a rest parameter.

Ignition and Sparkplug allocate the arguments object on every call (`CreateUnmappedArguments` in the prologue). TurboFan removes it when only `.length` is read.

**V8 source.** Maglev on V8 12.4 (Node 22) has no escape analysis: `maglev_escape_analysis` defaults to false (`src/flags/flag-definitions.h:1209`). `VisitCreateUnmappedArguments` allocates the object, or calls `Runtime::kNewStrictArguments` when the function is inlined (`src/maglev/maglev-graph-builder.cc:9705`). On 13.6 and 14.6 escape analysis is on (`flag-definitions.h:1396` and `:1561`; `maglev-graph-builder.cc:13752` and `:15358`).

**Microbenchmark.** `argbench.mjs` compares the bundle with a copy whose check doesn't read `arguments` (`patch-noargs.py`, which changes semantics, so it is measurement only). Node 22, medians of 3 runs:

| tier                     | `getAttribute` base → no `arguments` |
| ------------------------ | ------------------------------------ |
| `--max-opt=1` (Sparkplug) | 334 → 313 ns                         |
| `--max-opt=2` (Maglev)    | 332 → 295 ns                         |
| default (TurboFan)        | 135 → 134 ns                         |

`setAttribute` was within noise in every tier.

**Profile weight.** Small: the cost applies only before TurboFan optimizes these functions in each file's realm, and to Maglev code only on Node 22.

**Proposed fix.** None. Dropping `arguments` would lose the difference WebIDL requires between `getAttribute()` and `getAttribute(undefined)`, and no allocation-free way to read the argument count exists. Revisit only if a profile on Node 22 shows the allocation.

### 4. `delete form[name]` makes a form's properties a dictionary (low, not measured)

`syncFormNamedProperties` (`index.script.js:18409,18425`, `src/forms.ts`) deletes a form's named-property keys when controls are renamed. Deleting a property that isn't the last one added normalizes the object to dictionary mode (`LookupIterator::Delete`, `src/objects/lookup.cc:756` in 12.4, `:778` in 13.6, `:795` in 14.6). From then on, every runtime load on that form is a dictionary lookup. Few objects are affected (forms whose controls get renamed; react-hook-form renames about 7,800 times per run), and t656 already found that path flat in suite time (performance.md, "Measured and not done"). No fix proposed.

## Context, not a bundle hazard

Each test file evaluates the runtime in a fresh realm or process, so every runtime function starts without feedback in Ignition. Before TurboFan, `getAttribute` costs 330 ns against 135 ns once optimized (Node 22, `argbench.mjs`). The code cache saves parsing and compiling, not feedback or optimized code. That cost is architectural (realms need their own classes) and isn't addressed here. Polymorphism (finding 1) also restarts per realm: each realm has its own element classes and maps.

## Suggested follow-up tasks, in order

1. Listener table: one load instead of `#listeners in t` plus `t.#listeners`, and no megamorphic `listenerListEmptied` probe (finding 1, fixes 1 and 4). The prototype is on `wip/perf-2-t678` (`patch-listeners.py`). Screen, then time Mantine and element-plus.
2. Wrapper class lookup through a `Map` (finding 2).
3. Hot insertion and attribute paths: read each node field once per function, and turn hot private methods into static-block functions. That drops brand checks and, where a class keeps no private methods, its brand field (finding 1, fixes 2 and 3). Larger diff; screen for retained bytes (the brand fields go away) and time Mantine, mui-material and lexical.

Each change carries a code comment with its reason (the V8 mechanism, the source reference and the numbers), as the user asked.
