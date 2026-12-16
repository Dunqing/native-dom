// User editing: the text edits a key press, or document.execCommand(), makes in the
// focused text control or in the editing host holding the selection, with their
// beforeinput and input events, and the frame's undo history (Ctrl+Z, Ctrl+Shift+Z,
// execCommand("undo"/"redo")), and the user's copy, cut and paste (Ctrl+C, Ctrl+X,
// Ctrl+V). Measured against Chromium 158; see docs/design/editing.md. The history is created on a document's first edit and holds
// its elements weakly, so a page that never edits keeps no editing state.

import { getAttributeOf } from "../attribute-access.js";
import { ClipboardEvent, InputEvent } from "../events/ui-events.js";
import { trustedEvent } from "../events/event.js";
import {
  commitPendingChange,
  focusElement,
  isTextSelectionElement,
  notePendingChange,
  noteSelectionWrite,
  pendingChangeValue
} from "../html-interaction.js";
import { designModeDocuments } from "../html-helpers.js";
import { selectionTextControl } from "../range.js";
import { getHTMLElementState, htmlElementState } from "../html-state.js";
import { sanitizeInputValue } from "../input-values.js";
import { DataTransfer } from "../platform/platform.js";
import {
  applyTypingStyle,
  formatBlockValue,
  formattingState,
  hasContent,
  indexOf,
  isPlaceholderBreak,
  runFormatting,
  takeTypingStyle
} from "./formatting.js";
import type {
  Document,
  DocumentFragment,
  Element,
  HTMLElement,
  HTMLInputElement,
  Node,
  Text
} from "../index.js";

export type EditInputType =
  | "insertText"
  | "insertLineBreak"
  | "insertParagraph"
  | "deleteContentBackward"
  | "deleteContentForward"
  | "deleteWordBackward"
  | "deleteWordForward"
  | "insertFromPaste"
  | "insertHTML"
  | "deleteByCut";

/** What a paste into a rich editing host inserts: the clipboard's text, or its markup. */
interface PasteContent {
  text: string;
  html: string | null;
  entries: [string, string][];
}

/** Where an edit goes: the focused text control, or the editing host with the selection. */
type EditTarget =
  | { control: HTMLInputElement; host?: undefined }
  | { control?: undefined; host: HTMLElement };

interface ControlState {
  value: string;
  start: number;
  end: number;
}

/** An editing host's content as markup, and its selection as paths from the host. */
interface EditableState {
  html: string;
  anchor: [number[], number] | null;
  focus: [number[], number] | null;
}

type StepKind = "insertText" | "deleteBackward" | "deleteForward" | "other";

interface UndoStep {
  target: WeakRef<Element>;
  kind: StepKind;
  before: ControlState | EditableState;
  after: ControlState | EditableState;
}

interface History {
  undo: UndoStep[];
  redo: UndoStep[];
  /** The step later typing of the same kind extends (Chromium's open typing command). */
  open: UndoStep | null;
}

// Chromium's UndoStack keeps at most 1000 steps.
const MAX_UNDO_STEPS = 1000;
// Steps keep whole snapshots, where Chromium keeps the edits: past this many characters
// (about 4 MB of one-byte text) the oldest steps go, so a large editing host keeps tens of
// steps rather than 1000 copies of itself. Not Chromium's: a native-dom memory limit.
const MAX_UNDO_CHARACTERS = 1 << 22;

const histories = new WeakMap<Document, History>();

// Set while an edit moves the selection itself, so the move doesn't close typing.
let editing = false;

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

// Input types whose value the user types: those with the selection API
// (isTextSelectionElement), and email and number, which Chromium edits too (with the
// caret kept internally here: at the end).
const TEXT_INPUT_TYPES = new Set(["text", "search", "url", "tel", "password", "email", "number"]);

// Chromium's number field takes only these characters; others fire beforeinput only.
const NUMBER_CHARACTERS = /^[0-9+\-.,eE]*$/;

// An email or number field whose whole text select() selected: native-dom keeps no
// selection in them otherwise (the caret stays at the end), so the next edit replaces the
// whole text, as in Chromium (Playwright's clear() presses Delete after select()).
const wholeTextSelected = new WeakSet<Element>();

/** select() on an email or number field. */
export function noteWholeTextSelected(control: Element): void {
  wholeTextSelected.add(control);
}

/** Script moved a text control's selection: typing after it starts a new undo step. */
export function noteSelectionMoved(element: Element): void {
  noteSelectionWrite(element);
  if (editing) {
    return;
  }
  const document = element.ownerDocument;
  const history = document && histories.get(document);
  if (history?.open && history.open.target.deref() === element) {
    history.open = null;
  }
}

export function isTextControl(element: Element): element is HTMLInputElement {
  if (element.namespaceURI !== HTML_NAMESPACE) {
    return false;
  }
  if (element.localName === "textarea") {
    return true;
  }
  return (
    element.localName === "input" &&
    TEXT_INPUT_TYPES.has((element as HTMLInputElement).type.toLowerCase())
  );
}

/**
 * The text of a text control's selection, as Chromium 158's getSelection().toString() reads it
 * while the selection is in the control: a password field's as bullets, and an email or
 * number field's whole text after select(), else nothing (native-dom keeps no selection there).
 */
export function controlSelectedText(control: HTMLInputElement): string {
  if (!isTextSelectionElement(control)) {
    return wholeTextSelected.has(control) ? rawText(control) : "";
  }
  const text = control.value.slice(control.selectionStart ?? 0, control.selectionEnd ?? 0);
  if (control.localName === "input" && control.type.toLowerCase() === "password") {
    // One bullet per code point: Chromium 158 masks "a\u{1F600}" as two.
    let count = 0;
    for (const _ of text) count++;
    return "\u2022".repeat(count);
  }
  return text;
}

/** The text the user edits in a text control: its value, or an email or number field's raw text. */
function controlText(control: HTMLInputElement): string {
  return isTextSelectionElement(control) ? control.value : rawText(control);
}

