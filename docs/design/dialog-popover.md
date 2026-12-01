# Dialogs and popovers

`<dialog>`, the popover API and invoker commands (`command`/`commandfor`) follow Chromium
158, checked case by case with Playwright (t178, 2026-12-01). The code is
`packages/runtime/src/top-layer.ts`, with focus and inertness in `html-interaction.ts`.

## State

- **Top layer in native-core.** `DocumentStore::top_layer` is one ordered list of modal
  dialogs and showing popovers, which `:modal` and `:popover-open` match (selector engine
  and Stylo's `MODAL`/`POPOVER_OPEN` states). It is empty until a test shows one, and the
  removing steps drop entries inside a removed subtree (and auto popovers above a removed
  one) without events, so a removed node is never held by it.
- **Per element, lazily.** The runtime keeps a dialog's or popover's previously focused
  element, invoker, pending toggle event and cancel bookkeeping in a `WeakMap` entry made
  the first time the element is shown, freed with the element.
- **Per document, lazily.** Documents that never showed a dialog or popover skip the
  input hooks (a `WeakSet` check); one that showed a modal dialog pays one native call per
  focus check for inertness.

## Chromium behavior kept on purpose

- A cancel event from the user's close request (Escape) can be cancelled once per open;
  the next Escape closes the dialog unless the user activated the page in between.
  Script's `requestClose()` can always be cancelled, but uses up that once.
- Auto and hint popovers are two stacks: showing a hint closes other hints unless nested,
  leaves auto popovers open, and a hint nested in a hint closes the auto popovers.
- A rendered `<dialog>` is focusable (`HTMLDialogElement::SupportsFocus`), so the dialog
  focusing steps can focus it and focus fixup keeps it.
- Removing a modal dialog's `open` attribute keeps it modal; only `close()` or removal
  clears it.
- Only the user's input closes or dismisses: trusted events, or the browser-mode shim's
  reports through the `Symbol.for("nativeDom.userInput")` hook (an Escape keydown, and
  primary pointerdown/pointerup targets). Light dismiss happens at pointerup.

## Not done

Top-layer paint order and `::backdrop` hit testing with layout on, sequential (Tab)
navigation skipping inert elements in the browser-mode shim, and the type default of a
button with `commandfor` inside a form (Chromium neither submits nor runs the command).
