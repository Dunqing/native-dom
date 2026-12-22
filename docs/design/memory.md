# Node storage and lifetime

How native-dom stores a node, when it frees it, what keeps it alive, and how the store tells V8 what it holds. Every node pays for its record in native-core's `DocumentStore`, and a test file that renders and unmounts keeps every node it made unless the store frees what nothing reaches. Code: `packages/native-core/src/node.rs`, `document.rs` and `document/` (`lifetime.rs`, `link_mirror.rs`), and in the runtime `tree-links.ts`, `node-id.ts` and the wrapper tables in `dom/document.ts`.

## The node record

- **Ids are 8 bytes.** `NodeId` holds a generation and the slot as a `u32` index plus one, so zero is the niche and `Option<NodeId>` is 8 bytes too; the five tree links take 40 bytes ([Ids](#ids)).
- **Names are atoms.** Element local names and attribute qualified names are html5ever `LocalName`s: most HTML, SVG and MathML names are static atoms that allocate nothing, and others (`data-v-*`, custom elements) are shared dynamic atoms. Stylo matches on the same atoms, so its sync clones them instead of interning.
- **Namespaces are a code.** An element records HTML, SVG, MathML or another namespace (`ElementNamespace`), and the runtime reads it from the store (`readNodeMetadata`) rather than inferring it from the parent, which is wrong at HTML integration points. SVG names the parser camel-cases (`clipPath`) are stored lowercase and restored from the HTML Standard's table by the serializer and `localName`. Because the store can't tell a created `clippath` from a parsed `<clipPath>`, `createElementNS` records such a lowercase SVG name in `Document`'s local-name map (Chromium makes it a plain `SVGElement`), and `getElementsByTagName` matches a parsed one by its camel-cased name only. The store keeps the exact qualified name of such an element, and of any `createElementNS` name with uppercase letters (`fooBar`, `p:bAz`) or a prefix (`s:desc`), in a side table (`DocumentStore::element_names`) that serialization reads, and the fragment parser's context for an SVG element (its local name, after the prefix; a parsed name has no prefix, so `<svg><x:desc>` keeps `x:desc` as its local name and isn't the `desc` integration point, as in Chromium), and that clones, imports and freeing maintain as they do `is` values. The table is empty unless a page creates such names, so HTML elements and parsed ones pay nothing, and the node record stays at 72 bytes, which a per-element field would grow. Matching and the tag-name index still use the lowercase name, so XML documents' type selectors stay ASCII case-insensitive (Chromium matches them exactly there). An HTML-namespace name with uppercase letters (`createElementNS(html, "BR")`) is serialized as given but otherwise still acts as the lowercase element (void, raw text, template contents, UA styles), where Chromium makes it an unknown element; fixing that one place at a time left elements half known, so it waits for a change that covers every reader of the lowercase name. HTML and MathML fragment contexts likewise still use the stored lowercase name, prefix included (`createElementNS(mathml, "MI")` parses as an `mi` context).
- **Short strings are inline.** Attribute values and text and comment data are `CompactString`s, inline up to 24 bytes. napi arguments that become such strings are `StrArg`s, read into a stack buffer, so a short string crosses without a heap copy.
- **Strings are UTF-8.** napi converts a JavaScript string to UTF-8 when it crosses, so a lone surrogate becomes U+FFFD, where Chromium keeps UTF-16 code units: `"a\u{1F600}b".splitText(2)` leaves `[97, 65533]` and `[65533, 98]`. This stays a limit: storing WTF-8 or UTF-16 is a large change, and real suites don't split surrogate pairs.
- **Attributes are keyed by qualified name.** The store keeps no attribute namespace; the runtime keeps Attr records for namespaced ones. Where the store must know one, as for `xml:lang` under `:lang()`, it infers it from the document and element namespace, plus a side set (`setXmlLangNamespaced`) for `setAttributeNS` on HTML elements.
- **Attribute lists are one pointer.** A `ThinVec` allocates nothing without attributes. The parser sizes it exactly; the first attribute script sets takes room for one (48 B), and later ones double it.
- **Index entries are inline when short.** The id, class and tag indexes key on a `CompactString` and hold a `SmallVec` of two ids, so a short key on one or two elements allocates nothing beyond its 48-byte table entry.
- **Parsed documents keep no growth slack.** A whole-document parse shrinks the arena and index lists whose capacity exceeds the length by more than an eighth.
- **The parse cache is bounded by what it holds.** The per-thread cache of parsed stores (`parser/cache.rs`) holds 16 entries and 4 MB of input plus `approximate_heap_bytes`, since a bound on input bytes alone let it keep about 22 MB per thread.
- **Rare data is boxed or in side tables.** Doctype data is boxed. A CDATA section is a text record listed in a set, and a processing instruction a comment record with its target in a map, so neither widens `NodeKind`.
- **Copies across documents are native.** Each document has its own store. `importNode` and `adoptNode` from another document copy the subtree in one call (`importNodeFrom`), which returns the source ids with their copies', so the runtime copies clone state, or moves wrappers on adoption, for wrapped nodes only. The old copy is freed with the old document's wrappers.

The record (`NodeSlot`) is 80 bytes; `document::tests` asserts the sizes and `zero_alloc_tests` that creating elements and short text and setting short attributes and data allocate nothing per node. On a card fixture (16,008 nodes, release binding) the store holds 179 bytes per node, and parsing makes 5.5 allocator calls per node.

### Links stored twice

Tree links are stored in the node record and again in the link mirror (`document/link_mirror.rs`): chunks of 256 nodes, eight `u32`s per node (the five links, a shadow root's host, the child count and a flags word), that the runtime reads as `Uint32Array`s, so `parentNode` and its siblings cost a typed-array read instead of a napi call ([performance.md](performance.md#rules)). Storing the links once would save about 20 B per node, about 2 MB per 100k live nodes, which isn't worth it: node storage is about 5-10 MB per worker on the real-world suites, against jsdom's 4-5 MB, so peak memory above jsdom's or happy-dom's comes from elsewhere. Not done: links still carry the target's generation (8 bytes each), and `template_content` (8 bytes) could move to a side map.

### The napi version

The binding is pinned to napi 3.10.5 (`packages/native-core/Cargo.toml`): 3.11's type-tag check on class arguments and 3.12.1's borrow tracking on every `&self` call made each `NativeDocument` call about four times slower. Without them, napi doesn't check that an object passed as a native class is one, or stop JavaScript run inside a native call from re-entering the borrowed document. The runtime is the only caller. The one JavaScript callback native-core makes inside a call, the `pattern` evaluator, uses builtins captured at load, so a patched `RegExp.prototype.exec` can't re-enter the document (f4588f33). A new callback has to keep that rule; raw-binding misuse can crash the process.

## Freeing removed nodes

Chromium frees a node once nothing reaches it, and so does native-dom's store.

### What may free a node

A removed subtree is freed when nothing can reach it:

- no node in it (shadow trees and template contents included) is **held** by the runtime: it has a wrapper, or the runtime keeps its id past the current call;
- no live range has a boundary point in it and no `NodeIterator` uses it;
- it is still a root: no parent, not a shadow root, not template contents;
- it isn't the document, its document element, head, body or `:target`.

A node with a wrapper is never freed, so the same node always has the same wrapper. The document holds the wrappers of detached trees weakly, so a tree script no longer reaches loses its wrappers and is then freed ([Wrappers of detached trees](#wrappers-of-detached-trees)).

### How the runtime marks what it holds

The runtime marks held nodes in a bitmap native-core shares like the link mirror: chunks of 256 nodes, three bits each, exposed as `Uint32Array`s (`heldChunk`). The first 8 words of a chunk mark wrapped nodes, the next 8 pin nodes whose ids the runtime keeps without a wrapper, and the last 8 mark wrappers held weakly. `TreeLinks.hold(id)` is called from `Document.#remember`, which every wrapper table write goes through. `TreeLinks.pin(id)` is called for static node lists, lazy event paths, and id loops that run user code before wrapping, including a custom element constructor's element before `super()`.

The runtime clears a wrapper mark when the wrapper is collected, and a pin when its last holder lets go ([Counted pins](#counted-pins)). A separate bitmap means marking doesn't load the link records of nodes the runtime never traverses. Freeing is enabled (`enableNodeFreeing`) once the first bitmap chunk loads, so without external buffers (Electron) it stays off. A cloned store starts with freeing off, since it has no marks.

### When the store frees

A removal only records the detached root. `reclaim_detached` frees the recorded roots at the start of the N-API calls that create nodes (`create*`, `cloneNode`, `innerHTML` and fragment parsing, `textContent`, the append-with-init calls), so new nodes, the parser's included, take the freed slots. Between N-API calls no native algorithm is midway through a move, so a node detached and inserted again is never freed in between.

Freeing drops the node record, its index and side-table entries, the style engine's entry and layout's box index, and zeroes its mirror links and mark. Nodes a parse left without a parent (a fragment parse's context element) are freed like removed ones. So is the fragment `insertAdjacentHTML` and `outerHTML` parse into, after the insertion or when it fails: left in the arena, it also kept `release_free_tail` from returning the slots after it, and 100,000 calls followed by emptying the parent kept 27 MB of native memory against 0.75 MB (d9af9b5).

With a `:has()` rule and a style engine, removed nodes wait for the next style flush, whose `:has()` invalidation reads their style entries. Churn under one parent logs one change however long it runs, so once 4,096 removed roots wait, the store marks the style log overflowed and the next flush restyles the whole document and frees them. A removed tree that script keeps loses its style entries at the first flush that finds it out of the document (`forget_left_trees`), as Chromium drops a removed element's computed style. Each flush also collects the rule tree (`maybe_gc`), or the document would keep every rule node it ever matched.

A batch of 4,096 or more frees gives back what freeing left unused: it drops large scratch buffers, shrinks index tables less than a quarter full, and when at least half the arena is free, drops the free slots at the arena's end and returns freed pages to the OS (`mi_collect`, 0.5 ms after 800,000 nodes). An emptied 800,000-node store ends 19 MB over its start.

### Ids

A JavaScript node id is a Smi: the low 24 bits are the slot index plus one and the bits above them the generation minus one (`NodeId::to_js_number`). Freeing advances the slot's generation, so a stale id names no slot and an id is never handed out twice: a slot retires at generation 128 instead of reusing a number, keeping its empty 80-byte record (about 20 bytes per `innerHTML` replace of a 31-node component). Slots past 2^24 - 1 use the wide form `generation * 2^32 + index`, aren't mirrored, and count as held.

Dropping the arena's free tail keeps each dropped slot's generation (`ReleasedGenerations`), so a slot appended there later continues from it. Starting every appended slot at the highest dropped generation instead would let one hot slot age every later slot, so a list rendered again and again would retire its slots after a few renders.

### Raw ids the runtime keeps

| Holder                                                                                                                                   | Covered by                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Node[NODE_ID]` / `_nativeId`                                                                                                            | the wrapper's mark                                                                                                                                                                                  |
| `#documentNodeId`, `#documentElementId`, `#headId`, `#bodyId`                                                                            | native pins the store's document, element, head and body; the runtime re-derives its copies after tree changes before using them                                                                    |
| `#selectorFocusIds`, web animation targets, control and custom states, shadow sheet owners                                               | taken from wrappers                                                                                                                                                                                 |
| `#selectorTargetId`                                                                                                                      | native pins `:target`                                                                                                                                                                               |
| live ranges, `NodeIterator`                                                                                                              | native: live boundaries and iterator nodes pin their subtree                                                                                                                                        |
| static node lists (`NodeIdRange`, id arrays)                                                                                             | `pin` while the list's pin group lives; the list also holds its context node's wrapper (below)                                                                                                      |
| lazy event paths (`lazyEventPaths`)                                                                                                      | `pin` per dispatch, when it skips wrappers                                                                                                                                                          |
| `upgradeCustomElementsInSubtree`, define()'s upgrade candidates, `_formControlIds`, construction stack id                                | `pin` before user code runs, until the next microtask checkpoint                                                                                                                                    |
| query, `closest`, `matches`, `contains`, `compareDocumentPosition` and tag name caches; live collections' `#cachedIds`; `ancestorIdSets` | gated on the mutation or tree version. A freed node was removed, which changed the version, and nodes reachable from a held node are never freed. Ids never repeat, so equality checks can't alias. |
| `#namespaces`, `#localNames`, `#prefixes`, `failedCustomElements`                                                                        | never pruned, since ids never repeat. Only names the wrapper and the store's namespace code can't carry get an entry.                                                                               |
| `clone-state.ts`, `layoutHitTest` results                                                                                                | wrapped in the same call                                                                                                                                                                            |

Nothing keeps an undefined custom element such as a test's `<child-stub>`: `define()` asks the store for its candidates by name (`customElementCandidateIdsNamed`) and pins them while the constructors run, since a registry list of waiting elements would keep every one a replace-all removed.

Slot reuse has consequences elsewhere:

- Ids don't follow creation order. `layout/rendering.ts` (`activeSheets`) picks the preferred style sheet set by the smallest owner id, which can pick a later sheet's title when its owner took a freed slot.
- Adoption releases the old copy's ids as if their wrappers had been collected (`_wrapperAdoptedAway`), so the old store frees that copy unless a pin, live range or iterator holds it.
- Nothing an adopted node keeps may hold its old document, or every document a node left would stay alive (one per DOMPurify sanitize). Caches that check which document they were filled in compare `Document._serial`, a number no other document has.

## Wrappers of detached trees

The document keeps its wrappers by slot index in chunks of 256 slots (`#wrappers`), so wrapping a few nodes of a large store allocates no large array (d547f1a); a wrapper whose id differs is another node's. Ids past the mirrored range go in a `Map`. A connected node's wrapper is held strongly. A detached tree's wrappers move to a group (`wrapper-groups.ts`) the document holds weakly: the group holds the wrappers, each holds the group (`Node[LIFETIME_GROUP]`), and the document keeps a `WeakRef` to the group. So a tree keeps all its wrappers, with their expandos and listeners, while script reaches any of them, and loses them together. A `FinalizationRegistry` callback queues a collected group's ids, and one `releaseWrappers` call per batch clears their marks and records their trees for `reclaim_detached`.

- **Sweeps.** `_sweepDetachedWrappers` runs every 4096 wrappers made, or sooner once the store's strings grew by 4 MB (`wrapperSweepDue`). It asks native-core for the detached trees recorded since the last sweep (`detachedWrapperTrees`) that nothing but wrappers keeps, and groups their wrappers. A tree whose only wrapper is its root skips the group object until another wrapper joins. Browser mode's `cdp()` `HeapProfiler.collectGarbage` sweeps and then collects, so a removed node nothing reaches goes in one call, as in Chromium.
- **One state per tree.** A tree's wrappers are all strong or all in one group, so a wrapper made in a grouped tree joins the group (`_wrap` finds the nearest wrapped ancestor through the link mirror, or `wrappedNodesInTree`).
- **Insertion.** Every insertion method checks the parent and the inserted node (`_keepTreesForInsertion`). Into a grouped parent, the inserted tree joins the parent's group; otherwise a grouped node goes back to strong entries until a later sweep. Regrouping on every insertion made building a detached table quadratic.
- **Static lists.** A static list pins its nodes but holds no wrappers, so it holds the node it was made from (`NodeCollection`'s `keep`). Otherwise the group could go while the list names the nodes, which would come back as new wrappers without expandos and listeners.
- **One store per document.** `document.open()` and the first `write()` remove the children and parse into the same store (`parseHtmlDocumentInto`), as Chromium keeps the document. Replacing the store would make each old wrapper name whatever new node took its id.

On a churn probe (release binding, Node 22, base 05adf0b), a framework-style mount and unmount of a 31-node tree, every node wrapped, keeps 0.5 KB of JavaScript heap per operation. A created and dropped element costs 2.70 µs, 0.7 µs of it for group registration and freeing.

### Nodes made by constructors

`new Text()`, `new Comment()` and `new ProcessingInstruction()` store their wrapper as `createTextNode()` does. The interface objects are shared by every window, so the constructor uses the global `document` when it is a native-dom one, else the window a test environment installed (`createWindowGlobals`, since Jest's vm context leaves `globalThis.document` unset), else the newest open window. A new window is made only when none is open, since one per call cost 543 µs and 47 KB of RSS. Chromium gives each window its own constructors, but per-window classes would break `Text.prototype` identity across windows.

## Counted pins

A pin counts its holders: `TreeLinks` keeps a `Uint16Array` of counts per held chunk, and the pin bit is set while the count is above zero. A count that reaches 65535 stays, pinning the node for good. Holders release their pins in two ways:

- **Collected holders.** A static list pins its ids with `pinForList` into a pin group registered in a `FinalizationRegistry`; once every list of the group is collected, its ids are unpinned. Lists made in one task at one mutation version share a group (up to 64 id lists), because a registration per list was about 650 ns of a 1.1 µs one-match `querySelectorAll`. The cost: a list keeps its group's other nodes pinned until it is collected.
- **Brief pins.** Id loops that run user code, a custom element constructor's element and a lazy event path's skipped ancestors pin with `pinBriefly`, unpinned at the next microtask checkpoint, which can't run while the runtime's call is on the stack. Each dispatch that reuses a cached event path pins it again, and the cache is dropped at the next mutation, since pinning the path for its whole life would make a cycle that keeps the tree's wrappers strong.

The last unpin clears the bit and queues the id. One `releasePins` call per microtask checkpoint hands the ids to native-core, which records each one's detached root for `reclaim_detached` and the next wrapper sweep.

One `FinalizationRegistry` serves every store, each entry naming the `TreeLinks` it pinned in. A registry per store failed: when one was collected with its document while its entries were due, every registry's cleanup in the process stopped for good, about half the time under CPU load (Node 22.23, `runtime-node-lifetime.test.ts`). The wrapper-group registry is still per document and may be exposed to the same failure.

At 62c69e4 (release binding with layout, Node 22), JS heap kept after collection is 1108 B per `innerHTML` replace of a queried and touched 31-node component. Freed trees go only when V8 runs a major GC, which reporting native memory brings sooner.

## Transparent huge pages

On Linux the binding's mimalloc 2 doesn't ask for transparent huge pages. By default mimalloc `madvise`s its segments with `MADV_HUGEPAGE`, and under the `madvise` THP policy (Ubuntu's and GitHub runners' default) the first write to a 2 MiB range commits all of it. A test process's native heap fits in the first 32 MiB segment, so it stayed resident in 2 MiB pages: 3.9 MB for an empty window, 19.9 MB for one with 60,000 nodes.

- **How.** A constructor in `lib.rs` (`mimalloc_options`) starts mimalloc and turns its `allow_thp` option off. It runs at `.init_array` priority 101, before native-dom's first allocation; from a `module_init` constructor, which runs after napi's registration constructors have allocated, it changed nothing, as the first segment was already advised.
- **Not `MIMALLOC_ALLOW_THP=0`.** The variable also makes mimalloc call `prctl(PR_SET_THP_DISABLE)` at start, which turns huge pages off for the whole process: V8's heap under the `always` policy, and Rolldown's mimalloc in Vitest's main process when the pool uses threads. Setting the option after mimalloc started skips the `prctl`. A set variable still wins, so `MIMALLOC_ALLOW_THP=1` restores huge pages.
- **One process.** PSS fell from 62.2 to 58.3 MB with an empty window and from 78.4 to 71.1 MB with 60,000 nodes, as much as `MIMALLOC_ALLOW_THP=0` saved (58.5 and 71.6 MB), and the process kept THP on (medians of 3 runs; release bindings of `b90a068` without and with this change, Node 22.24.0, 4 vCPU container, THP `madvise`).
- **Suites.** 10 rounds of base, head and an A/A copy of head (monitor-native-dom 4544c97, same machine):

  | Suite, pool                  | Tree peak PSS, head - base (A/A) | Huge pages at peak, base → head | Wall time, head - base (A/A) |
  | ---------------------------- | -------------------------------- | ------------------------------- | ---------------------------- |
  | antd (threads)               | -27 MB, lower in 8/10 (-8 MB)    | 49 → 21 MB                      | -3.1% (+0.5%)                |
  | tanstack-react-query (forks) | -5 MB, lower in 7/10 (-5 MB)     | 54 → 48 MB, lower in 10/10      | +0.1% (+0.9%)                |
  | tldraw-editor (threads)      | +5 MB (+3 MB)                    | 49 → 48 MB                      | -1.7% (+3.3%)                |

  All runs passed the same tests, and the times are ties. tanstack-react-query's and tldraw-editor's PSS changes are inside the A/A spread. antd's A/A ranged from -55 to +120 MB, so its gain rests on the huge pages and the 8 lower rounds; its heaviest file holds 45-49 MB of Rust (t859). The huge pages left on head aren't native-dom's: in a tanstack-react-query run only pnpm's own process (24 MB) and Vitest's main process (18 MB) held any, and in a threads pool Rolldown's mimalloc shares the workers' process. t859's -37 and -56 MB on these two suites with `MIMALLOC_ALLOW_THP=0` came mostly from those. The scripts and data are on the `wip/perf-2-t860-research` branch (`96ca08d`, `research/t860/`).

## Reporting native memory to V8

V8 sees only the wrappers, so a growing store would not bring a collection sooner, and freed trees would wait for a major GC scheduled from V8's heap alone. Each `NativeDocument` reports an estimate of its nodes' native memory with `napi_adjust_external_memory`:

- 280 B per live slot, measured at 265-277 B of RSS growth minus JS heap growth per node. Retired slots count as live, since they keep an 80-byte record, and free slots count their 80 bytes.
- 190 B more once the document has a style engine, for style entries averaged over its nodes.
- The heap bytes of text, comment and attribute values, from a running count (`string_bytes`). Inline strings count nothing, and a removed `<pre>` with 20 KB of text counts 20 KB.

- **When.** At the start of node-creating N-API calls, right after `reclaim_detached`, and only when the estimate moved by 256 KB (about 550-900 nodes), so the extra call runs about once per thousand nodes. The finalizer gives back whatever was reported.
- **Observing it.** `reportedExternalMemory()` returns the document's reported bytes. Node 22's `process.memoryUsage().external` and `v8.getHeapStatistics().external_memory` don't include them, though V8 schedules collections by them.
- **Not covered.** Stylesheets and the stylist (about 1.5 MB per document for Vuetify), layout's boxes, and the link and held-bitmap chunks.
- **Effect.** At d1494fd, a trace of 40k `innerHTML` replacements with queries and no forced GC peaks at 379 MB of RSS (591 MB without reporting). Real-world suites stayed within A/A noise, since their workers keep few nodes.
- **Limit.** V8 collects once external memory grew by its soft limit (64 MB) since the last mark-compact, so up to that much of removed trees waits.

## Runtime tables that outlive a node or a window

Module-level tables outlive every window, and a Jest or `isolate: false` worker runs many files in one process, so each of these holds only what a page can still observe:

- **Layout observers.** `ResizeObserver`s and `IntersectionObserver`s are kept by their targets' document and go with its window, so an undisconnected one doesn't keep a closed window alive.
- **Mutation observers.** Registrations live with the observed node (`mutation.ts`): a node keeps its observers alive and an observer holds its nodes weakly, and each document lists its registered nodes weakly, so an observer of one document costs another nothing. A process-wide observer set would never let observers be collected, and made `appendChild` 4x and `textContent` 12x slower in every document. A document records which record types its observers want (`_mutationMask`), so an attribute write nobody observes skips the lookup (d547f1a). When they watch one node and no transient registration exists, it also keeps that node's id and a `WeakRef` (`_mutationSingleId`), so a mutation checks that one node instead of iterating the document's observed nodes (1e8b44d).
- **Shadow roots, script animations, `{ signal }` listeners, form named properties.** Each table holds its entries weakly or drops them with their owner, so a gone host, target, listener or form doesn't stay.

Closing a window drops the document's native style and layout engines, most of its native memory ([performance.md](performance.md#closing-a-window)).