/** The text a text control shows: a password field's as bullets (U+2022, as Chromium masks it). */
export function shownControlText(control: HTMLInputElement): string {
  const text = controlText(control);
  if (control.localName === "input" && control.type.toLowerCase() === "password") {
    // One bullet per UTF-16 unit keeps offsets in the value's units.
    return "\u2022".repeat(text.length);
  }
  return text;
}

/** Whether an editing host is contenteditable="plaintext-only". */
function isPlaintextOnly(host: HTMLElement): boolean {
  return getAttributeOf(host, "contenteditable")?.toLowerCase() === "plaintext-only";
}

function deepActiveElement(document: Document): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

/**
 * The editing host containing `node`: the outermost of the editable elements from it up
 * (isContentEditableElement's result for each, in one walk up).
 */
function editingHostOf(node: Node | null): HTMLElement | null {
  let element: Node | null = node && node.nodeType === 1 ? node : (node?.parentNode ?? null);
  if (!element || element.nodeType !== 1) {
    return null;
  }
  // designMode makes every element of a connected tree editable (Chromium 158).
  const document = element.ownerDocument;
  if (document !== null && designModeDocuments.has(document) && element.isConnected) {
    while (element.parentNode?.nodeType === 1) {
      element = element.parentNode;
    }
    return element as HTMLElement;
  }
  // An element without a valid contenteditable value of its own is editable as its
  // nearest ancestor with one is: these elements wait for it.
  let host: HTMLElement | null = null;
  for (; element && element.nodeType === 1; element = element.parentNode) {
    if ((element as Element).namespaceURI !== HTML_NAMESPACE) {
      break;
    }
    const value = getAttributeOf(element as Element, "contenteditable");
    const state = value === null ? null : value.toLowerCase();
    if (state === "" || state === "true" || state === "plaintext-only") {
      host = element as HTMLElement;
    } else if (state === "false") {
      break;
    }
  }
  return host;
}

/**
 * A focused editing host holds the caret: Chromium puts it at the host's start when the
 * host gets focus with the selection elsewhere. native-dom's focus() doesn't move the
 * selection, so edits and selectAll do it here.
 */
function caretIntoFocusedHost(document: Document, active: Element | null): void {
  const activeHost = active ? editingHostOf(active) : null;
  const selection = document.getSelection();
  if (
    activeHost &&
    selection &&
    !(selection.rangeCount && activeHost.contains(selection.focusNode))
  ) {
    selection.collapse(activeHost, 0);
  }
}

function editTarget(document: Document): EditTarget | null {
  const active = deepActiveElement(document);
  if (active && isTextControl(active)) {
    return active.disabled ? null : { control: active };
  }
  caretIntoFocusedHost(document, active);
  const selection = document.getSelection();
  if (!selection?.rangeCount) {
    return null;
  }
  const host = editingHostOf(selection.focusNode);
  return host && host.isConnected ? { host } : null;
}

/** Whether the page has something editable focused: execCommand's insertText and delete. */
export function canEdit(document: Document): boolean {
  return editTarget(document) !== null;
}

/**
 * queryCommandEnabled("copy") and ("cut"), which execCommand checks first: a selection
 * with content (in the focused text control, or the document's); cut also needs it
 * editable (Chromium 158).
 */
export function canCopy(document: Document, cut: boolean): boolean {
  const active = deepActiveElement(document);
  const control = active && isTextControl(active) ? active : null;
  if (!selectedContent(document, control)) {
    return false;
  }
  if (!cut) {
    return true;
  }
  if (control) {
    return !control.readOnly && !control.disabled;
  }
  const selection = document.getSelection()!;
  const host = editingHostOf(selection.anchorNode);
  return host !== null && host === editingHostOf(selection.focusNode);
}

export function canUndo(document: Document): boolean {
  return (histories.get(document)?.undo.length ?? 0) > 0;
}

export function canRedo(document: Document): boolean {
  return (histories.get(document)?.redo.length ?? 0) > 0;
}

function historyFor(document: Document): History {
  let history = histories.get(document);
  if (!history) {
    history = { undo: [], redo: [], open: null };
    histories.set(document, history);
  }
  return history;
}

function fireInput(
  target: Element,
  type: "beforeinput" | "input",
  inputType: string,
  data: string | null,
  paste?: PasteContent
): boolean {
  const event = trustedEvent(
    new InputEvent(type, {
      bubbles: true,
      cancelable: type === "beforeinput",
      composed: true,
      inputType,
      data,
      // A paste into a rich editing host carries the clipboard's data, not text.
      dataTransfer: paste ? dataTransferOf(paste.entries) : null
    })
  );
  return target.dispatchEvent(event);
}

/**
 * A user edit in the focused text control or editing host: beforeinput (not for
 * execCommand, as in Chromium), the edit on the selection as it is after beforeinput,
 * an undo step, and input. Returns whether there was something to edit.
 */
