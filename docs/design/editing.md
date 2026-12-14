# Editing, keyboard input and sequential focus navigation

Measured against Chromium 158.0.8127.36 with Playwright's keyboard, `selectOption()` and
`setInputFiles()`. The probe cases and their Chromium event logs are the regression
fixtures in `packages/vitest/test/browser-fixture/`: `keyboard.test.ts`,
`keyboard-defaults.test.ts`, `fill.test.ts`, `clipboard.test.ts` and `forms.test.ts`;
`document.execCommand()`'s are in the runtime's `html-interaction.test.ts`.

## Where it lives

- `packages/runtime/src/editing/editing.ts`: the user's text edits in the focused text control or
  the editing host holding the selection (`insertText`, line breaks and paragraphs,
  character and word deletion, paste and cut), each with `beforeinput` (cancelable,
  fired before the selection the edit applies to is read) and `input`, the frame's undo
  history, and the user's copy, cut and paste with their clipboard events.
  `document.execCommand()` runs the same edits without `beforeinput`, as Chromium does,
  and `designMode` makes the whole document editable.
- `packages/runtime/src/html-interaction.ts`: sequential focus navigation (Tab), its
  starting point, and `change` for edited controls when focus leaves them or Enter
  commits an input.
- `packages/vitest/src/browser/input/keyboard.ts`: Vitest's Playwright keyboard (US layout,
  user-event's key syntax, held keys) and Chromium's default actions, which reach the
  runtime through the `Symbol.for("nativeDom.userInput")` hook (`edit`, `history`,
  `selectAll`, `tab`, `clipboard`, and `filled` after `fill()`). Its default actions on
  form controls (radio groups, selects, range and number inputs, search fields) are in
  `input/key-defaults.ts`, caret moves in `input/caret.ts`. `packages/vitest/src/browser/commands/` runs
  `selectOptions()` and `upload()` as Playwright's injected script does. Browser mode
  doesn't use `@testing-library/user-event`.

## Chromium behaviour kept

- Typing replaces the selection; `maxlength` limits what the replacement adds (cut to
  nothing at a full collapsed caret: `beforeinput` only). Readonly fields fire
  `beforeinput` for typing and nothing else. A number field takes only `0-9+-.,eE`; its
  text and an email field's are kept beside the sanitized value while it matches.
