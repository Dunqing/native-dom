# Editing, keyboard input and sequential focus navigation

Decided in t179 (perf-2, 2026-12-01), measured against Chromium 158.0.8127.36 with
Playwright's keyboard. The probe cases and their Chromium event logs are the regression
fixture `packages/vitest/test/browser-fixture/keyboard.test.ts`.

## Where it lives

- `packages/runtime/src/editing.ts`: the user's text edits in the focused text control or
  the editing host holding the selection (`insertText`, line breaks and paragraphs,
  character and word deletion), each with `beforeinput` (cancelable, fired before the
  selection the edit applies to is read) and `input`, and the frame's undo history.
  `document.execCommand()` runs the same edits without `beforeinput`, as Chromium does.
- `packages/runtime/src/html-interaction.ts`: sequential focus navigation (Tab), its
  starting point, and `change` for edited controls when focus leaves them or Enter
  commits an input.
- `packages/vitest/src/browser/keyboard.ts`: Vitest's Playwright keyboard (US layout,
  user-event's key syntax, held keys) and Chromium's default actions, which reach the
  runtime through the `Symbol.for("nativeDom.userInput")` hook (`edit`, `history`,
  `selectAll`, `tab`). `@testing-library/user-event` is no longer used for keys.

## Chromium behaviour kept

- Typing replaces the selection; `maxlength` limits what the replacement adds (cut to
  nothing at a full collapsed caret: `beforeinput` only). Readonly fields fire
  `beforeinput` for typing and nothing else. A number field takes only `0-9+-.,eE`; its
  text and an email field's are kept beside the sanitized value while it matches.
- Undo is frame-wide, as Chromium's `UndoStack`: Ctrl+Z (Linux; Ctrl+Y does nothing) and
  Ctrl+Shift+Z. Consecutive typing (text and line breaks) is one step, consecutive
  Backspaces or Deletes another, and any script selection move closes the step. Undo
  focuses the step's element after the change and before `input`; a step whose element
  holds something else (script set the value) changes nothing but still fires the events;
  a step whose element left the document is dropped silently; with nothing to undo no
  event fires. At most 1000 steps.
- Tab: positive `tabindex` ascending, then tree order, per focus scope (shadow roots in
  their host's place, slots with their assigned nodes, a host that delegates focus skipped
  for its contents), rendered, enabled, non-inert elements only, one stop per radio group,
  scroll containers with overflow and nothing focusable inside. It moves from the
  element focused after keydown (so a keydown handler that moves focus moves the start),
  or from the starting point: where the user pressed non-focusable content, or where the
  focused element was removed. Past the last element focus leaves the page (the body is
  active) and the next Tab starts again. An input's text is selected on Tab.
- Each key event reaches the page as a task of its own (Playwright's input arrives that
  way), so work a page queued before the key has run.
- A focused editing host with the selection elsewhere gets the caret at its start, as
  Chromium's focus does, so typing and `insertText` reach it. Tab scrolls the newly
  focused element into view, as `focus()` does.
- Keys: Space activates on keyup only the element its uncancelled keydown made active.
  Enter on a link clicks on keydown with no keypress; Enter on a button or summary
  clicks on keypress; Space clicks buttons, checkboxes, radios and summaries on keyup;
  Enter in an input fires `beforeinput` (`insertLineBreak`), commits `change`, then the
  default button's click or, with at most one blocking field, `requestSubmit()`.
- `which` is on `UIEvent.prototype`: a key's `keyCode`, a mouse button plus one, else 0;
  an init's `which` is ignored.

## Not matched (follow-ups)

- `:active` while Space is held (native-dom has no `:active` state for keys or pointers).
- Contenteditable editing covers text, `<br>` and `<div>` paragraphs; lists, tables and
  formatting commands aren't modelled, and undo restores the host's markup (new nodes).
- Paste and cut still go through user-event's clipboard and aren't in the undo history.

## Memory

Nothing is allocated until a page edits: the undo history (`WeakMap` per document, steps
holding their element through a `WeakRef`), raw number/email text, the pending-change map
and the Tab starting point (one plain position per document, no live range) are created
on first use and go with their element or window.