export function userEdit(
  document: Document,
  inputType: EditInputType,
  data: string | null,
  fromCommand = false,
  paste?: PasteContent
): boolean | "canceled" {
  const target = editTarget(document);
  if (!target) {
    return false;
  }
  const element = target.control ?? target.host;
  if (target.control?.readOnly) {
    // Chromium fires beforeinput for typing into a read-only field, and nothing else.
    if (fromCommand || inputType !== "insertText") {
      return fromCommand ? false : true;
    }
    return fireInput(element, "beforeinput", inputType, data) ? true : "canceled";
  }
  // Enter in a plaintext-only editing host breaks the line (execCommand's insertParagraph
  // still adds a paragraph, as in Chromium 158).
  if (
    !fromCommand &&
    inputType === "insertParagraph" &&
    target.host !== undefined &&
    isPlaintextOnly(target.host)
  ) {
    inputType = "insertLineBreak";
  }
  // execCommand("insertHTML"): a text control takes the markup's text, an input as typed
  // text; the input event of a textarea or editing host has no inputType and no data
  // (Chromium 158).
  let eventInputType: string = inputType;
  if (inputType === "insertHTML") {
    if (target.control) {
      const text = markupText(document, data ?? "");
      if (target.control.localName !== "textarea") {
        return userEdit(document, "insertText", text, fromCommand);
      }
      inputType = "insertText";
      data = text;
    }
    eventInputType = "";
  }
  let now = target;
  if (!fromCommand) {
    if (!fireInput(element, "beforeinput", inputType, data, paste)) {
      return "canceled";
    }
    // A beforeinput listener may have moved focus or the selection.
    const after = editTarget(document);
    if (!after || (after.control ?? after.host) !== element) {
      return true;
    }
    now = after;
  }
  // Typing (text and line breaks) extends one undo step, as Chromium's typing command,
  // whether keys or execCommand type it.
  // insertHTML is a step of its own.
  const kind: StepKind = !eventInputType
    ? "other"
    : inputType === "insertText" ||
        inputType === "insertLineBreak" ||
        inputType === "insertParagraph"
      ? "insertText"
      : inputType === "deleteContentBackward"
        ? "deleteBackward"
        : inputType === "deleteContentForward"
          ? "deleteForward"
          : "other";
  const before = snapshot(now);
  const valueBefore = now.control && (pendingChangeValue(now.control) ?? now.control.value);
  editing = true;
  let inserted: string | null | undefined;
  try {
    // A style bold() and the like set at the caret goes to the text typed there next.
    const typingStyle = now.host ? takeTypingStyle(document) : null;
    inserted = now.control
      ? editControl(now.control, inputType, data)
      : editEditable(now.host, inputType, data, paste);
    if (typingStyle && inputType === "insertText" && inserted) {
      const caret = document.getSelection();
      if (caret?.focusNode?.nodeType === 3 && caret.focusOffset >= inserted.length) {
        applyTypingStyle(
          now.host!,
          typingStyle,
          caret.focusNode as Text,
          caret.focusOffset - inserted.length,
          caret.focusOffset
        );
      }
    }
    // A deletion that empties an editing host leaves the placeholder <br> Chromium keeps
    // the empty line with.
    if (
      inserted !== undefined &&
      now.host &&
      !now.host.firstChild &&
      inputType.startsWith("delete")
    ) {
      now.host.append(document.createElement("br"));
      document.getSelection()?.collapse(now.host, 0);
    }
  } finally {
    editing = false;
  }
  if (inserted === undefined) {
    // Enter in an input commits its value: change fires (implicit submission follows).
    if (
      !fromCommand &&
      now.control &&
      inputType === "insertLineBreak" &&
      now.control.localName === "input"
    ) {
      commitPendingChange(now.control);
    }
    return true;
  }
  if (now.control) {
    notePendingChange(now.control, valueBefore!);
  }
  const after = snapshot(now);
  // A paste that maxlength cut to nothing still fires input, with nothing to undo.
  if (!sameState(before, after)) {
    record(document, element, kind, before, after);
  }
  fireInput(element, "input", eventInputType, eventInputType ? inserted : null, paste);
  return true;
}

/** The editing host execCommand's formatting commands work in (not a text control). */
function formattingHost(document: Document): HTMLElement | null {
  const host = editTarget(document)?.host ?? null;
  // A selection from outside the host isn't editable: the commands don't run (Chromium 158).
  return host && host.contains(document.getSelection()!.anchorNode) ? host : null;
}

/** queryCommandEnabled of a formatting command: an editing host; unlink also needs a range. */
export function canFormat(document: Document, command: string): boolean {
  return (
    formattingHost(document) !== null &&
    (command !== "unlink" || !document.getSelection()!.isCollapsed)
  );
}

/**
 * execCommand's formatting commands (formatting.ts) in the editing host with the
 * selection: the change, an undo step, and input (no beforeinput, as in Chromium).
 */
export function formatCommand(document: Document, command: string, value?: string): boolean {
  const host = formattingHost(document);
  if (!host) {
    return false;
  }
  const before = snapshot({ host });
  editing = true;
  let outcome;
  try {
    outcome = runFormatting(host, command, value);
  } finally {
    editing = false;
  }
  if (outcome.inputType !== null) {
    const after = snapshot({ host });
    if (!sameState(before, after)) {
      record(document, host, "other", before, after);
    }
    fireInput(host, "input", outcome.inputType, outcome.data);
  }
  return outcome.result;
}

/** queryCommandState of a formatting command. */
export function formatState(document: Document, command: string): boolean {
  const host = formattingHost(document);
  return host !== null && formattingState(document, host, command);
}

/** queryCommandValue("formatBlock"). */
export function formatBlockOf(document: Document): string {
  const host = formattingHost(document);
  return host ? formatBlockValue(document, host) : "";
}

/** `html` parsed as a template's content. */
function parseMarkup(document: Document, html: string): DocumentFragment {
  const template = document.createElement("template") as HTMLElement & {
    content: DocumentFragment;
  };
  template.innerHTML = html;
  return template.content;
}

/** The text of `html` parsed as a fragment, as a text control takes insertHTML. */
function markupText(document: Document, html: string): string {
  return parseMarkup(document, html).textContent ?? "";
}

/**
 * Playwright's fill() replaced the content of the focused text control or editing host
 * (the vitest package sets it, with Chromium's events): one undo step back to `before`
 * (with the whole value selected, as fill leaves it before typing), and for a text
 * control a pending change, so change fires when focus leaves or Enter commits it.
 */
export function userFilled(document: Document, before: string): void {
  const active = deepActiveElement(document);
  if (!active) {
    return;
  }
  let target: EditTarget;
  let from: ControlState | EditableState;
  if (isTextControl(active)) {
    target = { control: active };
    from = { value: before, start: 0, end: before.length };
    // fill() selected the text before replacing it; the caret is at the end now.
    wholeTextSelected.delete(active);
    notePendingChange(active, before);
  } else {
    const host = editingHostOf(active);
    if (!host) {
      return;
    }
    target = { host };
    from = { html: before, anchor: null, focus: null };
  }
  const after = snapshot(target);
  if (!sameState(from, after)) {
    record(document, target.control ?? target.host, "other", from, after);
  }
}

