# Editing, keyboard input and sequential focus navigation

Measured against Chromium 158.0.8127.36 with Playwright's keyboard, `selectOption()` and
`setInputFiles()`. The probe cases and their Chromium event logs are the regression
fixtures in `packages/vitest/test/browser-fixture/`: `keyboard.test.ts`,
`clipboard.test.ts` and `forms.test.ts`.

## Where it lives

- `packages/runtime/src/editing/editing.ts`: the user's text edits in the focused text control or
  the editing host holding the selection (`insertText`, line breaks and paragraphs,
  character and word deletion, paste and cut), each with `beforeinput` (cancelable,
  fired before the selection the edit applies to is read) and `input`, the frame's undo
  history, and the user's copy, cut and paste with their clipboard events.
  `document.execCommand()` runs the same edits without `beforeinput`, as Chromium does.
- `packages/runtime/src/html-interaction.ts`: sequential focus navigation (Tab), its
  starting point, and `change` for edited controls when focus leaves them or Enter
  commits an input.
- `packages/vitest/src/browser/input/keyboard.ts`: Vitest's Playwright keyboard (US layout,
  user-event's key syntax, held keys) and Chromium's default actions, which reach the
  runtime through the `Symbol.for("nativeDom.userInput")` hook (`edit`, `history`,
  `selectAll`, `tab`, `clipboard`). `packages/vitest/src/browser/commands/` runs
  `selectOptions()` and `upload()` as Playwright's injected script does. Browser mode
  doesn't use `@testing-library/user-event`.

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
- Ctrl+C, Ctrl+X, Ctrl+V: `copy`, `cut` or `paste` (a `ClipboardEvent`, bubbling,
  cancelable, composed, with `clipboardData`) goes to the focused text control, else the
  element where the selection starts, else the focused element or the body; password
  fields fire no copy or cut. Copy writes the selection (a control's text as
  `text/plain`; a page or editing-host selection also as `text/html`), nothing when it is
  collapsed. A cancelled copy or cut writes what its listeners `setData()`, else leaves
  the clipboard; `setData()` without cancelling is ignored. Cut writes and deletes only an
  editable, non-read-only selection (`deleteByCut`); the clipboard keeps the text when
  its `beforeinput` is cancelled. Paste inserts into the focused text control or editing
  host (`insertFromPaste`): a control's `beforeinput` carries the clipboard text and its
  `input` what went in (an input joins lines with spaces; `maxlength` cuts it, and a paste
  cut to nothing still fires `input` with null data); a rich editing host gets a
  `dataTransfer` and no `data`, its first line joins the caret's line and each further
  line is a `<div>` (markup on the clipboard is inserted, without scripts and styles); a
  `plaintext-only` host gets `data` and literal line breaks. Read-only fields take no
  paste and fire no `beforeinput`. Paste and cut are undo steps of their own.
- The clipboard is the window's own `navigator.clipboard` (the one the window was created
  with, even when script replaces the property), so `writeText()` before Ctrl+V and
  `readText()` after Ctrl+C see the keyboard's copy.
- `selectOptions()` (Playwright's `selectOption()`): no focus or click; options match on
  `value` or `label` (the `label` attribute when present, not the text) or are the
  elements given, in document order, the first only on a single select; it waits, until
  the action timeout, for a visible, enabled select whose wanted options exist and are
  enabled; then the selection is cleared, the options selected, and `input` (bubbling,
  composed) and `change` (bubbling) fire even when nothing changed. A non-select (after
  label retargeting) throws "Element is not a <select> element".
- `upload()` (`setInputFiles()`): no focus, click, visibility, enabled or `accept`
  checks; the files replace the selection and `input` and `change` fire, even for the
  same files or none. More than one file for a non-`multiple` input throws; another
  input type is left alone; a non-input throws "Node is not an HTMLInputElement". A file
  without a type gets one from its extension (Chromium's common types, else
  `application/octet-stream`); paths resolve against the project root.

## Not matched (follow-ups)

- A click into a text control puts the caret at the end of its value (a second click
  selects the last word); Chromium puts it at the click point, which differs for a value
  wider than the control.
- `:active` while Space is held (native-dom has no `:active` state for keys or pointers).
- Contenteditable editing covers text, `<br>` and `<div>` paragraphs; lists, tables and
  formatting commands aren't modelled, and undo restores the host's markup (new nodes).
- Copy from email and number fields copies nothing: native-dom keeps no selection in
  them (Chromium copies their selected text).
- Copied `text/html` is the range's markup; Chromium's adds inline computed styles and a
  `<meta charset>`, so a test reading it sees different markup (pasted, both insert the
  same elements when the styles are the defaults).
- The clipboard belongs to the window; Chromium's is the browser's, shared by every
  page and kept between test files.
- No `select` event for the selection a cut or paste moves (the keyboard's own events
  match).

## Memory

Nothing is allocated until a page edits: the undo history (`WeakMap` per document, steps
holding their element through a `WeakRef`), raw number/email text, the pending-change map
and the Tab starting point (one plain position per document, no live range) are created
on first use and go with their element or window. The clipboard holds one
`ClipboardItem` of strings once something is copied, on the window's `Clipboard`.
