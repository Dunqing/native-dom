# Dialogs and popovers

`<dialog>`, the popover API and invoker commands (`command`/`commandfor`) follow Chromium 158, checked case by case with Playwright. The code is `packages/runtime/src/top-layer.ts`, with focus and inertness in `html-interaction.ts`.

## State

- **Top layer in native-core.** `DocumentStore::top_layer` is one ordered list of modal dialogs and showing popovers, which `:modal` and `:popover-open` match (selector engine and Stylo's `MODAL`/`POPOVER_OPEN` states). It is empty until a test shows one. The removing steps drop entries inside a removed subtree (and auto popovers above a removed one) without events, so it never holds a removed node.
- **Per element, lazily.** The runtime keeps a dialog's or popover's previously focused element, invoker, pending toggle event and cancel bookkeeping in a `WeakMap` entry made the first time the element is shown, freed with the element.
- **Per document, lazily.** Documents that never showed a dialog or popover skip the input hooks (a `WeakSet` check). A document that showed a modal dialog pays one native call per focus check for inertness.

## Details

The code is `packages/runtime/src/dom/details-groups.ts`, with the attribute branches in `Element.setAttribute` and `removeAttribute`, and the toggle task in `top-layer.ts`.

- **Toggle.** Adding or removing `open`, by any attribute path, queues a `ToggleEvent` task. Changes before it runs coalesce into the first old state and the last new state. As in Chromium, which reposts the task, the event then comes after the toggles other details queued in the meantime.
- **Parser and cloning.** A details element they create open queues closed to open, as Chromium runs its attribute change steps for their attributes. The check runs once per parse or clone, not per element or attribute, to keep the parser's hot path as it was: a parse whose markup contains `<details` queries the parsed nodes for `details[open]`, and a clone queries the copy once its document may hold a details element (`Document._detailsFlags`).
- **Name groups** (the HTML Standard's "ensure details exclusivity"). Details elements with the same non-empty `name`, compared case-sensitively, in one tree form a group, and at most one of them is open. A shadow tree or a disconnected tree is a group of its own. Opening a member closes the open one, whose toggle comes after the opener's. A `name` change or an insertion that brings an open details into an open group closes it. Of several inserted together, the first stays open, as the DOM Standard inserts them one at a time. A parse counts as a fragment parse inserted afterwards: parsed members close against earlier parsed ones, then against the tree's, so the tree's open member stays open and the toggles come in Chromium's order. As in Chromium, which walks a tree root's descendants, a details element that is the root of a disconnected tree isn't a member of its descendants' groups, though they are members of its group, and an inserted details closes when an open member of its group is nested in the same inserted node.
- **Cost.** A document that never held an open named details element pays one field read per insertion, and one that never held a details element one per clone. Adoption carries the flags.

## Chromium behavior kept on purpose

- A cancel event from the user's close request (Escape) can be cancelled once per open. The next Escape closes the dialog unless the user activated the page in between. Script's `requestClose()` can always be cancelled, but uses up that once.
- Auto and hint popovers are two stacks. Showing a hint closes other hints unless nested and leaves auto popovers open, and a hint nested in a hint closes the auto popovers.
- A rendered `<dialog>` is focusable (`HTMLDialogElement::SupportsFocus`), so the dialog focusing steps can focus it and focus fixup keeps it.
- Removing a modal dialog's `open` attribute keeps it modal. Only `close()` or removal clears it.
- Only the user's input closes or dismisses: trusted events, or the browser-mode shim's reports through the `Symbol.for("nativeDom.userInput")` hook (an Escape keydown, and primary pointerdown/pointerup targets). Light dismiss happens at pointerup.

## Not done

- Details groups inside template contents parsed from markup: a subtree query doesn't reach them, so two open members stay open there (cloning or importing the contents applies the groups to the copy). The same holds for declarative shadow roots.
- A parse's own details closings send attribute mutation records to observers of the parse's parent. Chromium closes them in its fragment, which nothing observes, and records only the closings the insertion makes.
- The details toggle task runs after a `setTimeout(0)` queued before the change. Chromium runs it first (the DOM manipulation task source). Popover toggles share this.

- Top-layer paint order and `::backdrop` hit testing with layout on.
- The type default of a button with `commandfor` inside a form (Chromium neither submits nor runs the command).