function snapshot(target: EditTarget): ControlState | EditableState {
  if (target.control) {
    const control = target.control;
    const length = control.value.length;
    return isTextSelectionElement(control)
      ? {
          value: control.value,
          start: control.selectionStart ?? length,
          end: control.selectionEnd ?? length
        }
      : { value: rawText(control), start: length, end: length };
  }
  const host = target.host;
  const selection = host.ownerDocument!.getSelection();
  return {
    html: host.innerHTML,
    anchor: selection?.anchorNode
      ? pathFrom(host, selection.anchorNode, selection.anchorOffset)
      : null,
    focus: selection?.focusNode ? pathFrom(host, selection.focusNode, selection.focusOffset) : null
  };
}

function sameState(a: ControlState | EditableState, b: ControlState | EditableState): boolean {
  if ("value" in a && "value" in b) {
    return a.value === b.value && a.start === b.start && a.end === b.end;
  }
  if ("html" in a && "html" in b) {
    return (
      a.html === b.html &&
      JSON.stringify([a.anchor, a.focus]) === JSON.stringify([b.anchor, b.focus])
    );
  }
  return false;
}

function record(
  document: Document,
  element: Element,
  kind: StepKind,
  before: ControlState | EditableState,
  after: ControlState | EditableState
): void {
  const history = historyFor(document);
  history.redo.length = 0;
  const open = history.open;
  // Typing extends the open step while the caret stays where the step left it: text
  // extends any typing step (deletions too), a deletion only one deleting the same way
  // (Chromium's TypingCommand::InsertText and DeleteKeyPressed).
  if (
    kind !== "other" &&
    open &&
    (open.kind === kind || kind === "insertText") &&
    open.target.deref() === element &&
    sameState(open.after, before)
  ) {
    open.after = after;
    trimHistory(history);
    return;
  }
  // The previous step usually left what this one starts from: keep that text once.
  const previous = history.undo.at(-1);
  if (previous) {
    shareText(previous.after, before);
  }
  const step: UndoStep = { target: new WeakRef(element), kind, before, after };
  history.undo.push(step);
  if (history.undo.length > MAX_UNDO_STEPS) {
    history.undo.shift();
  }
  trimHistory(history);
  // Steps of elements that left the document can't run (undo drops them): every so many
  // steps, drop them, so a page (a test file's window) doesn't keep their snapshots.
  if (history.undo.length % PRUNE_EVERY === 0) {
    history.undo = history.undo.filter((kept) => kept.target.deref()?.isConnected);
    history.redo = history.redo.filter((kept) => kept.target.deref()?.isConnected);
  }
  history.open = kind === "other" ? null : step;
}

const PRUNE_EVERY = 32;

/** Drops the oldest undo steps while the history keeps more than MAX_UNDO_CHARACTERS. */
function trimHistory(history: History): void {
  let length = retainedLength(history.undo);
  while (history.undo.length > 1 && length > MAX_UNDO_CHARACTERS) {
    const dropped = history.undo.shift()!;
    length -= stateText(dropped.before).length;
    // The next step's `before` is now the only holder of the text they shared.
    if (stateText(history.undo[0].before) !== stateText(dropped.after)) {
      length -= stateText(dropped.after).length;
    }
  }
}

function stateText(state: ControlState | EditableState): string {
  return "html" in state ? state.html : state.value;
}

/** Makes `next` hold `previous`'s string when they are equal, so the history keeps one copy. */
function shareText(
  previous: ControlState | EditableState,
  next: ControlState | EditableState
): void {
  if ("html" in previous && "html" in next) {
    if (previous.html === next.html) {
      next.html = previous.html;
    }
  } else if ("value" in previous && "value" in next && previous.value === next.value) {
    next.value = previous.value;
  }
}

/** The characters `steps` keep, counting the text neighbouring steps share once. */
function retainedLength(steps: readonly UndoStep[]): number {
  let length = 0;
  let previous: string | null = null;
  for (const step of steps) {
    const before = stateText(step.before);
    if (before !== previous) {
      length += before.length;
    }
    previous = stateText(step.after);
    length += previous.length;
  }
  return length;
}

/**
 * Undo or redo, as Chromium's history commands: the latest step whose element is still
 * in the document (steps of removed elements are dropped silently); beforeinput
 * (historyUndo/historyRedo) on that element, which may cancel it; focus moves to the
 * element; the change applies only if the element still holds what the step left
 * (script changes since make it a no-op, input still fires); input.
 */
export function userHistory(document: Document, redo: boolean, fromCommand = false): boolean {
  const history = histories.get(document);
  if (!history) {
    return false;
  }
  const stack = redo ? history.redo : history.undo;
  let step: UndoStep | undefined;
  let element: Element | undefined;
  while ((step = stack.pop())) {
    element = step.target.deref();
    if (element?.isConnected) {
      break;
    }
  }
  if (!step || !element) {
    return false;
  }
  history.open = null;
  const inputType = redo ? "historyRedo" : "historyUndo";
  if (!fromCommand && !fireInput(element, "beforeinput", inputType, null)) {
    // Chromium keeps a cancelled step where it was.
    stack.push(step);
    return true;
  }
  (redo ? history.undo : history.redo).push(step);
  const from = redo ? step.before : step.after;
  const to = redo ? step.after : step.before;
  editing = true;
  try {
    if ("value" in from && "value" in to) {
      const control = element as HTMLInputElement;
      if (controlText(control) === from.value) {
        const valueBefore = pendingChangeValue(control) ?? control.value;
        setControlText(control, to.value, to.start, to.end);
        notePendingChange(control, valueBefore);
      }
    } else if ("html" in from && "html" in to) {
      const host = element as HTMLElement;
      if (host.innerHTML === from.html) {
        host.innerHTML = to.html;
        restoreSelection(host, to);
      }
    }
  } finally {
    editing = false;
  }
  // Focus moves to the element after the change; the element it leaves gets its change
  // event after the input event, as in Chromium.
  let changeLeft = () => {};
  const active = deepActiveElement(document);
  if (active !== element && !(active && editingHostOf(element)?.contains(active))) {
    if (active) {
      changeLeft = commitPendingChange(active, true);
    }
    focusElement(element);
  }
  fireInput(element, "input", inputType, null);
  changeLeft();
  return true;
}

// --- Text controls ---