- Undo is frame-wide, as Chromium's `UndoStack`: Ctrl+Z (Linux; Ctrl+Y does nothing) and
  Ctrl+Shift+Z. Consecutive typing (text and line breaks) is one step, consecutive
  Backspaces or Deletes another, typing after a deletion extends the deletion's step
  (Chromium's `TypingCommand`), and any script selection move closes the step.
  `execCommand("insertText")` and `"delete"` type the same steps as keys; `fill()` is a
  step of its own (undo restores the old value with all of it selected). Undo
  focuses the step's element after the change and before `input`; a step whose element
  holds something else (script set the value) changes nothing but still fires the events;
  a step whose element left the document is dropped silently; with nothing to undo no
  event fires. At most 1000 steps. Steps keep snapshots of the element's value or markup
  (Chromium keeps the edits), a step sharing the text the previous one left; past 4M
  characters of snapshots per document the oldest steps go, so a large editing host
  keeps a few steps rather than 1000 copies of itself (a native-dom memory limit, not
  Chromium's).
- Focusing an iframe through shadow roots updates the active element in each root
  before the parent window blurs and the child window receives focus. In Chromium
  151, calling `iframe.focus()` also fires focus events on the element. A mouse
  press inside the child document instead delivers the press and click there.
  Browser mode hit-tests one frame using its content box. Nested frames, transforms
  and pointer capture across documents still need separate coverage.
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
- Keys on form controls (Linux key bindings): arrows focus and click the next or previous
  enabled radio of a group, wrapping (not with Control; Left and Right swap in
  right-to-left text); arrows, Home and End move a closed select to the next, previous,
  first or last enabled option (no modifier held); arrows step a range input, PageUp and
  PageDown by a tenth of its range (or a step if larger), Home and End to its ends
  (`step=any`: a hundredth); ArrowUp and ArrowDown step a number input after a
  cancelable `beforeinput` (`insertText`, the new value as `data`). Each fires `input`
  and `change` only when the value moved. Escape empties a search field (`input`, then
  `search`).
- Caret moves: Control+Left and Control+Right by word (Linux: Right stops at a word's
  end), Control+Home and Control+End to the ends of the value; PageUp and PageDown move a
  textarea a page of its `rows` less one lines (Chromium uses the box's height, which
  needs layout) and leave an input's caret. In an editing host the keys go through
  `Selection.modify()` (character, word, line and line or document boundary; line moves
  need layout), and Left or Right without Shift collapses a selection to its start or end.
- `execCommand()`: `insertParagraph`, `insertLineBreak` and `insertHTML` run in the focused
  text control or editing host (an input ignores the first two; `insertHTML` inserts the
  markup's text in a control, and its markup with scripts, which don't run, in a host;
  its `input` has no `inputType` and no data outside an input), `insertParagraph` adds a
  paragraph in a `plaintext-only` host too, and `copy` and `cut` fire their clipboard
  events and write the window's clipboard when `queryCommandEnabled()` says so (a
  selection with content; cut also needs it editable). `selectAll` with a focused editing
  host selects the host's content. A deletion that empties a host leaves a `<br>`, or
  keeps the first paragraph, emptied, holding one.
- Formatting commands in an editing host (`editing/formatting.ts`; the cases and Chromium's
  results are in `formatting.chromium.json`): `bold`, `italic`, `underline` and
  `strikeThrough` wrap the selection's runs in `<b>`, `<i>`, `<u>` or `<strike>` (with
  `styleWithCSS`, a `<span>` with the property, or the property added to a span holding
  just the run), unwrapping the same style inside and joining a bare neighbour of the
  same name; when all the selected text has the style they take it off, splitting the
  elements around the selection. At a caret they set a typing style (no change, no
  `input`) for the text typed there next. `createLink` wraps each run in `<a href>`
  (replacing links there; at a caret it inserts the URL as a link, selected; an empty URL
  returns false), `unlink` removes links from a range (false at a caret). `formatBlock`
  takes Chromium's block names (with or without `<>`), replaces the paragraph's block or
  wraps its line (dropping its `<br>`), joins several paragraphs with `<br>`, wraps a list
  item's list; another name returns false yet still fires `input`. The list commands make
  one list per run of adjacent paragraphs (inside the first one's block, or where its
  line was; joining a list of that kind beside it), switch selected items to the other
  kind (renaming a list whose items are all selected), and take items out as lines
  (a nested list's items move up instead). `indent` nests list items in a list of their
  kind and wraps other paragraphs in `<blockquote style="margin: 0 0 0 40px; border:
  none; padding: 0px;">`; `outdent` moves nested items up, takes top-level items out of
  their list and unwraps or splits the nearest blockquote. Each is an undo step, and
  `input` carries Chromium's `inputType` (`formatBold`, `formatItalic`,
  `formatUnderline`, `formatStrikeThrough`, `insertLink` with the URL as `data`,
  `insertOrderedList`, `insertUnorderedList`, `formatIndent`, `formatOutdent`; empty for
  `unlink` and `formatBlock`). `queryCommandState()` and `queryCommandValue()` ("true" or
  "false", or `formatBlock`'s element) answer for the style and list commands and
  `styleWithCSS`; in a text control none of them runs.
- `fill()`: Enter after it commits `change` before the form submits; a color is
  lowercased; `clear()` selects the content and presses Delete (key events and
  `deleteContentForward`); in an editing host that starts with a paragraph the lines go
  into it and copies of it.
- Keys: Space activates on keyup only the element its uncancelled keydown made active.
  Enter on a link clicks on keydown with no keypress; Enter on a button or summary
  clicks on keypress; Space clicks buttons, checkboxes, radios and summaries on keyup,
  with modifiers held or not; Enter in an input fires `beforeinput` (`insertLineBreak`),
  commits `change`, then the default button's click or, with at most one blocking field,
  `requestSubmit()`. Enter on a checkbox, radio or range input submits the same way (a
  color input or select doesn't).
- `:hover` follows the mouse target (including capture) before the old target's
  `pointerout`, as in Chromium. It includes the same flat-tree ancestors and label
  controls as a mouse press. DOM selectors and Stylo share the chain. Removing a
  subtree drops its elements from the chain. Resetting the pointer clears it.
  Dispatching a synthetic event on its own does neither.
- `:active` (`runtime/src/events/active-state.ts`): a press of any mouse button makes
  the hit element active with its flat-tree ancestors and the control of a label among
  them, before `pointerdown` (cancelled or not, disabled controls too); any release
  clears every active element before `pointerup`. Space's uncancelled keydown makes a
  focused button, summary or button-like input (button, submit, reset, image, checkbox,
  radio, file, color) active alone; its keyup's default action clears it before the
  click (a cancelled keyup leaves it active). Blur clears it on a `<button>`, checkbox or
  radio only, even during a press. Removing or moving an active element drops it and its
  subtree; its old ancestors stay active until release. Touch input sets none.
- `which` is on `UIEvent.prototype`: a key's `keyCode`, a mouse button plus one, else 0;
  an init's `which` is ignored.
- Ctrl+C, Ctrl+X, Ctrl+V (also Command on macOS, as sent by Vitest's `ControlOrMeta`):
  `copy`, `cut` or `paste` (a `ClipboardEvent`, bubbling,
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
- Changes in layout under a stationary mouse don't re-hit-test for `:hover`.
  Touch presses don't set `:active`.
- Contenteditable typing covers text, `<br>` and `<div>` paragraphs (not tables), and undo
  restores the host's markup (new nodes).
- Formatting commands: inline style state comes from the markup (`b`, `strong`, `i`, `em`,
  `u`, `s`, `strike` and inline `style`), not computed style, so text in an `<h1>` isn't
  bold (Chromium unbolds it with `<span style="font-weight: normal;">`). `removeFormat`
  isn't run (false). Chromium's quirks aren't copied: converting list items selected
  part-way to another list type gives each its own list, a list made from lines inside a
  `<div>` drops the `<div>`, and removing CSS from a `<strike>` leaves `style=""`.
- `focus()` on an editing host doesn't move the selection; edits and `selectAll` put the
  caret at the host's start when it is elsewhere, so `selectAll` after
  `removeAllRanges()` selects the host where Chromium selects the document.
- `getSelection()` doesn't reflect a focused text control's selection (Chromium reports
  the selected text, the control's parent as anchor, and type "Range").
- `select()`, `setRangeText(..., "select")` and `setSelectionRange()` in one task fire one
  `select` event (Chromium 158 fired three in the t255 probe), and
  `setRangeText(..., "select")` leaves `selectionDirection` "none" where Chromium reports
  "forward". Chromium's `select` timing around `fill()` also varies between runs.
- Up and Down in an editing host and PageUp and PageDown move by lines only with layout;
  Control+Up and Control+Down in a text control don't move the caret.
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
`ClipboardItem` of strings once something is copied, on the window's `Clipboard`. A
typing style (one caret position and its styles per document) and `styleWithCSS` (a
`WeakSet` of documents) exist only after their commands run.
