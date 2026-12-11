# Node lifetime: freeing removed nodes

Chromium frees a node once nothing reaches it, and so does native-dom's store. Without
that, a test file that renders and unmounts keeps every node it ever made: 344-557 B of
RSS per churned node, and 11.1 KB per `innerHTML` replace of a 13-element component,
when slots were never reused and wrappers never let go.

## What may free a node

A removed subtree is freed when nothing can reach it:

- no node in it (shadow trees and template contents included) is **held** by the
  runtime: it has a wrapper, or the runtime keeps its id past the current call;
- no live range has a boundary point in it and no `NodeIterator` uses it;
- it is still a root: no parent, not a shadow root, not template contents;
- it isn't the document, its document element, head, body or `:target`.

Identity is unchanged: a node with a wrapper is never freed, so the same node
always has the same wrapper. The document holds the wrappers of detached trees
weakly, so a tree script no longer reaches loses its wrappers and is then freed
([Wrappers of detached trees](#wrappers-of-detached-trees)).

## How the runtime marks what it holds

The runtime marks each node it holds in a bitmap native-core shares like the link
mirror (`document/link_mirror.rs`): chunks of 1024 nodes, three bits each, exposed as
`Uint32Array`s (`heldChunk`). The first 32 words of a chunk mark wrapped nodes, the
next 32 pin nodes whose ids the runtime keeps without a wrapper, and the last 32 mark
wrappers held weakly (below). One array write sets
either: `TreeLinks.hold(id)` from `Document.#remember`, which every wrapper table write
goes through, and `TreeLinks.pin(id)` from:

- static node lists (`NodeCollection` over a `NodeIdRange` or an id array:
  `querySelectorAll`, `getElementsByName`, `fieldset.elements`);
- lazy event paths, whose ancestor ids are wrapped after listeners ran;
- id loops that run user code before wrapping (`upgradeCustomElementsInSubtree`,
  `_formControlIds`) and a custom element constructor's element before `super()`.

The runtime clears a wrapper mark when the wrapper is collected (below), and a pin when
its last holder lets go ("Counted pins", below). A bitmap chunk costs 384 bytes per 1024 nodes, so marking doesn't load the
24-byte link records of nodes the runtime never traverses. The runtime enables freeing
(`enableNodeFreeing`) once its first bitmap chunk loads; without external buffers
freeing stays off and nothing changes. A cloned store starts with freeing off, since
it has no marks.

## When the store frees

A removal only records the detached root. `reclaim_detached` checks and frees the
recorded roots at the start of the N-API calls that create nodes (`create*`,
`cloneNode`, `innerHTML` and fragment parsing, `textContent`, the append-with-init
calls), so the new nodes take the freed slots. Between N-API calls no native
algorithm is midway through a move, so a node detached and inserted again (a move,
the parser's adoption agency) is never freed in between. The parser takes freed slots
too, so `innerHTML` churn reuses the slots it frees.

Freeing drops the node record (its atoms, attribute list and strings), its entries in
the id, class and tag indexes and the store's side tables, the style engine's entry
and layout's box index, and zeroes its mirror links and mark. Reclamation counts freed
nodes by index key as it visits the batch. Each affected list then drops its freed ids
in one pass from the end, where recent nodes are, preserving the other ids' order.
Nodes a parse made and left without a parent (a fragment parse's context element)
are freed like removed ones.

Live range boundaries and node iterators record their positions in their node's index
list. Releasing one swaps the last entry into the vacated position and updates that
entry's position. Releasing many objects that share a node takes linear time in the
number of objects released.

With a `:has()` rule and a style engine, removed nodes wait for the next style flush,
whose `:has()` invalidation reads their style entries. Churn under one parent
(`el.textContent = n`) logs one change however long it runs, so the style log never
overflowed and nothing was freed until a style read (299,646 of 300,000 text nodes kept).
Once 4,096 removed roots wait, the store marks the style log overflowed, which makes the
next flush restyle the whole document without the removed entries, and frees them: a
full restyle once per 4,096 removals at most, as when the log itself overflows at 16,384
changes.

A removed tree that script keeps isn't freed, but its style entries go at the end of the
first flush that finds it out of the document (`forget_left_trees`): its computed
styles, synced attributes and parsed `style` attributes. The runtime reads no styles of
disconnected elements, and Chromium drops a removed element's computed style too. A
flush skips a parent that left the document itself, so a child removed from it before
then is found through the parent's entry, whose synced children still list it. Until
then, VS Code's browser tests ended with 5,004 removed elements holding styles, about
26 MB of native memory.

Each flush also collects the rule tree (`maybe_gc`, as Servo's layout does after a
restyle): a rule node no style uses waits on the tree's free list, holding its
declarations (a replaced `style` attribute, a removed sheet's rules), until a
collection. Without one, the document kept every rule node it had ever matched: about
19 MB at the end of the same tests.

A style rule's or keyframe's `style` object reads the sheet's declaration block in place
and copies it only on its first write (`Declarations::block`). Reading `rule.style` used
to copy the block, and the copy lived as long as the object: VS Code's tests kept 22,782
of them, and reading in place left 3.7 MiB less at the end, at no measurable time cost.

The cache of parsed sheet contents keeps entries no sheet uses for the next test file
while their estimated memory totals 2 MB at most (`UNUSED_BUDGET`), the oldest going
first. An entry counts six times its text plus 256 bytes: key text and parsed contents
took about six times the text (VS Code's product sheets, 3.66 MB of text, held 22 MB).
Counting only the text let unused entries keep about six times the budget; counting the
memory left 8.3 MiB less at the end of the same tests, with no measurable time cost from
the sheets parsed again.

A large batch gives back what freeing left unused. Scratch buffers with capacity above
4,096 entries are dropped after the batch. A batch of 4,096 or more frees shrinks an
index table that is less than a quarter full, and, when at least half the arena is free,
drops the free slots at its end, if there are 4,096 or more, and returns the allocator's
freed pages to the OS (`mi_collect`, 0.5 ms after 800,000 nodes; mimalloc otherwise
purges them only on later allocator calls). An emptied 800,000-node store went from
+306 MB over its start to +19 MB (`p18-mem2.mjs shrink`, release binding with layout).

## Ids

A JavaScript node id is a Smi: the low 24 bits are the slot index plus one and the
bits above them the generation minus one (`NodeId::to_js_number`). Generation 1 is
`index + 1`, as before. Freeing advances the slot's generation, so a stale id names
no slot and fails, and an id is never handed out twice: a slot inside the Smi range
retires at generation 128 instead of reusing a number. A retired slot keeps its empty
80-byte record, so steady churn still grows the store by one record per 128 reuses
of a slot (about 20 bytes per `innerHTML` replace of a 31-node component, from about
2.9 KB). Slots past 2^24 - 1 use the
wide form `generation * 2^32 + index`, aren't mirrored, and count as held.

Dropping the arena's free tail keeps each dropped slot's generation, a byte per index
(`ReleasedGenerations`), so a slot appended at that index later continues from it: an id
of a freed node never names a new one, and each index keeps the reuses it had left. The
table goes once the arena grows past it. Starting every appended slot at the highest
dropped generation instead made one hot slot (a counter's text node) age every later
slot, so a list rendered again and again retired its slots after a few renders and grew
the arena by the whole list. A retired slot, or one at generation 128, ends the tail, so
appended slots keep Smi ids.

## Raw ids the runtime keeps (audit at ba1598c)

| Holder                                                                                                                                   | Covered by                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Node[NODE_ID]` / `_nativeId`                                                                                                            | the wrapper's mark                                                                                                                                                                                                                                                                                                                                               |
| `#documentNodeId`, `#documentElementId`, `#headId`, `#bodyId`                                                                            | native pins the store's document, element, head and body; the runtime re-derives its copies after tree changes before using them                                                                                                                                                                                                                                 |
| `#selectorFocusIds`, web animation targets, control and custom states, shadow sheet owners                                               | taken from wrappers                                                                                                                                                                                                                                                                                                                                              |
| `#selectorTargetId`                                                                                                                      | native pins `:target`                                                                                                                                                                                                                                                                                                                                            |
| live ranges, `NodeIterator`                                                                                                              | native: live boundaries and iterator nodes pin their subtree                                                                                                                                                                                                                                                                                                     |
| static node lists (`NodeIdRange`, id arrays)                                                                                             | `pin` while the list's pin group lives; the list also holds its context node's wrapper (below)                                                                                                                                                                                                                                                                   |
| lazy event paths (`lazyEventPaths`)                                                                                                      | `pin` per dispatch, when it skips wrappers                                                                                                                                                                                                                                                                                                                       |
| `upgradeCustomElementsInSubtree`, define()'s upgrade candidates, `_formControlIds`, construction stack id                                | `pin` before user code runs, until the next microtask checkpoint                                                                                                                                                                                                                                                                                                 |
| query, `closest`, `matches`, `contains`, `compareDocumentPosition` and tag name caches; live collections' `#cachedIds`; `ancestorIdSets` | gated on the mutation or tree version. A freed node was removed, which changed the version, and nodes reachable from a held node are never freed. Ids never repeat, so equality checks can't alias.                                                                                                                                                              |
| `#namespaces`, `#localNames`, `#prefixes`, `failedCustomElements`                                                                        | never pruned. Ids never repeat, so a stale entry can't apply to a new node. Only names the wrapper and the store's namespace code can't carry get an entry: prefixes, mixed-case SVG and MathML names (`clipPath`), namespaces outside HTML, SVG and MathML, and custom elements built before their wrapper. Entries for such elements stay after they are freed |
| `clone-state.ts`, `layoutHitTest` results                                                                                                | wrapped in the same call                                                                                                                                                                                                                                                                                                                                         |

Nothing keeps an element with a custom element name that has no definition yet, such as
a test's `<child-stub>`: `define()` asks the store for its upgrade candidates by name, in
shadow-including tree order (`customElementCandidateIdsNamed`), and pins them while the
constructors run. A registry list of such elements waiting for their definition kept
every one that a replace-all (`innerHTML`, `textContent`, `replaceChildren()`) removed,
about 1.2 KB each.

Two assumptions changed with slot reuse:

- ids no longer follow creation order. `rendering.ts` (`activeSheets`) picks the
  preferred style sheet set by the smallest owner id, which can now pick a later
  sheet's title when its owner took a freed slot.
- Adoption releases the old copy's ids as if their wrappers had been collected
  (`_wrapperAdoptedAway`), so the old store frees that copy unless a pin, live range or
  iterator holds it. Its wrapper entry used to keep the copy, and the wrapper, for the
  old document's life.
- Nothing an adopted node keeps may hold its old document: holding it kept every
  document a node was moved out of alive, with its tree and store (one per DOMPurify
  sanitize). Caches that check which document they were filled in (collections'
  cached ids and named index, `tagName`, `DOMTokenList`, live `NamedNodeMap`s, a
  `<link>`'s sheet check, an `<input>`'s type, a `<select>`'s options) compare `Document._serial`, a number no other document has,
  and lists with an owner follow the owner's document. Adoption gives the element's
  `Attr` nodes the new document (`adoptAttributeNodes`), as the DOM's adopt steps do.

## Wrappers of detached trees

The document keeps its wrappers in an array by slot index (`#wrappers`; a wrapper
whose id differs is another node's, ids past the mirrored range go in a `Map`, and
wrappers adopted into another document stay under their old id in a `Map` of
`WeakRef`s, for static lists pinned before the adoption). A wrapper of a connected node is held strongly. A
detached tree's wrappers move to a group (`wrapper-groups.ts`) the document holds
weakly: the group holds the tree's wrappers, each of them holds the group
(`Node[LIFETIME_GROUP]`), and the document keeps a `WeakRef` to the group and each
wrapper's position in it. So a tree keeps all its wrappers, with their expandos,
listeners and per-element state, while script reaches any of them, and loses them
together. When the group is collected, a `FinalizationRegistry` callback queues its ids,
and one `releaseWrappers` call per batch clears their wrapper marks and records their
trees for `reclaim_detached`, which frees them at the next node-creating call.

- **Sweeps.** Every 4096 wrappers made, or sooner once the store's strings grew by 4 MB
  since the last sweep (`wrapperSweepDue`, asked every 64 wrappers), so removed elements
  holding large text don't stay strong for 4,096 wrappers (80 MB at 20 KB each),
  `_sweepDetachedWrappers` asks native-core for
  the detached trees recorded since the last sweep (`detachedWrapperTrees`: roots removed
  while held, and nodes created by script) that nothing but wrappers keeps: a tree with
  a pinned node, a live range or a node iterator in it is left strong. It returns each
  tree's wrapped ids, and the runtime groups the tree's wrappers. A tree whose only
  wrapper is the root itself, as a node created or removed alone mostly is, skips the
  group object: the document refers to and registers that wrapper directly, and gives it
  a group when another wrapper joins it. Browser mode's `cdp()` `HeapProfiler.collectGarbage`
  sweeps the document, then collects in a later task (the sweep's `WeakRef`s keep their
  wrappers until its job ends), so a removed node nothing reaches goes in one call, as in
  Chromium.
- **One state per tree.** A tree's wrappers are all strong or all in one group (groups
  joined in one tree link to each other and die together), so the state of any wrapper is
  the tree's. A wrapper made for a node in a grouped tree joins the group: `_wrap` walks
  to the nearest wrapped ancestor through the link mirror, and native-core lists the
  tree's wrapped nodes (`wrappedNodesInTree`) when no ancestor has a wrapper, as for
  template contents. A shadow root attached to a grouped host joins it.
- **Insertion.** Every insertion method checks the parent and the inserted node
  (`#assertInsertable`, `_keepTreesForInsertion`). Into a grouped parent, the inserted
  tree joins the parent's group, as a detached tree being built does (a grouped node's
  group links to the parent's; a strong node rooting its own tree joins with its
  wrappers, listed by `wrappedNodesInTree`; a text node made from a string joins in
  `#toNode`). Otherwise a grouped node, or one moved out of another tree, goes back to
  strong entries, since its tree is joining another, possibly connected, one, and a later
  sweep groups it again if it is detached. Regrouping a tree on every insertion made
  testharness's detached results table quadratic (Range-set.html timed out).
- **Group marks.** A wrapper the document holds weakly also has a third mark bit, so the
  sweep skips candidates whose tree is grouped without walking it.
- **Static lists.** A static list pins its nodes but holds no wrappers, so one made on a
  tree a sweep already grouped would let the group go while it still names the nodes, which
  would come back as new wrappers without their expandos and listeners. The list holds the
  node it was made from (`querySelectorAll`'s receiver, a fieldset, a table's rows), whose
  wrapper holds the group (`NodeCollection`'s `keep`).
- **Live lists.** A live list holds its root's wrapper (`owner`) and reads the root's
  current id and document on every read, so the tree stays while the list does and the list
  follows its root into another document. `getElementsByTagName(NS)` closed over the root's
  id alone, and threw `invalid node id` once the tree's wrappers were collected.
- **One store per document.** `document.open()` and the first `write()` erase the
  listeners of the document, its connected nodes and its window, remove its children as
  script would, and parse into the same store (`parseHtmlDocumentInto`), as Chromium keeps
  the document. The old nodes keep their ids and wrappers, detached; replacing the store
  made each old wrapper name whatever node of the new document took its id. An opened
  document stays empty until `write()` or `close()`, which gives it `html`, `head` and
  `body`.

Measured on the churn probe (`research/browser-mode/scripts/perf/t73/churn.mjs` on the
research branch, release binding, Node 22, base 05adf0b, 4 interleaved rounds): a
framework-style mount and unmount of a 31-node tree, every node wrapped, kept 8.6 KB
of JavaScript heap per operation and now 0.5 KB, at the same time per operation; a
created and dropped element 285 B and now 37 B, but 0.7 µs slower (1.96 to 2.70 µs:
its group registration and its freeing, which base skipped). Peak memory in browser
mode fell 20% on bits-ui (1583 to 1271 MB) and stayed level on Vuetify.

## Nodes made by constructors

`new Text()`, `new Comment()` and `new ProcessingInstruction()` store their wrapper, as
`createTextNode()` does: the tree hands back the same object, and the node, marked as held,
isn't freed while script holds it. The interface objects are shared by every window, so the
constructor can't name its window. The document is the global `document` when it is a
native-dom one, else the window whose globals a test environment installed
(`createWindowGlobals`; Jest runs tests in a vm context, so the runtime's
`globalThis.document` is unset there), else the newest open window; a new window is made
only when none is open. Making one per call cost 543 µs and 47 KB of RSS (t254, at
09aaeff); `new Text()` now costs what `createTextNode()` does, about 2 µs and 0.57 KB of
RSS per create, append and remove. With several windows open and no global `document`,
the newest one wins, including a window the runtime made for itself (a cloned document's,
DOMParser's, a frame's); inserting the node elsewhere adopts it. Chromium gives each window
its own constructors; per-window classes would break `Text.prototype` identity across
windows.

## Counted pins

A pin counts its holders: `TreeLinks` keeps a `Uint16Array` of counts
per held chunk next to the bits, allocated when the chunk's first node is pinned, and the
pin bit is set while the count is above zero. A count that reaches 65535 stays, so the node
stays pinned for good. Holders release their pins in two ways:

- **Collected holders.** A static list pins its ids with `pinForList` into a pin group,
  which the list holds and which is registered in a `FinalizationRegistry` with the id lists
  it pinned (a `NodeIdRange` stays valid: a published query result is never written again).
  Once every list of the group is collected, its ids are unpinned. The lists made in one
  task at one mutation version share a group, up to 64 id lists, and a result range that
  repeated queries share is pinned once: a registration per list was about 650 ns of a
  1.1 µs one-match `querySelectorAll`. A list then keeps the nodes of the other lists of its
  group pinned until it is collected, and with them the trees they are removed in.
- **Brief pins.** Id loops that run user code before wrapping, a custom element
  constructor's element, and a lazy event path's skipped ancestors pin with `pinBriefly`:
  the ids are unpinned at the next microtask checkpoint. No microtask runs while the
  runtime's call is on the stack, so the pins cover every constructor, handler and
  listener it runs. An event path is pinned again by each dispatch that reuses it from the
  document's cache (composed events share it while the document has no shadow root, the
  path being the same). Only dispatches resolve its skipped entries, and the cache is reused
  only at the mutation version it was made at, when nothing in the target's tree can have
  been freed. Pinning the path while it lived made a cycle: the cache keeps the path, whose
  pins keep the tree, whose wrappers the document then holds strongly. The document drops
  the cache at the next mutation (a `Map` by target, up to 256 paths), so a removed node
  doesn't keep its former ancestors' wrappers; a per-target cache did, for as long as the
  target lived. `textContent` values are cached the same way, until the next tree change.

The last unpin of a node clears its bit and queues its id. One `releasePins` call per
microtask checkpoint hands the ids to native-core, which records each one's detached root
(once per batch, looking up shared ancestors once) for `reclaim_detached` and for the next
wrapper sweep, as removing it again would: a tree with no wrappers left is freed at the
next node-creating call, one with wrappers is grouped by the next sweep and freed once
they're collected. Ids in the document's tree are skipped.

A removed tree whose root has no mark goes only to `reclaim_detached`, so one with a wrapper
below its root (an `innerHTML` tree removed after script touched one of its nodes) used to
stay strong for good: the sweep never saw it. A reclaim that fails on a root still detached
now hands it to the next sweep too.

One `FinalizationRegistry` serves every store, and each entry names the `TreeLinks` it
pinned in, so a replaced store's old holders release into the old store. A registry per
store didn't work: when one was collected with its document while its entries were due,
every registry's cleanup in the process, the wrapper groups' included, stopped for good,
about half the time under CPU load (Node 22.23; `runtime-node-lifetime.test.ts` under
`pnpm -w test`). The document's wrapper-group registry is still per document; it didn't
stall these tests at the base commit, but it may be exposed to the same failure.

Measured against 62c69e4 (release binding with layout, Node 22; data in
`research/browser-mode/data/2026-11-29-t76/` on the research branch): JS heap kept
after collection fell from 7980 to 1108 B per `innerHTML` replace of a queried and touched
31-node component, and from 8426 to 363 B per mount, query and unmount. reka-ui's
`contract.test.ts` passes under a 300 MB old-space cap, where base runs out of heap. Freed
trees go only when V8 runs a major GC, which can come late: without one, peak RSS of the
touched-component churn rose from 13.1 to 15.2 KB per replace (the trees' wrapper groups wait
for the collection), and with a full collection every 5000 replaces it stayed at 280 MB
against base's 560 MB. Reporting native memory to V8 (below) brings that collection sooner.

## Reporting native memory to V8

V8 sees only the wrappers, so a store growing with nodes brought no collection sooner, and
the freed trees of the sections above waited for a major GC that V8 scheduled from its own
heap alone. Each `NativeDocument` reports an
estimate of its nodes' native memory with `napi_adjust_external_memory`: 280 B per live
slot (measured at 265-277 B per node of RSS growth minus JS heap growth, for script-created
`div`s and parsed components alike), plus 190 B once the document has a style engine (a
styled component's style entries, averaged over its nodes, text nodes included). Retired
slots count as live; they keep an 80-byte record, and free slots count their 80 bytes too.
The heap bytes of text, comment and attribute values are added as they are: the store
keeps a running count (`string_bytes`, adjusted where a string is created, written in
place or freed; inline strings up to 24 bytes count nothing), since a removed `<pre>`
with 20 KB of text costs 20 KB the per-node average doesn't see.

- **When.** At the start of the N-API calls that create nodes, right after
  `reclaim_detached`, so growth is reported at the next creating call and frees at once. A
  report is made only when the estimate moved by 256 KB (about 550-900 nodes) since the
  last one, so these calls make the extra N-API call about once per thousand nodes, and
  nothing else on the hot paths changes. Parsing a whole document reports once. The
  document's finalizer gives back whatever it reported.
- **Observing it.** `reportedExternalMemory()` returns the document's reported bytes.
  Node 22's `process.memoryUsage().external` and `v8.getHeapStatistics().external_memory`
  don't include them, though V8 schedules collections by them.
- **Not covered.** Stylesheets and the stylist (about 1.5 MB per document for Vuetify),
  layout's boxes, and the link and held-bitmap chunks (shared as external array
  buffers). Nodes the runtime defers (`pending-element-init.ts`)
  have no native record until they need one.
- **Effect.** Measured on d1494fd with and without the change, release bindings with
  `layout`, interleaved with an A/A control. A trace of 40k
  `innerHTML` replacements with queries, no forced GC: peak RSS 591 to 379 MB, JS heap 348
  to 144 MB, scavenge time 439 to 337 ms, mark-compacts 3 to 6 (22 to 36 ms). Churn probes
  that free trees: RSS per operation down 21-82% (`innerHTMLQuery` 6.6 KB to 1.2 KB); the
  others level. Real-world suites (react-query, solid-query, nuxt-ui, Ariakit; 12 profiled
  runs per side) and browser mode: own cost and peak PSS within the A/A noise, except
  bits-ui's browser-mode peak, 1624 to 1283 MB. Their workers keep few nodes, so the
  estimate rarely reaches V8's limit.
- **Large strings.** Churning `<pre>` elements with 20 KB of text each (`p19-bigtext.mjs
  20 12000`, no forced GC) held +402 MB of RSS before string bytes were reported and the
  sweep counted them, +132 MB after (100 KB each: +604 MB at 2,550 iterations, +248 MB
  after 3,000). The rest is V8's: it collects once external memory grew by its soft limit
  (64 MB) since the last mark-compact, so up to that much of removed trees waits, besides
  the JS heap the strings passed through.

## Runtime tables that outlive a node or a window

Module-level tables outlive every window, so what they hold strongly stays for the process,
and a Jest or `isolate: false` worker runs many files in one process. Each of these holds
only what a page can still observe (the audit's reproductions, t255 and t254, F07):

- **Layout observers.** The `ResizeObserver`s and `IntersectionObserver`s that layout
  re-checks after mutations are kept by their targets' document. An observer leaves when its
  last target is unobserved and the document's entry goes when its window closes, so an
  observer nobody disconnected doesn't keep a closed window (about 30 KB of JS heap and its
  store) alive.
- **Mutation observers.** Registrations live with the node they observe, as the DOM's
  registered observer lists do (`mutation.ts`, F09): a node keeps its observers alive, an
  observer holds its nodes weakly, so an observer nobody disconnected goes with its node.
  Each document lists its registered nodes weakly, null while it has none; that is the check
  every mutation path makes, so an observer of one document (Testing Library's `waitFor`
  observes `document`) costs another nothing, and matching never compares nodes of two
  stores. A record is built only for an observer that wants it. A node removed from an
  observed subtree gets a transient registration until the next delivery, held strongly as
  Chromium holds it; with one registered node matching checks it directly, with more it walks
  the target's ancestors, so transients piling up before a checkpoint don't slow every
  mutation. There was a process-wide set before: observers were never collected (about 3 KB
  each with their element), and one observer anywhere made `appendChild` 4x and
  `textContent` 12x slower in every document. With an observer on the same document, as
  `waitFor`'s, a microbenchmark that yields every 100 mutations is about 10% slower on
  `appendChild`, `setAttribute` and `textContent` than on `2a50ca0` (release layout binding,
  A/A spread 14-25%), mostly the transient registration each removal now makes; `innerHTML`
  and peak RSS are level.
- **Shadow roots.** The roots whose sheets are pushed to Stylo are held weakly; a host that
  is gone takes its root with it. Stylo drops a root's cascade data when the store frees the
  root's slot.
- **Script animations.** A document's set of animations holds them weakly and each target
  holds its own, so a removed element that is gone takes its animations with it, while one
  that is reinserted still has its fill. The list of animations a style read applies, kept
  until the tree changes, holds them weakly too: it outlives the tree it was made for until
  the next read, which may never come. An animation that finishes without fill leaves the
  set at once. The finish timer keeps the Node process alive only while script waits for the
  end (it read `finished`, listens for `finish` or set `onfinish`), as Chromium keeps such an
  animation alive; closing the window clears it.
- **`{ signal }` listeners.** The abort listener a `signal` option adds is removed with its
  listener (`removeEventListener`, a `once` listener's run) and holds the registration
  weakly, so a long-lived signal keeps neither a removed listener nor a target that is gone.
  Its record lives in a side table, so listeners without a signal pay nothing.
- **Form named properties.** The getter each control name gets, shared by every form, is
  cached weakly and forgotten once no form has the property.

## Links stored twice

Links stay stored twice, in the node record and in the mirror. Storing them once was
decided not worth it: per worker, node storage
(native heap outside V8) is about 5-10 MB on the real-world suites, against jsdom's 4-5
MB, and storing links once would save about 20 B per node, about 2 MB per 100k live
nodes. Where native-dom's peak memory is above jsdom's or happy-dom's, the excess is
elsewhere.