// The text the user edits in an email or number field, whose value is sanitized (a
// number field's value is "" while its text is "1e"). Kept while the value still
// matches it; script setting the value replaces it.
function rawText(control: HTMLInputElement): string {
  const raw = htmlElementState.get(control)?.rawEdit;
  if (raw === undefined) {
    return control.value;
  }
  return control.type === "number" || sanitizeInputValue(control, raw) === control.value
    ? raw
    : control.value;
}

/**
 * Sets a control's value through its prototype's setter, past a setter the page put on
 * the element itself: React's value tracker records values script sets, and an edit
 * must reach its input listener as a change.
 */
function setValue(control: HTMLInputElement, text: string): void {
  for (let proto = Object.getPrototypeOf(control); proto; proto = Object.getPrototypeOf(proto)) {
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) {
      setter.call(control, text);
      return;
    }
  }
  control.value = text;
}

function setControlText(control: HTMLInputElement, text: string, start: number, end: number): void {
  if (isTextSelectionElement(control)) {
    setValue(control, text);
    control.setSelectionRange(start, end);
    return;
  }
  let value = text;
  if (control.type === "number") {
    value = text.replace(/^\+(?=[\d.])/, "").replace(/^(-?\d+)\.$/, "$1");
  }
  setValue(control, value);
  if (control.value !== text) {
    getHTMLElementState(control).rawEdit = text;
  }
}

/** Applies `inputType` to a text control; returns the input event's data, or undefined for no change. */
function editControl(
  control: HTMLInputElement,
  inputType: EditInputType,
  data: string | null
): string | null | undefined {
  const selectionApi = isTextSelectionElement(control);
  const number = control.type.toLowerCase() === "number";
  const value = controlText(control);
  let start = selectionApi ? (control.selectionStart ?? value.length) : value.length;
  let end = selectionApi ? (control.selectionEnd ?? value.length) : value.length;
  if (!selectionApi && wholeTextSelected.delete(control)) {
    start = 0;
  }
  let text = "";
  let eventData: string | null = null;
  switch (inputType) {
    case "insertText":
      text = data ?? "";
      break;
    case "insertFromPaste":
      text = (data ?? "").replace(/\r\n?/g, "\n");
      // An input takes pasted lines joined by spaces.
      if (control.localName !== "textarea") {
        text = text.replace(/\n/g, " ");
      }
      break;
    case "deleteByCut":
      if (start === end) {
        return undefined;
      }
      break;
    case "insertLineBreak":
    case "insertParagraph":
      // Enter edits a textarea only; an input's Enter is implicit submission.
      if (control.localName !== "textarea") {
        return undefined;
      }
      text = "\n";
      break;
    default: {
      if (start === end) {
        const backward =
          inputType === "deleteContentBackward" || inputType === "deleteWordBackward";
        const word = inputType === "deleteWordBackward" || inputType === "deleteWordForward";
        [start, end] = word
          ? wordDeletionRange(value, start, backward ? "backward" : "forward")
          : characterRange(value, start, backward);
      }
      if (start === end) {
        return undefined;
      }
      break;
    }
  }
  const paste = inputType === "insertFromPaste";
  if ((inputType === "insertText" || paste) && number && !NUMBER_CHARACTERS.test(text)) {
    return undefined;
  }
  if (inputType === "insertText" || paste || text === "\n") {
    // maxlength limits what the selection's replacement adds (Chromium cuts the text,
    // and a cut to nothing still replaces a selection; a paste cut to nothing still
    // fires input).
    const maxLength = control.localName === "textarea" || !number ? control.maxLength : -1;
    if (maxLength >= 0) {
      const room = Math.max(0, maxLength - (value.length - (end - start)));
      if (text.length > room) {
        text = text.slice(0, room);
      }
      if (!text && start === end && !paste) {
        return undefined;
      }
    }
    eventData = inputType === "insertText" ? text : paste ? text || null : null;
  }
  const next = value.slice(0, start) + text + value.slice(end);
  const caret = start + text.length;
  setControlText(control, next, caret, caret);
  return eventData;
}

/** The code point before (or after) `offset`. */
function characterRange(value: string, offset: number, backward: boolean): [number, number] {
  if (backward) {
    if (offset === 0) {
      return [0, 0];
    }
    const low = value.charCodeAt(offset - 1);
    const pair = offset > 1 && low >= 0xdc00 && low <= 0xdfff;
    return [offset - (pair ? 2 : 1), offset];
  }
  if (offset >= value.length) {
    return [offset, offset];
  }
  const high = value.charCodeAt(offset);
  const pair = offset + 1 < value.length && high >= 0xd800 && high <= 0xdbff;
  return [offset, offset + (pair ? 2 : 1)];
}

// Built on first use: V8 builds the Unicode property class when it creates the literal,
// about 0.3 ms that every worker paid at import (t539).
let wordChar: RegExp | undefined;

/**
 * The range Ctrl+Backspace (backward) or Ctrl+Delete (forward) deletes from a caret at
 * `start`. Chromium on Linux: skip whitespace, then one run of word characters or of
 * punctuation (a selection is deleted as it is, without this).
 */
function wordDeletionRange(
  value: string,
  start: number,
  direction: "backward" | "forward"
): [number, number] {
  wordChar ??= /[\p{L}\p{N}\p{M}_]/u;
  const step = direction === "backward" ? -1 : 1;
  const charAt = (position: number) =>
    value[direction === "backward" ? position - 1 : position] ?? "";
  const inBounds = (position: number) =>
    direction === "backward" ? position > 0 : position < value.length;
  let position = start;
  while (inBounds(position) && /\s/.test(charAt(position))) {
    position += step;
  }
  const word = wordChar.test(charAt(position));
  while (
    inBounds(position) &&
    !/\s/.test(charAt(position)) &&
    wordChar.test(charAt(position)) === word
  ) {
    position += step;
  }
  return direction === "backward" ? [position, start] : [start, position];
}

// --- Editing hosts (contenteditable) ---

function pathFrom(host: Node, node: Node, offset: number): [number[], number] | null {
  const path: number[] = [];
  let current: Node | null = node;
  while (current && current !== host) {
    const parent: Node | null = current.parentNode;
    if (!parent) {
      return null;
    }
    path.unshift(indexOf(current));
    current = parent;
  }
  return current === host ? [path, offset] : null;
}

