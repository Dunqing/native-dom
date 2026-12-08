// The execCommand formatting probe for formatting.test.ts. runFormattingCase puts a case's
// markup into a focused editing host, selects between its markers ("[" and "]", or "|"
// for a caret), runs the commands and reads, after each, the return value, the command
// state before and after, the host's markup, the selection, queryCommandValue and
// queryCommandEnabled, and the input events. formatting.chromium.json holds Chromium
// 158.0.8127.88's results for the same cases (recorded with Playwright, page.evaluate of
// this function's source on `<div id=h contenteditable>` in a fresh page per case).
/* eslint-disable */

export interface FormattingCase {
  name: string;
  html: string;
  commands: [string, (string | boolean)?][];
}

export interface FormattingStep {
  ret: boolean;
  state: [boolean | null, boolean | null];
  html: string;
  selection: string | null;
  value: string | null;
}

export interface FormattingResult {
  steps: FormattingStep[];
  events: string[];
}

export function runFormattingCase(document: any, c: FormattingCase): FormattingResult {
  const host = document.getElementById("h");
  host.innerHTML = c.html.replace(/[[\]|]/g, "");
  const marked = document.createElement("div");
  marked.innerHTML = c.html;
  const markedTexts = document.createTreeWalker(marked, 4);
  const texts = document.createTreeWalker(host, 4);
  let start: [any, number] | null = null;
  let end: [any, number] | null = null;
  for (let text = markedTexts.nextNode(); text; text = markedTexts.nextNode()) {
    const node = texts.nextNode();
    let offset = 0;
    for (const character of text.data) {
      if (character === "[" || character === "|") start = [node, offset];
      if (character === "]" || character === "|") end = [node, offset];
      if (!"[]|".includes(character)) offset++;
    }
  }
  host.focus();
  const selection = document.getSelection();
  if (start && end) selection.setBaseAndExtent(start[0], start[1], end[0], end[1]);
  const events: string[] = [];
  for (const type of ["beforeinput", "input"]) {
    host.addEventListener(type, (event: any) =>
      events.push(`${type}:${event.inputType}:${event.data}:${event.cancelable}`)
    );
  }
  const describe = (node: any) =>
    node.nodeType === 3 ? JSON.stringify(node.data) : node === host ? "host" : node.localName;
  const steps: FormattingStep[] = [];
  for (const [command, value] of c.commands) {
    const plain = ["undo", "redo", "insertText", "selectAll"].includes(command);
    const before = plain ? null : document.queryCommandState(command);
    const ret = document.execCommand(command, false, value);
    const after = plain ? null : document.queryCommandState(command);
    const range = selection.rangeCount ? selection.getRangeAt(0) : null;
    steps.push({
      ret,
      state: [before, after],
      html: host.innerHTML,
      selection: range
        ? `${describe(range.startContainer)}@${range.startOffset}-${describe(range.endContainer)}@${range.endOffset}`
        : null,
      value:
        plain || command === "styleWithCSS"
          ? null
          : `${document.queryCommandValue(command)}/${document.queryCommandEnabled(command)}`
    });
  }
  return { steps, events };
}
