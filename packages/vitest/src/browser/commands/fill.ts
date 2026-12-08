// Playwright's fill() and clear(), with Chromium's input events and editing.

import { userInputHook } from "../input/pointer.js";
import { keyboardSession } from "./keys.js";

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(el);
  const desc = Object.getOwnPropertyDescriptor(proto, "value");
  if (desc?.set) desc.set.call(el, value);
  else el.value = value;
}

// Input types Playwright's fill() assigns the value to and those it types into;
// any other type can't be filled.
const fillSetsValue = new Set([
  "color",
  "date",
  "time",
  "datetime-local",
  "month",
  "range",
  "week"
]);
const fillTypesInto = new Set(["", "email", "number", "password", "search", "tel", "text", "url"]);

// fill() replaced a text control's value or an editing host's content: the runtime
// records it as one undo step (Ctrl+Z restores `before`) and, for a text control, as a
// pending change, so change fires when focus leaves or Enter commits it, as in Chromium.
function noteFilled(before: string) {
  userInputHook()?.({ type: "filled", before });
}

function inputEvent(el: any, type: string, init: Record<string, unknown>) {
  const InputEventCtor = (globalThis as any).InputEvent ?? Event;
  return el.dispatchEvent(new InputEventCtor(type, { bubbles: true, composed: true, ...init }));
}

// Playwright's fill (injected script fill(), then keyboard.insertText): types
// that take a value directly get it with input and change; text controls and
// contenteditable get their whole content replaced as one insertText edit
// (beforeinput, input; change when focus leaves), limited by maxlength.
export async function fill(el: any, text: string) {
  if ((el.localName === "input" || el.localName === "textarea") && (el.disabled || el.readOnly)) {
    throw new Error("fill: element is not editable");
  }
  if (el.localName === "input") {
    const type = String(el.type).toLowerCase();
    if (!fillTypesInto.has(type) && !fillSetsValue.has(type)) {
      throw new Error(`fill: Input of type "${type}" cannot be filled`);
    }
    if (type === "number") {
      text = text.trim();
      if (Number.isNaN(Number(text)))
        throw new Error("fill: Cannot type text into input[type=number]");
    }
    if (fillSetsValue.has(type)) {
      text = text.trim();
      // Playwright lowercases a color ("#FF0000" fills "#ff0000").
      if (type === "color") text = text.toLowerCase();
      el.focus?.();
      el.value = text;
      if (el.value !== text) throw new Error("fill: Malformed value");
      const EventCtor = (globalThis as any).Event;
      el.dispatchEvent(new EventCtor("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new EventCtor("change", { bubbles: true }));
      return;
    }
  } else if (el.localName !== "textarea" && !el.isContentEditable) {
    throw new Error("fill: Element is not an <input>, <textarea> or [contenteditable] element");
  }
  el.focus?.();
  // clear(), or fill(""): Playwright selects the content and presses Delete.
  if (!text) {
    await clearByDelete(el);
    return;
  }
  if (el.localName !== "input" && el.localName !== "textarea") {
    const before = el.innerHTML;
    if (!inputEvent(el, "beforeinput", { cancelable: true, inputType: "insertText", data: text })) {
      return;
    }
    editableLines(el, text);
    if (!text.includes("\n")) inputEvent(el, "input", { inputType: "insertText", data: text });
    else if (text === "\n") inputEvent(el, "input", { inputType: "insertParagraph", data: null });
    else lineInputs(el, text);
    noteFilled(before);
    return;
  }
  const before = el.value;
  // Assigning the value through the element records it in React's value
  // tracker (a setter on the element); the prototype setter below then changes
  // it behind the tracker, so React sees the input.
  el.value = before;
  // Playwright selects the whole value first, so beforeinput listeners see the
  // edit replace it (Vuetify's date mask reads the selection there). As in
  // Chromium, this queues a select event when the selection changes.
  el.select();
  const inputType = "insertText";
  if (!inputEvent(el, "beforeinput", { cancelable: true, inputType, data: text })) return;
  // The inserted text replaces the whole value, so maxlength bounds it alone.
  const maxLength = el.maxLength;
  const value = maxLength >= 0 && text.length > maxLength ? text.slice(0, maxLength) : text;
  setNativeValue(el, value);
  // Chromium leaves the caret after the inserted text, where the value setter
  // puts it; the selection doesn't change, so no select event. Types without a
  // selection (email, number) have a null selectionStart.
  if (el.selectionStart != null) el.setSelectionRange(el.value.length, el.value.length);
  if (el.localName === "textarea" && el.value.includes("\n")) {
    if (el.value === "\n") inputEvent(el, "input", { inputType: "insertLineBreak", data: null });
    else lineInputs(el, el.value);
  } else inputEvent(el, "input", { inputType, data: value });
  noteFilled(before);
}

// Playwright's clear(): the element's content selected, then the Delete key, which goes
// through native-dom's editing (keydown, beforeinput and input for deleteContentForward,
// keyup; an emptied editing host keeps a <br>).
async function clearByDelete(el: any) {
  if (el.localName === "input" || el.localName === "textarea") {
    el.select();
  } else {
    el.ownerDocument.defaultView?.getSelection?.()?.selectAllChildren(el);
  }
  const { keyboard } = await keyboardSession();
  await keyboard.press("Delete");
}

// Chromium inserts multi-line text a line at a time: one input per non-empty
// line (insertText, its text) and one per line break (insertText, data null),
// all after the content is complete. A lone line break is one input of its own
// (the caller's). Measured with Playwright's fill() in Chromium 158, for a
// textarea and a contenteditable.
function lineInputs(el: any, text: string) {
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (line) inputEvent(el, "input", { inputType: "insertText", data: line });
    if (i < lines.length - 1) inputEvent(el, "input", { inputType: "insertText", data: null });
  });
}