function nodeAt(host: Node, path: number[]): Node | null {
  let node: Node | null = host;
  for (const index of path) {
    node = node?.childNodes.item(index) ?? null;
  }
  return node;
}

function restoreSelection(host: HTMLElement, state: EditableState): void {
  const selection = host.ownerDocument!.getSelection();
  const anchor = state.anchor && nodeAt(host, state.anchor[0]);
  const focus = state.focus && nodeAt(host, state.focus[0]);
  if (selection && anchor && focus && state.anchor && state.focus) {
    selection.setBaseAndExtent(anchor, state.anchor[1], focus, state.focus[1]);
  }
}

/** The block an editing host's position belongs to: a child element of the host, or the host. */
function blockOf(host: HTMLElement, node: Node): Node {
  let current = node;
  while (current.parentNode && current.parentNode !== host) {
    current = current.parentNode;
  }
  return current.parentNode === host && isBlock(current) ? current : host;
}

const BLOCKS = new Set(["div", "p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre"]);

function isBlock(node: Node | null): node is Element {
  return node?.nodeType === 1 && BLOCKS.has((node as Element).localName);
}

/** Applies `inputType` at the selection in `host`; returns the input event's data, or undefined for no change. */
function editEditable(
  host: HTMLElement,
  inputType: EditInputType,
  data: string | null,
  paste?: PasteContent
): string | null | undefined {
  const document = host.ownerDocument!;
  const selection = document.getSelection();
  if (!selection?.rangeCount) {
    return undefined;
  }
  const range = selection.getRangeAt(0);
  const hadSelection = !range.collapsed;
  const startText = range.startContainer.nodeType === 3 ? range.startContainer : null;
  const startOffset = range.startOffset;
  // A selection from the host's start over everything keeps the first paragraph, as
  // Chromium's deletion does: emptied, the edit goes into it.
  const firstBlock =
    hadSelection &&
    range.startContainer === host &&
    range.startOffset === 0 &&
    isBlock(host.firstChild)
      ? host.firstChild
      : null;
  if (hadSelection) {
    range.deleteContents();
  }
  if (firstBlock && !host.firstChild) {
    firstBlock.replaceChildren();
    host.append(firstBlock);
    if (inputType.startsWith("delete")) {
      firstBlock.append(document.createElement("br"));
    }
    range.setStart(firstBlock, 0);
    range.collapse(true);
  }
  let node = range.startContainer;
  let offset = range.startOffset;
  // Typed text goes where the selection started, inside its element (bold stays bold).
  if (hadSelection && startText?.parentNode && host.contains(startText)) {
    node = startText;
    offset = Math.min(startOffset, (startText as Text).length);
  }
  const caret = (at: Node, position: number) => selection.collapse(at, position);
  if (inputType === "deleteByCut") {
    if (!hadSelection) {
      return undefined;
    }
    caret(range.startContainer, range.startOffset);
    return null;
  }
  if (inputType === "insertFromPaste") {
    caret(node, offset);
    const plaintextOnly = isPlaintextOnly(host);
    const text = (plaintextOnly ? data : paste?.text)?.replace(/\r\n?/g, "\n") ?? "";
    if (plaintextOnly) {
      return editEditable(host, "insertText", text) ?? (hadSelection ? text : undefined);
    }
    if (paste?.html != null) {
      return insertMarkup(host, node, offset, paste.html) || hadSelection ? null : undefined;
    }
    // Plain text: the first line joins the caret's line, each further line is a paragraph.
    text.split("\n").forEach((line, index) => {
      if (index > 0) {
        editEditable(host, "insertParagraph", null);
      }
      if (line) {
        editEditable(host, "insertText", line);
      }
    });
    return text || hadSelection ? null : undefined;
  }
  switch (inputType) {
    case "insertHTML":
      // execCommand("insertHTML") keeps the scripts a paste drops (they don't run).
      return insertMarkup(host, node, offset, data ?? "", true) || hadSelection ? null : undefined;
    case "insertText": {
      const text = data ?? "";
      if (!text) {
        return hadSelection ? text : undefined;
      }
      if (node.nodeType === 3) {
        (node as Text).insertData(offset, text);
        caret(node, offset + text.length);
        return text;
      }
      const before = node.childNodes.item(offset - 1) ?? null;
      const after = node.childNodes.item(offset) ?? null;
      if (before?.nodeType === 3) {
        const length = (before as Text).length;
        (before as Text).appendData(text);
        caret(before, length + text.length);
        return text;
      }
      if (after?.nodeType === 3) {
        (after as Text).insertData(0, text);
        caret(after, text.length);
        return text;
      }
      const textNode = document.createTextNode(text);
      // Typing on an empty line replaces its placeholder <br>.
      if (isPlaceholderBreak(after)) {
        node.replaceChild(textNode, after!);
      } else {
        node.insertBefore(textNode, after);
      }
      caret(textNode, text.length);
      return text;
    }
    case "insertParagraph":
    case "insertLineBreak": {
      if (inputType === "insertLineBreak" && isPlaintextOnly(host)) {
        editEditable(host, "insertText", "\n");
        return null;
      }
      if (inputType === "insertLineBreak") {
        const br = document.createElement("br");
        insertAt(node, offset, br);
        const parent = br.parentNode!;
        let index = indexOf(br) + 1;
        // A break at the end of a line needs a second one to show the new line.
        if (!br.nextSibling) {
          parent.appendChild(document.createElement("br"));
        }
        caret(parent, index);
        return null;
      }
      splitParagraph(host, node, offset);
      return null;
    }
    default: {
      if (hadSelection) {
        caret(range.startContainer, range.startOffset);
        return null;
      }
      const backward = inputType === "deleteContentBackward" || inputType === "deleteWordBackward";
      // A position at an element boundary deletes in the neighbouring text.
      if (node.nodeType !== 3) {
        const neighbour = backward
          ? node.childNodes.item(offset - 1)
          : node.childNodes.item(offset);
        const text = neighbour && lastOrFirstText(neighbour, backward);
        if (text) {
          node = text;
          offset = backward ? text.length : 0;
        }
      }
      if (node.nodeType === 3) {
        const text = node as Text;
        const value = text.data;
        let [from, to] =
          inputType === "deleteWordBackward" || inputType === "deleteWordForward"
            ? wordDeletionRange(value, offset, backward ? "backward" : "forward")
            : characterRange(value, offset, backward);
        if (from !== to) {
          text.deleteData(from, to - from);
          caret(text, from);
          return null;
        }
        // At the edge of a text node: the previous or next text in the same block.
        const neighbourText = adjacentText(host, text, backward);
        if (neighbourText && blockOf(host, neighbourText) === blockOf(host, text)) {
          const at = backward ? neighbourText.length : 0;
          [from, to] = characterRange(neighbourText.data, at, backward);
          if (from !== to) {
            neighbourText.deleteData(from, to - from);
            caret(neighbourText, from);
            return null;
          }
        }
      }
      return mergeParagraphs(host, node, backward) ? null : undefined;
    }
  }
}

