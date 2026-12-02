// Playwright's fill() and clear(), with Chromium's input events and editing.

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

// Text controls fill() changed, with their value when the edit began. Chromium
// fires change when a text control whose value the user edited loses focus;
// an assigned value doesn't, so the blur handler below does it.
const pendingChange = new WeakMap<object, string>();

function trackChange(el: any, before: string) {
  if (pendingChange.has(el)) return;
  pendingChange.set(el, before);
  // Typing after fill leaves native-dom's own pending change, which may fire
  // change on blur first; then this one has nothing to do.
  const changed = () => {
    pendingChange.delete(el);
    el.removeEventListener("change", changed);
    el.removeEventListener("blur", blurred, true);
  };
  const blurred = () => {
    const initial = pendingChange.get(el);
    changed();
    if (initial !== undefined && el.value !== initial) {
      el.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true }));
    }
  };
  el.addEventListener("change", changed);
  // Captured, so change comes before the page's blur listeners see blur, as in Chromium.
  el.addEventListener("blur", blurred, true);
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
  if (el.localName !== "input" && el.localName !== "textarea") {
    if (!inputEvent(el, "beforeinput", { cancelable: true, inputType: "insertText", data: text })) {
      return;
    }
    if (!text.includes("\n")) {
      el.textContent = text;
      inputEvent(el, "input", { inputType: "insertText", data: text });
      return;
    }
    editableLines(el, text);
    if (text === "\n") inputEvent(el, "input", { inputType: "insertParagraph", data: null });
    else lineInputs(el, text);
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
  // An empty value is Playwright's Delete key on the selected content.
  const inputType = text ? "insertText" : "deleteContentForward";
  if (!inputEvent(el, "beforeinput", { cancelable: true, inputType, data: text || null })) return;
  // Delete on an empty control has nothing to delete: beforeinput only.
  if (!text && !before) return;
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
  } else inputEvent(el, "input", { inputType, data: text ? value : null });
  trackChange(el, before);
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

// The content Chromium's editing gives a contenteditable for multi-line text:
// the first line in place (a <br> when it is empty), each later line in a
// <div> (holding a <br> when empty), whatever the host's white-space or
// plaintext-only. A lone line break is one paragraph split: two empty <div>s.
// The caret ends after the last line. Measured in Chromium 158.
function editableLines(el: any, text: string) {
  const doc = el.ownerDocument;
  const line = (content: string) =>
    content ? doc.createTextNode(content) : doc.createElement("br");
  const div = (content: string) => {
    const d = doc.createElement("div");
    d.append(line(content));
    return d;
  };
  const lines = text.split("\n");
  const nodes = text === "\n" ? [div(""), div("")] : [line(lines[0]), ...lines.slice(1).map(div)];
  el.replaceChildren(...nodes);
  const last = nodes[nodes.length - 1];
  const caret = last.localName === "div" ? last.firstChild : last;
  const selection = doc.defaultView?.getSelection?.();
  if (caret.nodeType === 3) selection?.collapse(caret, caret.data.length);
  else selection?.collapse(caret.parentNode, 0);
}
