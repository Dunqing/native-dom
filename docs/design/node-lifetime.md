# Node lifetime: freeing removed nodes

Removed nodes used to stay in the native store for the life of the document:
`insert_node` never reused a slot, and the runtime's wrapper table never let go of
a wrapper. A test file that renders and unmounts kept every node it ever made
(t48: 344-557 B RSS per churned node; t47: 11.1 KB per `innerHTML` replace of a
13-element component). Chromium frees a node once nothing reaches it, so the store
now does too (2026-11-29, t56; t48 designs 1 and 6).

## What may free a node

A removed subtree is freed when nothing can reach it:

- no node in it (shadow trees and template contents included) is **held** by the
  runtime: it has a wrapper, or the runtime keeps its id past the current call;
- no live range has a boundary point in it and no `NodeIterator` uses it;
- it is still a root: no parent, not a shadow root, not template contents;
- it isn't the document, its document element, head, body or `:target`.

Identity is unchanged: a node with a wrapper is never freed, so the same node
always has the same wrapper. Wrappers are still never released (see "Not done yet").

## How the runtime marks what it holds

The runtime marks each node it holds in a bitmap native-core shares like the link
mirror (`document/link_mirror.rs`): chunks of 1024 nodes, one bit each, exposed as
`Uint32Array`s (`heldChunk`). It sets the bit with `TreeLinks.hold(id)`, one array
write, from:

- `Document.#remember`, which every wrapper table write goes through, and
  `_storeWrapper`;
- static node lists (`NodeCollection` over a `NodeIdRange` or an id array:
  `querySelectorAll`, `getElementsByName`, `fieldset.elements`);
- lazy event paths, whose ancestor ids are wrapped after listeners ran;
- id loops that run user code before wrapping (`upgradeCustomElementsInSubtree`,
  `_formControlIds`) and a custom element constructor's element before `super()`.

A bitmap chunk costs 128 bytes per 1024 nodes, so marking doesn't load the 24-byte
link records of nodes the runtime never traverses. The runtime enables freeing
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
and layout's box index, and zeroes its mirror links and mark. Index lists drop
freed ids with one pass when many go at once, otherwise by searching from the end,
where recent nodes are. Nodes a parse made and left without a parent (a fragment
parse's context element) are freed like removed ones.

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

## Raw ids the runtime keeps (audit at ba1598c)

| Holder                                                                                                                                   | Covered by                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Node._id` / `_nativeId`                                                                                                                 | the wrapper's mark                                                                                                                                                                                  |
| `#documentNodeId`, `#documentElementId`, `#headId`, `#bodyId`                                                                            | native pins the store's document, element, head and body; the runtime re-derives its copies after tree changes before using them                                                                    |
| `#selectorFocusIds`, web animation targets, control and custom states, shadow sheet owners                                               | taken from wrappers                                                                                                                                                                                 |
| `#selectorTargetId`                                                                                                                      | native pins `:target`                                                                                                                                                                               |
| live ranges, `NodeIterator`                                                                                                              | native: live boundaries and iterator nodes pin their subtree                                                                                                                                        |
| static node lists (`NodeIdRange`, id arrays)                                                                                             | `hold` when the list is made                                                                                                                                                                        |
| lazy event paths (`lazyEventPaths`)                                                                                                      | `hold` when a path skips wrappers                                                                                                                                                                   |
| `upgradeCustomElementsInSubtree`, `_formControlIds`, construction stack id                                                               | `hold` before user code runs                                                                                                                                                                        |
| query, `closest`, `matches`, `contains`, `compareDocumentPosition` and tag name caches; live collections' `#cachedIds`; `ancestorIdSets` | gated on the mutation or tree version. A freed node was removed, which changed the version, and nodes reachable from a held node are never freed. Ids never repeat, so equality checks can't alias. |
| `#namespaces`, `#localNames`, `#prefixes`, `failedCustomElements`                                                                        | never pruned. Ids never repeat, so a stale entry can't apply to a new node; entries for freed unwrapped clones stay (a small leak)                                                                  |
| `clone-state.ts`, `layoutHitTest` results                                                                                                | wrapped in the same call                                                                                                                                                                            |

Two assumptions changed with slot reuse:

- ids no longer follow creation order. `rendering.ts` (`activeSheets`) picks the
  preferred style sheet set by the smallest owner id, which can now pick a later
  sheet's title when its owner took a freed slot.
- Adoption leaves the old store's wrapper entry, which keeps the old copy held, as
  before.

## Not done yet

- **Wrappers are never released.** A node whose wrapper JavaScript dropped stays,
  with the wrapper, as before. Frameworks wrap every node they create, so most
  render/unmount churn needs wrappers of detached subtrees held weakly (t48 design 1
  stage B): a detached tree's wrappers kept by one group object they all point to,
  the document holding the group weakly and freeing the tree when it is collected.
- Links are still stored twice (the node record and the mirror), and the wrapper
  table is a `Map`, not a dense array (t48 designs 2 and 6).