/**
 * Pasted markup at (node, offset), without what Chromium's paste drops (scripts, styles,
 * document metadata) unless `keepScripts` (insertHTML); the caret goes after it. Returns
 * whether anything was inserted.
 */
function insertMarkup(
  host: HTMLElement,
  node: Node,
  offset: number,
  html: string,
  keepScripts = false
): boolean {
  const document = host.ownerDocument!;
  const fragment = parseMarkup(document, html);
  if (!keepScripts) {
    for (const dropped of fragment.querySelectorAll("script, style, meta, title, link")) {
      dropped.remove();
    }
  }
  const last = fragment.lastChild;
  if (!last) {
    return false;
  }
  insertAt(node, offset, fragment);
  const selection = document.getSelection()!;
  if (last.nodeType === 3) {
    selection.collapse(last, (last as Text).length);
  } else {
    const parent = last.parentNode!;
    selection.collapse(parent, indexOf(last) + 1);
  }
  return true;
}

function insertAt(container: Node, offset: number, child: Node): void {
  if (container.nodeType === 3) {
    const text = container as Text;
    // At the text's start the child goes before it: splitting there would leave an empty
    // Text node in front, which Chromium doesn't.
    if (offset === 0 && text.length > 0) {
      text.parentNode!.insertBefore(child, text);
      return;
    }
    const rest = text.splitText(offset);
    rest.parentNode!.insertBefore(child, rest);
    if (!rest.length) {
      rest.remove();
    }
    return;
  }
  container.insertBefore(child, container.childNodes.item(offset) ?? null);
}

function lastOrFirstText(node: Node, last: boolean): Text | null {
  if (node.nodeType === 3) {
    return node as Text;
  }
  const children = node.childNodes;
  for (let i = 0; i < children.length; i++) {
    const found = lastOrFirstText(children.item(last ? children.length - 1 - i : i)!, last);
    if (found) {
      return found;
    }
  }
  return null;
}

function adjacentText(host: Node, from: Node, backward: boolean): Text | null {
  let current: Node | null = from;
  while (current && current !== host) {
    let sibling = backward ? current.previousSibling : current.nextSibling;
    while (sibling) {
      const text = lastOrFirstText(sibling, backward);
      if (text) {
        return text;
      }
      sibling = backward ? sibling.previousSibling : sibling.nextSibling;
    }
    current = current.parentNode;
  }
  return null;
}

/**
 * Enter in an editing host, as Chromium does it: the content after the caret moves to a
 * new <div> after the caret's block (a <br> holds an empty line open). On the host's
 * first line, the text stays in the host and the rest goes into a <div>.
 */
function splitParagraph(host: HTMLElement, node: Node, offset: number): void {
  const document = host.ownerDocument!;
  const block = blockOf(host, node);
  // The content after the caret, up to the end of the block.
  const range = document.createRange();
  range.setStart(node, offset);
  if (block === host) {
    // The first line: inline content up to the first block child.
    let end: Node | null = node.nodeType === 3 ? node : (node.childNodes.item(offset) ?? null);
    while (end && end.parentNode !== host) {
      end = end.parentNode;
    }
    let stop = end;
    while (stop && !isBlock(stop)) {
      stop = stop.nextSibling;
    }
    if (stop) {
      range.setEndBefore(stop);
    } else {
      range.setEnd(host, host.childNodes.length);
    }
  } else {
    range.setEnd(block, block.childNodes.length);
  }
  const rest = range.extractContents();
  const line = document.createElement("div");
  line.append(rest);
  if (!hasContent(line)) {
    line.replaceChildren(document.createElement("br"));
  }
  if (block === host) {
    // An emptied first line keeps a <br>.
    const first = host.firstChild;
    if (!first || isBlock(first)) {
      host.insertBefore(document.createElement("br"), first);
    }
    host.insertBefore(line, firstBlockChild(host));
  } else {
    if (!hasContent(block as Element)) {
      block.appendChild(document.createElement("br"));
    }
    host.insertBefore(line, block.nextSibling);
  }
  const caretNode = line.firstChild?.nodeType === 3 ? line.firstChild : line;
  document.getSelection()?.collapse(caretNode, 0);
}

/** Backspace at the start (or Delete at the end) of a paragraph joins it with its neighbour. */
function mergeParagraphs(host: HTMLElement, node: Node, backward: boolean): boolean {
  const block = blockOf(host, node);
  const selection = host.ownerDocument!.getSelection();
  if (backward) {
    if (block === host) {
      return false;
    }
    const previous = block.previousSibling;
    if (!previous) {
      return false;
    }
    const into = isBlock(previous) ? previous : host;
    if (into !== host && isPlaceholderBreak(into.lastChild)) {
      into.lastChild!.remove();
    }
    joinParagraph(host, selection, into, block);
    return true;
  }
  const next = block === host ? firstBlockChild(host) : block.nextSibling;
  if (!isBlock(next)) {
    return false;
  }
  if (isPlaceholderBreak(block.lastChild)) {
    block.lastChild!.remove();
  }
  joinParagraph(host, selection, block, next);
  return true;
}

