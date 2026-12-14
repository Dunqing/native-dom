# Custom elements

How the runtime runs custom element reactions, where an element's definition lives, and
which elements it walks. The code is `packages/runtime/src/custom-element-lifecycle.ts`.

## Reactions run per operation

The HTML Standard's model, as Chromium 158 runs it: each element has a reaction queue,
and each running `[CEReactions]` operation has an element queue on the reactions stack. A
callback (connected, disconnected, adopted, attribute changed, form disabled, form reset)
or an upgrade goes to its element's queue, and the element to the element queue on top of
the stack. When the operation returns or throws, it pops its element queue and runs each
element's reactions in turn. So an operation inserts or removes every node first and runs
the callbacks after: `connectedCallback` of the first of several inserted nodes sees its
siblings, and a move runs each element's `disconnectedCallback` then its
`connectedCallback` before the next element's.

- The operations with a scope are those that can enqueue reactions for several elements:
  insertions and removals (`appendChild`, `insertBefore`, `replaceChild`, `removeChild`,
  `append`, `prepend`, `before`, `after`, `replaceWith`, `replaceChildren`, `remove`,
  `moveBefore`, `textContent`), markup setters (`innerHTML`, `outerHTML`,
  `insertAdjacentHTML`, `insertAdjacentElement`, a shadow root's or template's
  `innerHTML`), `cloneNode`, `importNode`, `adoptNode`, `define()` and `upgrade()`. They
  enter it only once any registry has a definition (`customElementsDefined()`), so pages
  without custom elements pay one boolean read.
- A reaction enqueued with no operation scope on top of the stack (an attribute setter,
  `form.reset()`) runs at once, after the ones already in its element's queue. That is
  where Chromium's own scope around that call would run it, on return; the Standard's
  backup element queue (a microtask) is for enqueues outside any script call, which the
  runtime has none of.
- Script that runs as a reaction or a constructor sits behind a barrier on the stack, so
  its own DOM calls run their reactions as they return, not when the outer operation ends.
  Event listeners and scripts run during an operation (a `focusout` during a removal) don't
  have one: their attribute changes run at the end of the operation. Recorded as a gap.

## The definition is on the element

An element in the "custom" state keeps its definition (`customElementDefinitionOf`), set
when its constructor succeeds or `new MyElement()` creates it. Callbacks come from it
wherever the element moves (another document, one without a registry), and only the
callbacks the definition captured at `define()` run, as in Chromium; one added to the
prototype later does not. A failed or unfinished construction never sets it, so the state
checks need no registry lookup by name, `is` attribute read or template check: an
attribute setter on an element that observes no such attribute takes the setter's fast path
without the three napi calls those cost.

## Walks visit candidates from the store

Insertion, removal, moves, `innerHTML`'s replaced children, `upgrade()`, clone's upgrades
and `form.elements`' custom controls visit only `customElementCandidateIds` from
native-core: the shadow-including inclusive descendants whose local name has a `-` or that
have an `is` value or attribute, in shadow-including tree order. A subtree of plain markup
under one custom element costs one native walk and one wrapper, not a wrapper per node.
Removals visit only candidates that have a wrapper: an element becomes custom through its
wrapper. A document that adopted custom elements keeps the wrapper walk, because adoption
leaves a host's shadow tree in the old document's store.

## Parsed elements are upgraded by reactions

Chromium's fragment parser creates elements un-upgraded and enqueues their upgrades, which
run when the markup setter returns (in tree order: constructor, attribute callbacks,
`connectedCallback`, then the next element). The store parses markup straight into the
tree and the runtime makes wrappers when they are first read, so the markup setters and
connected insertions wrap parsed candidates without construction and enqueue their
upgrades. A constructor that throws or returns another object then fails as an upgrade
does: the error is reported and the element keeps the definition's prototype, undefined.
Elements the document parser made, and markup parsed into detached trees by other means,
are still constructed when first wrapped.

An element without a wrapper is one the parser made (createElement() wraps its element),
so its `is` attribute is its is value. An `is` attribute set later on an element that
already has a wrapper is not, so inserting it doesn't upgrade it.

## Template contents (D12)

Chromium keeps template contents in a separate inert document, without a browsing
context or registry. The store keeps them in the main document (`content.ownerDocument ===
document`), and t258's decision D12 keeps it so: a separate contents document is not
planned. What it changes for custom elements is handled without it: nothing inside
template contents is upgraded, and a clone made in template contents keeps its custom
elements un-upgraded (wrapped without construction) until they are inserted where a
registry applies. `importNode(template.content, true)` upgrades, as the copy is in the
document.

## Scoped custom element registries

An element keeps the registry selected at creation when it moves within a document.
The parent can supply that registry as the options dictionary for `createElementNS`.
An absent option selects the document default. Explicit `null` leaves a candidate for
`initialize()`. A weak map holds the overrides so ordinary elements need no extra field.
Scoped registries track associated documents through weak references for late `define()`.
The native candidate scan supplies tree order and the runtime filters by registry identity.

Resolve a definition once when creating an element. Falling through to the parser's
wrapper lookup would let a same-name global definition construct an element whose scoped
lookup missed. During construction the active definition selects the registry before
`super()` returns. Direct construction outside that stack requires a global definition.
For fragment parsing, associate the new descendants before wrapping can run constructors.
Queue their reactions until the mutation completes so constructors see their final parent.
Template contents stay inert through template membership. They can upgrade on insertion,
unlike elements explicitly created with a null registry.
Initialization walks ordinary descendants and leaves nested shadow roots for their own
registries. Cloning preserves scoped associations, while an explicit import fallback
applies to source elements without a registry.

Declarative shadow roots with `shadowrootcustomelementregistry` still need the parser
to carry that flag into the runtime. Cross-document registry changes during a pending
upgrade and serialization of registry attributes also need further compatibility work.
