# Custom elements

How the runtime runs custom element reactions, where an element's definition lives, and which elements it walks. The code is `packages/runtime/src/custom-element-lifecycle.ts`.

## Reactions run per operation

The HTML Standard's model, as Chromium 158 runs it. Each element has a reaction queue, and each running `[CEReactions]` operation has an element queue on the reactions stack. A callback (connected, disconnected, adopted, attribute changed, form disabled, form reset) or an upgrade goes to its element's queue, and the element to the element queue on top of the stack. When the operation returns or throws, it pops its element queue and runs each element's reactions in turn. An operation therefore inserts or removes every node first and runs the callbacks after. `connectedCallback` of the first of several inserted nodes sees its siblings, and a move runs each element's `disconnectedCallback` then its `connectedCallback` before the next element's.

- The operations with a scope are those that can enqueue reactions for several elements: insertions and removals (`appendChild`, `insertBefore`, `replaceChild`, `removeChild`, `append`, `prepend`, `before`, `after`, `replaceWith`, `replaceChildren`, `remove`, `moveBefore`, `textContent`), markup setters (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `insertAdjacentElement`, a shadow root's or template's `innerHTML`), `cloneNode`, `importNode`, `adoptNode`, `define()` and `upgrade()`. They enter it only once any registry has a definition (`customElementsDefined()`), so pages without custom elements pay one boolean read.
- A reaction enqueued with no operation scope on top of the stack (an attribute setter, `form.reset()`) runs at once, after the ones already in its element's queue. Chromium's own scope around that call would run it there, on return. The Standard's backup element queue (a microtask) is for enqueues outside any script call, and the runtime has none.
- Script that runs as a reaction or a constructor sits behind a barrier on the stack, so its own DOM calls run their reactions as they return, not when the outer operation ends. Event listeners and scripts run during an operation (a `focusout` during a removal) don't have one, so their attribute changes run at the end of the operation. This is a known gap.

## The definition is on the element

An element in the "custom" state keeps its definition (`customElementDefinitionOf`), set when its constructor succeeds or `new MyElement()` creates it. Callbacks come from it wherever the element moves (another document, one without a registry). Only the callbacks the definition captured at `define()` run, as in Chromium, and one added to the prototype later does not. A failed or unfinished construction never sets it, so the state checks need no registry lookup by name, `is` attribute read or template check. An attribute setter on an element that observes no such attribute takes the setter's fast path without the three napi calls those cost: `setAttribute` with a definition present went from about 650 to 330 ns (330120a).

Wrapping an element reads its `is` attribute from native-core only when the name has no `-` and the registry has a customized built-in definition (`wrapper-factory.ts`, 95397747). Without one, only a hyphenated name can have a definition.

## Scoped custom element registries

An element keeps its registry when it moves within a document. Omitting the registry at creation selects the document default. Explicit `null` leaves the element available for `initialize()`. A weak map stores overrides so ordinary elements need no extra field. Scoped registries hold weak references to associated documents. A later `define()` scans candidates in tree order and filters by registry identity.

Creation resolves the definition once, since a second lookup while wrapping could run a same-name global constructor after a scoped lookup missed. During construction the active definition selects the registry before `super()` returns. Direct construction outside that stack requires a global definition.

Fragment parsing associates descendants before wrapping and queues upgrades until insertion completes so constructors see the final parent. Template contents can upgrade on insertion. Elements created with an explicit null registry stay unregistered. Initialization leaves nested shadow roots to their own registries. Cloning keeps scoped registry associations. `importNode()` with a `customElementRegistry` option assigns that registry only to elements that have none.

The parser still needs to pass `shadowrootcustomelementregistry` through to declarative shadow roots. Cross-document moves during pending upgrades and serialization of registry attributes also have gaps.

## Walks visit candidates from the store

Insertion, removal, moves, `innerHTML`'s replaced children, `upgrade()`, clone's upgrades and `form.elements`' custom controls visit only `customElementCandidateIds` from native-core. These are the shadow-including inclusive descendants whose local name has a `-` or that have an `is` value or attribute, in shadow-including tree order. A subtree of plain markup under one custom element costs one native walk and one wrapper, not a wrapper per node: connecting and removing 451 plain elements under one went from 3.2 ms to about 35 us, and `form.elements` with a definition present and 4,000 other elements from 3.2 to 0.3 ms (330120a). Removals visit only candidates that have a wrapper, since an element becomes custom through its wrapper. A document that adopted custom elements keeps the wrapper walk, because adoption leaves a host's shadow tree in the old document's store.

`define()` asks the store for the document's elements with that local name or `is` value (`customElementCandidateIdsNamed`), in shadow-including tree order. Rejected: a registry list of a pending upgrade closure per connected undefined element. Only `removeChild()` cancelled an entry, so every element `innerHTML`, `textContent` or `replaceChildren()` removed stayed alive for the window's life, about 1.2 KB each (4503f50).

## Parsed elements are upgraded by reactions

Chromium's fragment parser creates elements un-upgraded and enqueues their upgrades, which run when the markup setter returns (in tree order: constructor, attribute callbacks, `connectedCallback`, then the next element). The store parses markup straight into the tree, and the runtime makes wrappers when they are first read. The markup setters and connected insertions wrap parsed candidates without construction and enqueue their upgrades. A constructor that throws or returns another object then fails as an upgrade does: the error is reported and the element keeps the definition's prototype, undefined. Elements the document parser made, and markup parsed into detached trees by other means, are still constructed when first wrapped.

An element without a wrapper is one the parser made (`createElement()` wraps its element), so its `is` attribute is its is value. An `is` attribute set later on an element that already has a wrapper is not, so inserting it doesn't upgrade it.

## Template contents

Chromium keeps template contents in a separate inert document, without a browsing context or registry. The store keeps them in the main document (`content.ownerDocument === document`), and a separate contents document is not planned. What the separate document changes for custom elements is handled without it. Nothing inside template contents is upgraded, and a clone made in template contents keeps its custom elements un-upgraded (wrapped without construction) until they are inserted where a registry applies. `importNode(template.content, true)` upgrades, as the copy is in the document.