/**
 * Moves `from`'s content (without a placeholder <br>) to the end of `into`, or, when
 * `into` is the host, to where `from` is; removes `from` and puts the caret at the join.
 */
function joinParagraph(
  host: HTMLElement,
  selection: ReturnType<Document["getSelection"]>,
  into: Node,
  from: Node
): void {
  const children = [...from.childNodes].filter((child) => !isPlaceholderBreak(child));
  const caretAt = into === host ? indexOf(from) : into.childNodes.length;
  for (const child of children) {
    into === host ? host.insertBefore(child, from) : into.appendChild(child);
  }
  from.remove();
  selection?.collapse(into, caretAt);
}

function firstBlockChild(host: HTMLElement): Element | null {
  for (let child = host.firstChild; child; child = child.nextSibling) {
    if (isBlock(child)) {
      return child;
    }
  }
  return null;
}

/** execCommand("selectAll"): the focused text control's text, or the editing host's or document's content. */
export function selectAll(document: Document): void {
  const active = deepActiveElement(document);
  if (active && isTextControl(active) && isTextSelectionElement(active)) {
    active.select();
    return;
  }
  // With a focused editing host, its content (Chromium 158), not the document's.
  caretIntoFocusedHost(document, active);
  const selection = document.getSelection();
  const host = editingHostOf(selection?.focusNode ?? null);
  const root = host ?? document.body ?? document.documentElement;
  if (selection && root) {
    selection.selectAllChildren(root);
  }
}

// --- Clipboard ---

export type ClipboardCommand = "copy" | "cut" | "paste";

function dataTransferOf(entries: [string, string][]): DataTransfer {
  const transfer = new DataTransfer();
  for (const [type, text] of entries) {
    transfer.setData(type, text);
  }
  return transfer;
}

/**
 * The selection a copy or cut takes: the focused text control's selected text, or the
 * document selection's text and markup. Null when nothing is selected; email and number
 * fields keep no selection here, so they have none.
 */
function selectedContent(
  document: Document,
  control: HTMLInputElement | null
): { text: string; html: string | null } | null {
  if (control) {
    if (!isTextSelectionElement(control)) {
      return null;
    }
    const start = control.selectionStart ?? 0;
    const end = control.selectionEnd ?? 0;
    return start === end ? null : { text: control.value.slice(start, end), html: null };
  }
  const selection = document.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) {
    return null;
  }
  const container = document.createElement("div");
  container.append(selection.getRangeAt(0).cloneContents());
  return { text: selection.toString(), html: container.innerHTML };
}

function contentEntries(content: { text: string; html: string | null }): [string, string][] {
  return content.html === null
    ? [["text/plain", content.text]]
    : [
        ["text/plain", content.text],
        ["text/html", content.html]
      ];
}

/**
 * The user's Ctrl+C, Ctrl+X or Ctrl+V, as Chromium 158 runs them. The copy, cut or paste
 * event (a ClipboardEvent with clipboardData) goes to the focused text control, else to the
 * element where the selection starts, else to the focused element or the body. Then, unless
 * a listener cancelled it:
 * - copy writes the selection (a text control's text, or the page's text and markup) to
 *   the clipboard; a cancelled copy or cut writes the data its listeners set, if any;
 * - cut writes an editable selection and deletes it (beforeinput and input, deleteByCut;
 *   the clipboard keeps the text when beforeinput is cancelled);
 * - paste inserts the clipboard's text into the focused text control or editing host
 *   (insertFromPaste: data in a text control or plaintext-only host, a dataTransfer with the
 *   clipboard's types in a rich host, which takes its markup).
 * Password fields fire no copy or cut. `clipboard` holds the clipboard's text entries for a
 * paste; `write` replaces them.
 */
export function userClipboard(
  document: Document,
  command: ClipboardCommand,
  clipboard: [string, string][],
  write: (entries: [string, string][]) => void
): void {
  const active = deepActiveElement(document);
  const control = active && isTextControl(active) ? active : null;
  if (control && command !== "paste" && control.type.toLowerCase() === "password") {
    return;
  }
  const transfer = command === "paste" ? dataTransferOf(clipboard) : new DataTransfer();
  const event = trustedEvent(
    new ClipboardEvent(command, {
      bubbles: true,
      cancelable: true,
      composed: true,
      clipboardData: transfer
    })
  );
  if (!clipboardEventTarget(document, control, active).dispatchEvent(event)) {
    if (command !== "paste") {
      const entries = transfer.items
        .filter((item) => item.kind === "string")
        .map((item): [string, string] => [item.type, item._stringData ?? ""]);
      if (entries.length) {
        write(entries);
      }
    }
    return;
  }
  if (command === "paste") {
    const text = clipboard.find(([type]) => type === "text/plain")?.[1] ?? "";
    const html = clipboard.find(([type]) => type === "text/html")?.[1] ?? null;
    const target = editTarget(document);
    if (!target || (!text && html === null)) {
      return;
    }
    if (target.control || isPlaintextOnly(target.host)) {
      userEdit(document, "insertFromPaste", text);
    } else {
      userEdit(document, "insertFromPaste", null, false, { text, html, entries: clipboard });
    }
    return;
  }
  const content = selectedContent(document, control);
  if (!content) {
    return;
  }
  if (command === "cut") {
    // Only an editable selection is cut (a read-only one isn't copied either).
    const target = editTarget(document);
    if (!target || target.control?.readOnly) {
      return;
    }
  }
  write(contentEntries(content));
  if (command === "cut") {
    userEdit(document, "deleteByCut", null);
  }
}

function clipboardEventTarget(
  document: Document,
  control: HTMLInputElement | null,
  active: Element | null
): Element {
  if (control) {
    return control;
  }
  const selection = document.getSelection();
  // A selection in a text control that lost focus leaves the event to the focused element,
  // as Chromium 158's paste into a focused button after a copy from an input shows.
  if (selection?.rangeCount && !selectionTextControl(selection)) {
    const start = selection.getRangeAt(0).startContainer;
    const element = start.nodeType === 1 ? (start as Element) : start.parentElement;
    if (element?.isConnected) {
      return element;
    }
  }
  return active ?? document.body ?? document.documentElement!;
}