// The content Chromium's editing gives a contenteditable: the first line in place (a
// <br> when it is empty), each later line in a <div> (holding a <br> when empty),
// whatever the host's white-space or plaintext-only. When the host starts with a block
// (<p>, <div>, <h1>, ...), the lines go into that block and copies of it instead. The
// caret ends after the last line. Measured in Chromium 158.
function editableLines(el: any, text: string) {
  const doc = el.ownerDocument;
  const line = (content: string) =>
    content ? doc.createTextNode(content) : doc.createElement("br");
  const first = el.firstChild;
  const block = first?.nodeType === 1 && BLOCKS.has(first.localName) ? (first as Element) : null;
  const paragraph = (content: string, element?: Element) => {
    const p = element ?? (block ? block.cloneNode(false) : doc.createElement("div"));
    (p as Element).replaceChildren(line(content));
    return p;
  };
  const lines = text.split("\n");
  let nodes = block
    ? lines.map((content, i) => paragraph(content, i === 0 ? block : undefined))
    : [line(lines[0]!), ...lines.slice(1).map((content) => paragraph(content))];
  // A lone line break depends on what it replaces: after an empty first line it makes
  // two empty <div>s, and a leading <div> isn't kept.
  if (text === "\n" && !block && first?.nodeType === 1 && first.localName === "br") {
    nodes = [paragraph(""), paragraph("")];
  } else if (text === "\n" && block?.localName === "div") {
    nodes = [line(""), paragraph("", doc.createElement("div"))];
  }
  el.replaceChildren(...nodes);
  let caret = nodes[nodes.length - 1];
  if (caret.nodeType === 1 && caret.localName !== "br") caret = caret.firstChild;
  const selection = doc.defaultView?.getSelection?.();
  if (caret.nodeType === 3) selection?.collapse(caret, caret.data.length);
  else selection?.collapse(caret.parentNode, 0);
}

const BLOCKS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "pre"]);
