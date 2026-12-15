// Keyboard input and editing against Chromium 158: each case's event log was recorded
// with Playwright's keyboard in Chromium 158.0.8127.36 (keydown, keypress, beforeinput,
// input, keyup, change, focus and blur, with key, keyCode, which, repeat, inputType,
// data, the target and its value and selection), and Vitest's userEvent here sends the
// same keys. See docs/design/editing.md.
import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";

const TYPES = ["keydown", "keypress", "beforeinput", "input", "keyup", "change", "focus", "blur"];
let log: string[] = [];
const record = (e: any) => {
  const el = e.target;
  const value = el === document.body ? "" : el.value !== undefined ? el.value : el.textContent;
  log.push(
    [
      e.type,
      e.key ?? "",
      e.keyCode ?? "",
      e.which ?? "",
      e.repeat ?? "",
      e.inputType ?? "",
      e.data === undefined ? "" : e.data,
      el.id || el.localName,
      value,
      el.selectionStart ?? "",
      el.selectionEnd ?? ""
    ].join("|")
  );
};

function setUp(html: string) {
  document.body.innerHTML = html;
  log = [];
  for (const type of TYPES) document.addEventListener(type, record, true);
}

afterEach(() => {
  for (const type of TYPES) document.removeEventListener(type, record, true);
  (document.activeElement as HTMLElement | null)?.blur?.();
  document.body.innerHTML = "";
});

const $ = (id: string): any => document.getElementById(id);
const sel = (el: any, start: number, end: number) => {
  el.focus();
  el.setSelectionRange(start, end);
};
const ceCaret = (node: Node, offset: number) => {
  (node.parentNode as HTMLElement).closest<HTMLElement>("[contenteditable]")!.focus();
  getSelection()!.collapse(node, offset);
};
const ceRange = (start: Node, startOffset: number, end: Node, endOffset: number) => {
  (start.parentNode as HTMLElement).closest<HTMLElement>("[contenteditable]")!.focus();
  getSelection()!.setBaseAndExtent(start, startOffset, end, endOffset);
};
const ceSel = (el: HTMLElement, start: number, end: number) =>
  ceRange(el.firstChild!, start, el.firstChild!, end);
const vals = () =>
  log.push(
    "VALUES " +
      [...document.querySelectorAll<HTMLInputElement>("input,textarea")]
        .map((e: any) => e.id + "=" + e.value)
        .join(",")
  );
const at = () => {
  const active: any = document.activeElement;
  log.push(
    "AT " +
      (active.id || active.localName) +
      (active.shadowRoot?.activeElement ? ">" + active.shadowRoot.activeElement.id : "")
  );
};
const tabs = async (n: number) => {
  for (let i = 0; i < n; i++) {
    await userEvent.tab();
    at();
  }
};

test("input-replace-selection", async () => {
  setUp("<input id=a value=123456>");
  const [a] = [$("a")];
  sel(a, 2, 3);
  await userEvent.keyboard("9");
  expect(log).toEqual([
    "focus|||0||||a|123456|0|0",
    "keydown|9|57|57|false|||a|123456|2|3",
    "keypress|9|57|57|false|||a|123456|2|3",
    "beforeinput|||0||insertText|9|a|123456|2|3",
    "input|||0||insertText|9|a|129456|3|3",
    "keyup|9|57|57|false|||a|129456|3|3"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("input-replace-all-maxlength", async () => {
  setUp("<input id=a value=123456 maxlength=6>");
  const [a] = [$("a")];
  sel(a, 0, 6);
  await userEvent.keyboard("9");
  expect(log).toEqual([
    "focus|||0||||a|123456|0|0",
    "keydown|9|57|57|false|||a|123456|0|6",
    "keypress|9|57|57|false|||a|123456|0|6",
    "beforeinput|||0||insertText|9|a|123456|0|6",
    "input|||0||insertText|9|a|9|1|1",
    "keyup|9|57|57|false|||a|9|1|1"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("input-collapsed-maxlength-full", async () => {
  setUp("<input id=a value=123456 maxlength=6>");
  const [a] = [$("a")];
  sel(a, 2, 2);
  await userEvent.keyboard("9");
  expect(log).toEqual([
    "focus|||0||||a|123456|0|0",
    "keydown|9|57|57|false|||a|123456|2|2",
    "keypress|9|57|57|false|||a|123456|2|2",
    "beforeinput|||0||insertText|9|a|123456|2|2",
    "keyup|9|57|57|false|||a|123456|2|2"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("input-undo-redo", async () => {
  setUp("<input id=a value=123456>");
  const [a] = [$("a")];
  sel(a, 2, 3);
  await userEvent.keyboard(
    "9{Control>}z{/Control}{Control>}{Shift>}z{/Shift}{/Control}{Control>}y{/Control}"
  );
  expect(log).toEqual([
    "focus|||0||||a|123456|0|0",
    "keydown|9|57|57|false|||a|123456|2|3",
    "keypress|9|57|57|false|||a|123456|2|3",
    "beforeinput|||0||insertText|9|a|123456|2|3",
    "input|||0||insertText|9|a|129456|3|3",
    "keyup|9|57|57|false|||a|129456|3|3",
    "keydown|Control|17|17|false|||a|129456|3|3",
    "keydown|z|90|90|false|||a|129456|3|3",
    "beforeinput|||0||historyUndo||a|129456|3|3",
    "input|||0||historyUndo||a|123456|2|3",
    "keyup|z|90|90|false|||a|123456|2|3",
    "keyup|Control|17|17|false|||a|123456|2|3",
    "keydown|Control|17|17|false|||a|123456|2|3",
    "keydown|Shift|16|16|false|||a|123456|2|3",
    "keydown|z|90|90|false|||a|123456|2|3",
    "beforeinput|||0||historyRedo||a|123456|2|3",
    "input|||0||historyRedo||a|129456|3|3",
    "keyup|z|90|90|false|||a|129456|3|3",
    "keyup|Shift|16|16|false|||a|129456|3|3",
    "keyup|Control|17|17|false|||a|129456|3|3",
    "keydown|Control|17|17|false|||a|129456|3|3",
    "keydown|y|89|89|false|||a|129456|3|3",
    "keyup|y|89|89|false|||a|129456|3|3",
    "keyup|Control|17|17|false|||a|129456|3|3"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("Command+Z and Command+Shift+Z edit history only on macOS", async () => {
  setUp("<input id=a value=123456>");
  sel($("a"), 2, 3);
  await userEvent.keyboard("9");
  log = [];
  await userEvent.keyboard("{Control>}{Meta>}z{/Meta}{/Control}{Alt>}{Meta>}z{/Meta}{/Alt}");
  expect($("a").value).toBe("129456");
  await userEvent.keyboard("{Meta>}z{Shift>}z{/Shift}{/Meta}");
  expect(log.filter((event) => event.includes("|history"))).toEqual(
    navigator.platform.startsWith("Mac")
      ? [
          "beforeinput|||0||historyUndo||a|129456|3|3",
          "input|||0||historyUndo||a|123456|2|3",
          "beforeinput|||0||historyRedo||a|123456|2|3",
          "input|||0||historyRedo||a|129456|3|3"
        ]
      : []
  );
});

test("input-undo-after-script-value", async () => {
  setUp("<input id=a value=1>");
  const [a] = [$("a")];
  sel(a, 1, 1);
  await userEvent.keyboard("2");
  a.value = "xyz";
  await userEvent.keyboard("{Control>}z{/Control}");
  expect(log).toEqual([
    "focus|||0||||a|1|0|0",
    "keydown|2|50|50|false|||a|1|1|1",
    "keypress|2|50|50|false|||a|1|1|1",
    "beforeinput|||0||insertText|2|a|1|1|1",
    "input|||0||insertText|2|a|12|2|2",
    "keyup|2|50|50|false|||a|12|2|2",
    "keydown|Control|17|17|false|||a|xyz|3|3",
    "keydown|z|90|90|false|||a|xyz|3|3",
    "beforeinput|||0||historyUndo||a|xyz|3|3",
    "input|||0||historyUndo||a|xyz|3|3",
    "keyup|z|90|90|false|||a|xyz|3|3",
    "keyup|Control|17|17|false|||a|xyz|3|3"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("input-typing-merge-undo", async () => {
  setUp('<input id=a value="">');
  const [a] = [$("a")];
  sel(a, 0, 0);
  await userEvent.keyboard("abc def{Control>}z{/Control}");
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|a|65|65|false|||a||0|0",
    "keypress|a|97|97|false|||a||0|0",
    "beforeinput|||0||insertText|a|a||0|0",
    "input|||0||insertText|a|a|a|1|1",
    "keyup|a|65|65|false|||a|a|1|1",
    "keydown|b|66|66|false|||a|a|1|1",
    "keypress|b|98|98|false|||a|a|1|1",
    "beforeinput|||0||insertText|b|a|a|1|1",
    "input|||0||insertText|b|a|ab|2|2",
    "keyup|b|66|66|false|||a|ab|2|2",
    "keydown|c|67|67|false|||a|ab|2|2",
    "keypress|c|99|99|false|||a|ab|2|2",
    "beforeinput|||0||insertText|c|a|ab|2|2",
    "input|||0||insertText|c|a|abc|3|3",
    "keyup|c|67|67|false|||a|abc|3|3",
    "keydown| |32|32|false|||a|abc|3|3",
    "keypress| |32|32|false|||a|abc|3|3",
    "beforeinput|||0||insertText| |a|abc|3|3",
    "input|||0||insertText| |a|abc |4|4",
    "keyup| |32|32|false|||a|abc |4|4",
    "keydown|d|68|68|false|||a|abc |4|4",
    "keypress|d|100|100|false|||a|abc |4|4",
    "beforeinput|||0||insertText|d|a|abc |4|4",
    "input|||0||insertText|d|a|abc d|5|5",
    "keyup|d|68|68|false|||a|abc d|5|5",
    "keydown|e|69|69|false|||a|abc d|5|5",
    "keypress|e|101|101|false|||a|abc d|5|5",
    "beforeinput|||0||insertText|e|a|abc d|5|5",
    "input|||0||insertText|e|a|abc de|6|6",
    "keyup|e|69|69|false|||a|abc de|6|6",
    "keydown|f|70|70|false|||a|abc de|6|6",
    "keypress|f|102|102|false|||a|abc de|6|6",
    "beforeinput|||0||insertText|f|a|abc de|6|6",
    "input|||0||insertText|f|a|abc def|7|7",
    "keyup|f|70|70|false|||a|abc def|7|7",
    "keydown|Control|17|17|false|||a|abc def|7|7",
    "keydown|z|90|90|false|||a|abc def|7|7",
    "beforeinput|||0||historyUndo||a|abc def|7|7",
    "input|||0||historyUndo||a||0|0",
    "keyup|z|90|90|false|||a||0|0",
    "keyup|Control|17|17|false|||a||0|0"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("input-backspace-undo", async () => {
  setUp('<input id=a value="abc">');
  const [a] = [$("a")];
  sel(a, 3, 3);
  await userEvent.keyboard("{Backspace}{Backspace}{Control>}z{/Control}");
  expect(log).toEqual([
    "focus|||0||||a|abc|0|0",
    "keydown|Backspace|8|8|false|||a|abc|3|3",
    "beforeinput|||0||deleteContentBackward||a|abc|3|3",
    "input|||0||deleteContentBackward||a|ab|2|2",
    "keyup|Backspace|8|8|false|||a|ab|2|2",
    "keydown|Backspace|8|8|false|||a|ab|2|2",
    "beforeinput|||0||deleteContentBackward||a|ab|2|2",
    "input|||0||deleteContentBackward||a|a|1|1",
    "keyup|Backspace|8|8|false|||a|a|1|1",
    "keydown|Control|17|17|false|||a|a|1|1",
    "keydown|z|90|90|false|||a|a|1|1",
    "beforeinput|||0||historyUndo||a|a|1|1",
    "input|||0||historyUndo||a|abc|3|3",
    "keyup|z|90|90|false|||a|abc|3|3",
    "keyup|Control|17|17|false|||a|abc|3|3"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("input-beforeinput-cancel", async () => {
  setUp('<input id=a value="abc">');
  const [a] = [$("a")];
  a.addEventListener("beforeinput", (e: any) => e.preventDefault());
  sel(a, 1, 2);
  await userEvent.keyboard("Z");
  expect(log).toEqual([
    "focus|||0||||a|abc|0|0",
    "keydown|Z|90|90|false|||a|abc|1|2",
    "keypress|Z|90|90|false|||a|abc|1|2",
    "beforeinput|||0||insertText|Z|a|abc|1|2",
    "keyup|Z|90|90|false|||a|abc|1|2"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("textarea-replace", async () => {
  setUp("<textarea id=a>hello world</textarea>");
  const [a] = [$("a")];
  sel(a, 0, 5);
  await userEvent.keyboard("X{Enter}{Control>}z{/Control}");
  expect(log).toEqual([
    "focus|||0||||a|hello world|0|0",
    "keydown|X|88|88|false|||a|hello world|0|5",
    "keypress|X|88|88|false|||a|hello world|0|5",
    "beforeinput|||0||insertText|X|a|hello world|0|5",
    "input|||0||insertText|X|a|X world|1|1",
    "keyup|X|88|88|false|||a|X world|1|1",
    "keydown|Enter|13|13|false|||a|X world|1|1",
    "keypress|Enter|13|13|false|||a|X world|1|1",
    "beforeinput|||0||insertLineBreak||a|X world|1|1",
    "input|||0||insertLineBreak||a|X\n world|2|2",
    "keyup|Enter|13|13|false|||a|X\n world|2|2",
    "keydown|Control|17|17|false|||a|X\n world|2|2",
    "keydown|z|90|90|false|||a|X\n world|2|2",
    "beforeinput|||0||historyUndo||a|X\n world|2|2",
    "input|||0||historyUndo||a|hello world|0|5",
    "keyup|z|90|90|false|||a|hello world|0|5",
    "keyup|Control|17|17|false|||a|hello world|0|5"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("ce-replace", async () => {
  setUp("<div id=a contenteditable>hello world</div>");
  const [a] = [$("a")];
  ceSel(a, 0, 5);
  await userEvent.keyboard("X{Control>}z{/Control}");
  expect(log).toEqual([
    "focus|||0||||a|hello world||",
    "keydown|X|88|88|false|||a|hello world||",
    "keypress|X|88|88|false|||a|hello world||",
    "beforeinput|||0||insertText|X|a|hello world||",
    "input|||0||insertText|X|a|X world||",
    "keyup|X|88|88|false|||a|X world||",
    "keydown|Control|17|17|false|||a|X world||",
    "keydown|z|90|90|false|||a|X world||",
    "beforeinput|||0||historyUndo||a|X world||",
    "input|||0||historyUndo||a|hello world||",
    "keyup|z|90|90|false|||a|hello world||",
    "keyup|Control|17|17|false|||a|hello world||"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("keycodes", async () => {
  setUp("<input id=a>");
  const [a] = [$("a")];
  a.focus();
  await userEvent.keyboard("aZ5 ;{Enter}{Escape}");
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|a|65|65|false|||a||0|0",
    "keypress|a|97|97|false|||a||0|0",
    "beforeinput|||0||insertText|a|a||0|0",
    "input|||0||insertText|a|a|a|1|1",
    "keyup|a|65|65|false|||a|a|1|1",
    "keydown|Z|90|90|false|||a|a|1|1",
    "keypress|Z|90|90|false|||a|a|1|1",
    "beforeinput|||0||insertText|Z|a|a|1|1",
    "input|||0||insertText|Z|a|aZ|2|2",
    "keyup|Z|90|90|false|||a|aZ|2|2",
    "keydown|5|53|53|false|||a|aZ|2|2",
    "keypress|5|53|53|false|||a|aZ|2|2",
    "beforeinput|||0||insertText|5|a|aZ|2|2",
    "input|||0||insertText|5|a|aZ5|3|3",
    "keyup|5|53|53|false|||a|aZ5|3|3",
    "keydown| |32|32|false|||a|aZ5|3|3",
    "keypress| |32|32|false|||a|aZ5|3|3",
    "beforeinput|||0||insertText| |a|aZ5|3|3",
    "input|||0||insertText| |a|aZ5 |4|4",
    "keyup| |32|32|false|||a|aZ5 |4|4",
    "keydown|;|186|186|false|||a|aZ5 |4|4",
    "keypress|;|59|59|false|||a|aZ5 |4|4",
    "beforeinput|||0||insertText|;|a|aZ5 |4|4",
    "input|||0||insertText|;|a|aZ5 ;|5|5",
    "keyup|;|186|186|false|||a|aZ5 ;|5|5",
    "keydown|Enter|13|13|false|||a|aZ5 ;|5|5",
    "keypress|Enter|13|13|false|||a|aZ5 ;|5|5",
    "beforeinput|||0||insertLineBreak||a|aZ5 ;|5|5",
    "change|||||||a|aZ5 ;|5|5",
    "keyup|Enter|13|13|false|||a|aZ5 ;|5|5",
    "keydown|Escape|27|27|false|||a|aZ5 ;|5|5",
    "keyup|Escape|27|27|false|||a|aZ5 ;|5|5"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("repeat", async () => {
  setUp("<input id=a>");
  const [a] = [$("a")];
  a.focus();
  await userEvent.keyboard("{a>3/}{Shift>2/}");
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|a|65|65|false|||a||0|0",
    "keypress|a|97|97|false|||a||0|0",
    "beforeinput|||0||insertText|a|a||0|0",
    "input|||0||insertText|a|a|a|1|1",
    "keydown|a|65|65|true|||a|a|1|1",
    "keypress|a|97|97|true|||a|a|1|1",
    "beforeinput|||0||insertText|a|a|a|1|1",
    "input|||0||insertText|a|a|aa|2|2",
    "keydown|a|65|65|true|||a|aa|2|2",
    "keypress|a|97|97|true|||a|aa|2|2",
    "beforeinput|||0||insertText|a|a|aa|2|2",
    "input|||0||insertText|a|a|aaa|3|3",
    "keyup|a|65|65|false|||a|aaa|3|3",
    "keydown|Shift|16|16|false|||a|aaa|3|3",
    "keydown|Shift|16|16|true|||a|aaa|3|3",
    "keyup|Shift|16|16|false|||a|aaa|3|3"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("undo-empty", async () => {
  setUp("<input id=a value=x>");
  const [a] = [$("a")];
  sel(a, 1, 1);
  await userEvent.keyboard("{Control>}z{/Control}");
  expect(log).toEqual([
    "focus|||0||||a|x|0|0",
    "keydown|Control|17|17|false|||a|x|1|1",
    "keydown|z|90|90|false|||a|x|1|1",
    "keyup|z|90|90|false|||a|x|1|1",
    "keyup|Control|17|17|false|||a|x|1|1"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("undo-caret-move-splits", async () => {
  setUp('<input id=a value="">');
  const [a] = [$("a")];
  sel(a, 0, 0);
  await userEvent.keyboard("ab{ArrowLeft}c{Control>}z{/Control}");
  vals();
  await userEvent.keyboard("{Control>}z{/Control}");
  vals();
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|a|65|65|false|||a||0|0",
    "keypress|a|97|97|false|||a||0|0",
    "beforeinput|||0||insertText|a|a||0|0",
    "input|||0||insertText|a|a|a|1|1",
    "keyup|a|65|65|false|||a|a|1|1",
    "keydown|b|66|66|false|||a|a|1|1",
    "keypress|b|98|98|false|||a|a|1|1",
    "beforeinput|||0||insertText|b|a|a|1|1",
    "input|||0||insertText|b|a|ab|2|2",
    "keyup|b|66|66|false|||a|ab|2|2",
    "keydown|ArrowLeft|37|37|false|||a|ab|2|2",
    "keyup|ArrowLeft|37|37|false|||a|ab|1|1",
    "keydown|c|67|67|false|||a|ab|1|1",
    "keypress|c|99|99|false|||a|ab|1|1",
    "beforeinput|||0||insertText|c|a|ab|1|1",
    "input|||0||insertText|c|a|acb|2|2",
    "keyup|c|67|67|false|||a|acb|2|2",
    "keydown|Control|17|17|false|||a|acb|2|2",
    "keydown|z|90|90|false|||a|acb|2|2",
    "beforeinput|||0||historyUndo||a|acb|2|2",
    "input|||0||historyUndo||a|ab|1|1",
    "keyup|z|90|90|false|||a|ab|1|1",
    "keyup|Control|17|17|false|||a|ab|1|1",
    "VALUES a=ab",
    "keydown|Control|17|17|false|||a|ab|1|1",
    "keydown|z|90|90|false|||a|ab|1|1",
    "beforeinput|||0||historyUndo||a|ab|1|1",
    "input|||0||historyUndo||a||0|0",
    "keyup|z|90|90|false|||a||0|0",
    "keyup|Control|17|17|false|||a||0|0",
    "VALUES a="
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("undo-type-then-backspace", async () => {
  setUp('<input id=a value="">');
  const [a] = [$("a")];
  sel(a, 0, 0);
  await userEvent.keyboard("abc{Backspace}{Control>}z{/Control}");
  vals();
  await userEvent.keyboard("{Control>}z{/Control}");
  vals();
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|a|65|65|false|||a||0|0",
    "keypress|a|97|97|false|||a||0|0",
    "beforeinput|||0||insertText|a|a||0|0",
    "input|||0||insertText|a|a|a|1|1",
    "keyup|a|65|65|false|||a|a|1|1",
    "keydown|b|66|66|false|||a|a|1|1",
    "keypress|b|98|98|false|||a|a|1|1",
    "beforeinput|||0||insertText|b|a|a|1|1",
    "input|||0||insertText|b|a|ab|2|2",
    "keyup|b|66|66|false|||a|ab|2|2",
    "keydown|c|67|67|false|||a|ab|2|2",
    "keypress|c|99|99|false|||a|ab|2|2",
    "beforeinput|||0||insertText|c|a|ab|2|2",
    "input|||0||insertText|c|a|abc|3|3",
    "keyup|c|67|67|false|||a|abc|3|3",
    "keydown|Backspace|8|8|false|||a|abc|3|3",
    "beforeinput|||0||deleteContentBackward||a|abc|3|3",
    "input|||0||deleteContentBackward||a|ab|2|2",
    "keyup|Backspace|8|8|false|||a|ab|2|2",
    "keydown|Control|17|17|false|||a|ab|2|2",
    "keydown|z|90|90|false|||a|ab|2|2",
    "beforeinput|||0||historyUndo||a|ab|2|2",
    "input|||0||historyUndo||a|abc|3|3",
    "keyup|z|90|90|false|||a|abc|3|3",
    "keyup|Control|17|17|false|||a|abc|3|3",
    "VALUES a=abc",
    "keydown|Control|17|17|false|||a|abc|3|3",
    "keydown|z|90|90|false|||a|abc|3|3",
    "beforeinput|||0||historyUndo||a|abc|3|3",
    "input|||0||historyUndo||a||0|0",
    "keyup|z|90|90|false|||a||0|0",
    "keyup|Control|17|17|false|||a||0|0",
    "VALUES a="
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("undo-script-setSelection-splits", async () => {
  setUp('<input id=a value="">');
  const [a] = [$("a")];
  sel(a, 0, 0);
  await userEvent.keyboard("ab");
  sel(a, 2, 2);
  await userEvent.keyboard("c{Control>}z{/Control}");
  vals();
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|a|65|65|false|||a||0|0",
    "keypress|a|97|97|false|||a||0|0",
    "beforeinput|||0||insertText|a|a||0|0",
    "input|||0||insertText|a|a|a|1|1",
    "keyup|a|65|65|false|||a|a|1|1",
    "keydown|b|66|66|false|||a|a|1|1",
    "keypress|b|98|98|false|||a|a|1|1",
    "beforeinput|||0||insertText|b|a|a|1|1",
    "input|||0||insertText|b|a|ab|2|2",
    "keyup|b|66|66|false|||a|ab|2|2",
    "keydown|c|67|67|false|||a|ab|2|2",
    "keypress|c|99|99|false|||a|ab|2|2",
    "beforeinput|||0||insertText|c|a|ab|2|2",
    "input|||0||insertText|c|a|abc|3|3",
    "keyup|c|67|67|false|||a|abc|3|3",
    "keydown|Control|17|17|false|||a|abc|3|3",
    "keydown|z|90|90|false|||a|abc|3|3",
    "beforeinput|||0||historyUndo||a|abc|3|3",
    "input|||0||historyUndo||a|ab|2|2",
    "keyup|z|90|90|false|||a|ab|2|2",
    "keyup|Control|17|17|false|||a|ab|2|2",
    "VALUES a=ab"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("undo-across-elements", async () => {
  setUp('<input id=a value=""><input id=b value="">');
  const [a, b] = [$("a"), $("b")];
  sel(a, 0, 0);
  await userEvent.keyboard("1");
  sel(b, 0, 0);
  await userEvent.keyboard("2");
  sel(a, 1, 1);
  await userEvent.keyboard("{Control>}z{/Control}");
  vals();
  await userEvent.keyboard("{Control>}z{/Control}");
  vals();
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|1|49|49|false|||a||0|0",
    "keypress|1|49|49|false|||a||0|0",
    "beforeinput|||0||insertText|1|a||0|0",
    "input|||0||insertText|1|a|1|1|1",
    "keyup|1|49|49|false|||a|1|1|1",
    "change|||||||a|1|1|1",
    "blur|||0||||a|1|1|1",
    "focus|||0||||b||0|0",
    "keydown|2|50|50|false|||b||0|0",
    "keypress|2|50|50|false|||b||0|0",
    "beforeinput|||0||insertText|2|b||0|0",
    "input|||0||insertText|2|b|2|1|1",
    "keyup|2|50|50|false|||b|2|1|1",
    "change|||||||b|2|1|1",
    "blur|||0||||b|2|1|1",
    "focus|||0||||a|1|1|1",
    "keydown|Control|17|17|false|||a|1|1|1",
    "keydown|z|90|90|false|||a|1|1|1",
    "beforeinput|||0||historyUndo||b|2|1|1",
    "blur|||0||||a|1|1|1",
    "focus|||0||||b||0|0",
    "input|||0||historyUndo||b||0|0",
    "keyup|z|90|90|false|||b||0|0",
    "keyup|Control|17|17|false|||b||0|0",
    "VALUES a=1,b=",
    "keydown|Control|17|17|false|||b||0|0",
    "keydown|z|90|90|false|||b||0|0",
    "beforeinput|||0||historyUndo||a|1|1|1",
    "blur|||0||||b||0|0",
    "focus|||0||||a||0|0",
    "input|||0||historyUndo||a||0|0",
    "change|||||||b||0|0",
    "keyup|z|90|90|false|||a||0|0",
    "keyup|Control|17|17|false|||a||0|0",
    "VALUES a=,b="
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("undo-after-remove", async () => {
  setUp('<input id=a value=""><input id=b>');
  const [a, b] = [$("a"), $("b")];
  sel(a, 0, 0);
  await userEvent.keyboard("1");
  sel(b, 0, 0);
  await userEvent.keyboard("2");
  a.remove();
  await userEvent.keyboard("{Control>}z{/Control}");
  vals();
  await userEvent.keyboard("{Control>}z{/Control}");
  vals();
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|1|49|49|false|||a||0|0",
    "keypress|1|49|49|false|||a||0|0",
    "beforeinput|||0||insertText|1|a||0|0",
    "input|||0||insertText|1|a|1|1|1",
    "keyup|1|49|49|false|||a|1|1|1",
    "change|||||||a|1|1|1",
    "blur|||0||||a|1|1|1",
    "focus|||0||||b||0|0",
    "keydown|2|50|50|false|||b||0|0",
    "keypress|2|50|50|false|||b||0|0",
    "beforeinput|||0||insertText|2|b||0|0",
    "input|||0||insertText|2|b|2|1|1",
    "keyup|2|50|50|false|||b|2|1|1",
    "keydown|Control|17|17|false|||b|2|1|1",
    "keydown|z|90|90|false|||b|2|1|1",
    "beforeinput|||0||historyUndo||b|2|1|1",
    "input|||0||historyUndo||b||0|0",
    "keyup|z|90|90|false|||b||0|0",
    "keyup|Control|17|17|false|||b||0|0",
    "VALUES b=",
    "keydown|Control|17|17|false|||b||0|0",
    "keydown|z|90|90|false|||b||0|0",
    "keyup|z|90|90|false|||b||0|0",
    "keyup|Control|17|17|false|||b||0|0",
    "VALUES b="
  ]);
  at();
  expect(log.at(-1)).toBe("AT b");
});

test("undo-beforeinput-cancel", async () => {
  setUp('<input id=a value="">');
  const [a] = [$("a")];
  a.addEventListener("beforeinput", (e: any) => {
    if (e.inputType === "historyUndo") e.preventDefault();
  });
  sel(a, 0, 0);
  await userEvent.keyboard("1{Control>}z{/Control}");
  vals();
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|1|49|49|false|||a||0|0",
    "keypress|1|49|49|false|||a||0|0",
    "beforeinput|||0||insertText|1|a||0|0",
    "input|||0||insertText|1|a|1|1|1",
    "keyup|1|49|49|false|||a|1|1|1",
    "keydown|Control|17|17|false|||a|1|1|1",
    "keydown|z|90|90|false|||a|1|1|1",
    "beforeinput|||0||historyUndo||a|1|1|1",
    "keyup|z|90|90|false|||a|1|1|1",
    "keyup|Control|17|17|false|||a|1|1|1",
    "VALUES a=1"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("maxlen-sel-type", async () => {
  setUp('<input id=a value="12345" maxlength=5>');
  const [a] = [$("a")];
  sel(a, 1, 3);
  await userEvent.keyboard("xyz");
  vals();
  expect(log).toEqual([
    "focus|||0||||a|12345|0|0",
    "keydown|x|88|88|false|||a|12345|1|3",
    "keypress|x|120|120|false|||a|12345|1|3",
    "beforeinput|||0||insertText|x|a|12345|1|3",
    "input|||0||insertText|x|a|1x45|2|2",
    "keyup|x|88|88|false|||a|1x45|2|2",
    "keydown|y|89|89|false|||a|1x45|2|2",
    "keypress|y|121|121|false|||a|1x45|2|2",
    "beforeinput|||0||insertText|y|a|1x45|2|2",
    "input|||0||insertText|y|a|1xy45|3|3",
    "keyup|y|89|89|false|||a|1xy45|3|3",
    "keydown|z|90|90|false|||a|1xy45|3|3",
    "keypress|z|122|122|false|||a|1xy45|3|3",
    "beforeinput|||0||insertText|z|a|1xy45|3|3",
    "keyup|z|90|90|false|||a|1xy45|3|3",
    "VALUES a=1xy45"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("maxlen-over-already", async () => {
  setUp('<input id=a value="1234567" maxlength=5>');
  const [a] = [$("a")];
  sel(a, 1, 2);
  await userEvent.keyboard("x");
  vals();
  expect(log).toEqual([
    "focus|||0||||a|1234567|0|0",
    "keydown|x|88|88|false|||a|1234567|1|2",
    "keypress|x|120|120|false|||a|1234567|1|2",
    "beforeinput|||0||insertText|x|a|1234567|1|2",
    "input|||0||insertText||a|134567|1|1",
    "keyup|x|88|88|false|||a|134567|1|1",
    "VALUES a=134567"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("select-all-ctrl-a", async () => {
  setUp('<input id=a value="hello">');
  const [a] = [$("a")];
  sel(a, 0, 0);
  await userEvent.keyboard("{Control>}a{/Control}X");
  vals();
  expect(log).toEqual([
    "focus|||0||||a|hello|0|0",
    "keydown|Control|17|17|false|||a|hello|0|0",
    "keydown|a|65|65|false|||a|hello|0|0",
    "keyup|a|65|65|false|||a|hello|0|5",
    "keyup|Control|17|17|false|||a|hello|0|5",
    "keydown|X|88|88|false|||a|hello|0|5",
    "keypress|X|88|88|false|||a|hello|0|5",
    "beforeinput|||0||insertText|X|a|hello|0|5",
    "input|||0||insertText|X|a|X|1|1",
    "keyup|X|88|88|false|||a|X|1|1",
    "VALUES a=X"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("delete-forward-sel", async () => {
  setUp('<input id=a value="hello">');
  const [a] = [$("a")];
  sel(a, 1, 3);
  await userEvent.keyboard("{Delete}{Delete}");
  vals();
  expect(log).toEqual([
    "focus|||0||||a|hello|0|0",
    "keydown|Delete|46|46|false|||a|hello|1|3",
    "beforeinput|||0||deleteContentForward||a|hello|1|3",
    "input|||0||deleteContentForward||a|hlo|1|1",
    "keyup|Delete|46|46|false|||a|hlo|1|1",
    "keydown|Delete|46|46|false|||a|hlo|1|1",
    "beforeinput|||0||deleteContentForward||a|hlo|1|1",
    "input|||0||deleteContentForward||a|ho|1|1",
    "keyup|Delete|46|46|false|||a|ho|1|1",
    "VALUES a=ho"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("textarea-enter-tab", async () => {
  setUp("<textarea id=a></textarea><input id=b>");
  const [a, b] = [$("a"), $("b")];
  sel(a, 0, 0);
  await userEvent.keyboard("a{Enter}b{Tab}");
  vals();
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|a|65|65|false|||a||0|0",
    "keypress|a|97|97|false|||a||0|0",
    "beforeinput|||0||insertText|a|a||0|0",
    "input|||0||insertText|a|a|a|1|1",
    "keyup|a|65|65|false|||a|a|1|1",
    "keydown|Enter|13|13|false|||a|a|1|1",
    "keypress|Enter|13|13|false|||a|a|1|1",
    "beforeinput|||0||insertLineBreak||a|a|1|1",
    "input|||0||insertLineBreak||a|a\n|2|2",
    "keyup|Enter|13|13|false|||a|a\n|2|2",
    "keydown|b|66|66|false|||a|a\n|2|2",
    "keypress|b|98|98|false|||a|a\n|2|2",
    "beforeinput|||0||insertText|b|a|a\n|2|2",
    "input|||0||insertText|b|a|a\nb|3|3",
    "keyup|b|66|66|false|||a|a\nb|3|3",
    "keydown|Tab|9|9|false|||a|a\nb|3|3",
    "change|||||||a|a\nb|3|3",
    "blur|||0||||a|a\nb|3|3",
    "focus|||0||||b||0|0",
    "keyup|Tab|9|9|false|||b||0|0",
    "VALUES a=a\nb,b="
  ]);
  at();
  expect(log.at(-1)).toBe("AT b");
});

test("number-input-type", async () => {
  setUp("<input id=a type=number>");
  const [a] = [$("a")];
  a.focus();
  await userEvent.keyboard("1ex");
  vals();
  expect(log).toEqual([
    "focus|||0||||a|||",
    "keydown|1|49|49|false|||a|||",
    "keypress|1|49|49|false|||a|||",
    "beforeinput|||0||insertText|1|a|||",
    "input|||0||insertText|1|a|1||",
    "keyup|1|49|49|false|||a|1||",
    "keydown|e|69|69|false|||a|1||",
    "keypress|e|101|101|false|||a|1||",
    "beforeinput|||0||insertText|e|a|1||",
    "input|||0||insertText|e|a|||",
    "keyup|e|69|69|false|||a|||",
    "keydown|x|88|88|false|||a|||",
    "keypress|x|120|120|false|||a|||",
    "beforeinput|||0||insertText|x|a|||",
    "keyup|x|88|88|false|||a|||",
    "VALUES a="
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("button-enter-space", async () => {
  setUp("<button id=a>b</button>");
  const [a] = [$("a")];
  a.addEventListener("click", () => log.push("CLICK"));
  a.focus();
  await userEvent.keyboard("{Enter}{ }");
  expect(log).toEqual([
    "focus|||0||||a|||",
    "keydown|Enter|13|13|false|||a|||",
    "keypress|Enter|13|13|false|||a|||",
    "CLICK",
    "keyup|Enter|13|13|false|||a|||",
    "keydown| |32|32|false|||a|||",
    "keypress| |32|32|false|||a|||",
    "keyup| |32|32|false|||a|||",
    "CLICK"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("checkbox-space-enter", async () => {
  setUp("<input type=checkbox id=a>");
  const [a] = [$("a")];
  a.focus();
  await userEvent.keyboard("{Enter}{ }");
  log.push("checked " + a.checked);
  expect(log).toEqual([
    "focus|||0||||a|on||",
    "keydown|Enter|13|13|false|||a|on||",
    "keypress|Enter|13|13|false|||a|on||",
    "keyup|Enter|13|13|false|||a|on||",
    "keydown| |32|32|false|||a|on||",
    "keypress| |32|32|false|||a|on||",
    "keyup| |32|32|false|||a|on||",
    "input|||||||a|on||",
    "change|||||||a|on||",
    "checked true"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("link-enter", async () => {
  setUp('<a id=a href="#x">x</a>');
  const [a] = [$("a")];
  a.addEventListener("click", (e: any) => {
    log.push("CLICK");
    e.preventDefault();
  });
  a.focus();
  await userEvent.keyboard("{Enter}{ }");
  expect(log).toEqual([
    "focus|||0||||a|x||",
    "keydown|Enter|13|13|false|||a|x||",
    "CLICK",
    "keyup|Enter|13|13|false|||a|x||",
    "keydown| |32|32|false|||a|x||",
    "keypress| |32|32|false|||a|x||",
    "keyup| |32|32|false|||a|x||"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("input-enter-submit", async () => {
  setUp("<form id=f><input id=a><input id=b></form>");
  const [a, f] = [$("a"), $("f")];
  f.addEventListener("submit", (e: any) => {
    log.push("SUBMIT");
    e.preventDefault();
  });
  a.focus();
  await userEvent.keyboard("{Enter}");
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|Enter|13|13|false|||a||0|0",
    "keypress|Enter|13|13|false|||a||0|0",
    "beforeinput|||0||insertLineBreak||a||0|0",
    "keyup|Enter|13|13|false|||a||0|0"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("enter-single-field-form", async () => {
  setUp("<form id=f><input id=a></form>");
  const [a, f] = [$("a"), $("f")];
  f.addEventListener("submit", (e: any) => {
    log.push("SUBMIT " + e.submitter);
    e.preventDefault();
  });
  a.focus();
  await userEvent.keyboard("{Enter}");
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|Enter|13|13|false|||a||0|0",
    "keypress|Enter|13|13|false|||a||0|0",
    "beforeinput|||0||insertLineBreak||a||0|0",
    "SUBMIT null",
    "keyup|Enter|13|13|false|||a||0|0"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("enter-form-with-submit", async () => {
  setUp("<form id=f><input id=a><input id=b><button id=s>go</button></form>");
  const [a, f, s] = [$("a"), $("f"), $("s")];
  s.addEventListener("click", () => log.push("CLICK s"));
  f.addEventListener("submit", (e: any) => {
    log.push("SUBMIT " + e.submitter?.id);
    e.preventDefault();
  });
  a.focus();
  await userEvent.keyboard("{Enter}");
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|Enter|13|13|false|||a||0|0",
    "keypress|Enter|13|13|false|||a||0|0",
    "beforeinput|||0||insertLineBreak||a||0|0",
    "CLICK s",
    "SUBMIT s",
    "keyup|Enter|13|13|false|||a||0|0"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("readonly-typing", async () => {
  setUp("<input id=a value=x readonly>");
  const [a] = [$("a")];
  a.focus();
  await userEvent.keyboard("b{Backspace}");
  expect(log).toEqual([
    "focus|||0||||a|x|0|0",
    "keydown|b|66|66|false|||a|x|0|0",
    "keypress|b|98|98|false|||a|x|0|0",
    "beforeinput|||0||insertText|b|a|x|0|0",
    "keyup|b|66|66|false|||a|x|0|0",
    "keydown|Backspace|8|8|false|||a|x|0|0",
    "keyup|Backspace|8|8|false|||a|x|0|0"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("backspace-at-start", async () => {
  setUp("<input id=a value=x>");
  const [a] = [$("a")];
  sel(a, 0, 0);
  await userEvent.keyboard("{Backspace}{End}{Delete}");
  expect(log).toEqual([
    "focus|||0||||a|x|0|0",
    "keydown|Backspace|8|8|false|||a|x|0|0",
    "beforeinput|||0||deleteContentBackward||a|x|0|0",
    "keyup|Backspace|8|8|false|||a|x|0|0",
    "keydown|End|35|35|false|||a|x|0|0",
    "keyup|End|35|35|false|||a|x|1|1",
    "keydown|Delete|46|46|false|||a|x|1|1",
    "beforeinput|||0||deleteContentForward||a|x|1|1",
    "keyup|Delete|46|46|false|||a|x|1|1"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("ctrl-backspace", async () => {
  setUp('<input id=a value="foo bar">');
  const [a] = [$("a")];
  sel(a, 7, 7);
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  expect(log).toEqual([
    "focus|||0||||a|foo bar|0|0",
    "keydown|Control|17|17|false|||a|foo bar|7|7",
    "keydown|Backspace|8|8|false|||a|foo bar|7|7",
    "beforeinput|||0||deleteWordBackward||a|foo bar|7|7",
    "input|||0||deleteWordBackward||a|foo |4|4",
    "keyup|Backspace|8|8|false|||a|foo |4|4",
    "keyup|Control|17|17|false|||a|foo |4|4"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("radio-space", async () => {
  setUp("<input type=radio name=r id=a><input type=radio name=r id=b>");
  const [a] = [$("a")];
  a.focus();
  await userEvent.keyboard("{ }");
  log.push("checked " + a.checked);
  expect(log).toEqual([
    "focus|||0||||a|on||",
    "keydown| |32|32|false|||a|on||",
    "keypress| |32|32|false|||a|on||",
    "keyup| |32|32|false|||a|on||",
    "input|||||||a|on||",
    "change|||||||a|on||",
    "checked true"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("textarea-maxlength-enter", async () => {
  setUp("<textarea id=a maxlength=2>ab</textarea>");
  const [a] = [$("a")];
  sel(a, 2, 2);
  await userEvent.keyboard("{Enter}");
  expect(log).toEqual([
    "focus|||0||||a|ab|0|0",
    "keydown|Enter|13|13|false|||a|ab|2|2",
    "keypress|Enter|13|13|false|||a|ab|2|2",
    "beforeinput|||0||insertLineBreak||a|ab|2|2",
    "keyup|Enter|13|13|false|||a|ab|2|2"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("ce-enter-at-end", async () => {
  setUp("<div id=a contenteditable>ab</div>");
  const [a] = [$("a")];
  ceCaret(a.firstChild, 2);
  await userEvent.keyboard("{Enter}c");
  log.push("HTML " + a.innerHTML);
  await userEvent.keyboard("{Backspace}{Backspace}");
  log.push("HTML " + a.innerHTML);
  expect(log).toEqual([
    "focus|||0||||a|ab||",
    "keydown|Enter|13|13|false|||a|ab||",
    "keypress|Enter|13|13|false|||a|ab||",
    "beforeinput|||0||insertParagraph||a|ab||",
    "input|||0||insertParagraph||a|ab||",
    "keyup|Enter|13|13|false|||a|ab||",
    "keydown|c|67|67|false|||a|ab||",
    "keypress|c|99|99|false|||a|ab||",
    "beforeinput|||0||insertText|c|a|ab||",
    "input|||0||insertText|c|a|abc||",
    "keyup|c|67|67|false|||a|abc||",
    "HTML ab<div>c</div>",
    "keydown|Backspace|8|8|false|||a|abc||",
    "beforeinput|||0||deleteContentBackward||a|abc||",
    "input|||0||deleteContentBackward||a|ab||",
    "keyup|Backspace|8|8|false|||a|ab||",
    "keydown|Backspace|8|8|false|||a|ab||",
    "beforeinput|||0||deleteContentBackward||a|ab||",
    "input|||0||deleteContentBackward||a|ab||",
    "keyup|Backspace|8|8|false|||a|ab||",
    "HTML ab"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("ce-backspace-across-div", async () => {
  setUp("<div id=a contenteditable><div>ab</div><div>cd</div></div>");
  const [a] = [$("a")];
  ceCaret(a.lastChild.firstChild, 0);
  await userEvent.keyboard("{Backspace}");
  log.push("HTML " + a.innerHTML);
  expect(log).toEqual([
    "focus|||0||||a|abcd||",
    "keydown|Backspace|8|8|false|||a|abcd||",
    "beforeinput|||0||deleteContentBackward||a|abcd||",
    "input|||0||deleteContentBackward||a|abcd||",
    "keyup|Backspace|8|8|false|||a|abcd||",
    "HTML <div>abcd</div>"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("ce-type-over-selection-across", async () => {
  setUp("<div id=a contenteditable><b>bold</b> plain</div>");
  const [a] = [$("a")];
  ceRange(a.firstChild.firstChild, 2, a.lastChild, 3);
  await userEvent.keyboard("X");
  log.push("HTML " + a.innerHTML);
  expect(log).toEqual([
    "focus|||0||||a|bold plain||",
    "keydown|X|88|88|false|||a|bold plain||",
    "keypress|X|88|88|false|||a|bold plain||",
    "beforeinput|||0||insertText|X|a|bold plain||",
    "input|||0||insertText|X|a|boXain||",
    "keyup|X|88|88|false|||a|boXain||",
    "HTML <b>boX</b>ain"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("ce-plaintext-enter", async () => {
  setUp("<div id=a contenteditable=plaintext-only>ab</div>");
  const [a] = [$("a")];
  ceCaret(a.firstChild, 1);
  await userEvent.keyboard("{Enter}");
  log.push("HTML " + JSON.stringify(a.innerHTML));
  expect(log).toEqual([
    "focus|||0||||a|ab||",
    "keydown|Enter|13|13|false|||a|ab||",
    "keypress|Enter|13|13|false|||a|ab||",
    "beforeinput|||0||insertLineBreak||a|ab||",
    "input|||0||insertLineBreak||a|a\nb||",
    "keyup|Enter|13|13|false|||a|a\nb||",
    'HTML "a\\nb"'
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("email-type", async () => {
  setUp("<input id=a type=email>");
  const [a] = [$("a")];
  a.focus();
  await userEvent.keyboard(" a@b ");
  log.push("V [" + a.value + "]");
  expect(log).toEqual([
    "focus|||0||||a|||",
    "keydown| |32|32|false|||a|||",
    "keypress| |32|32|false|||a|||",
    "beforeinput|||0||insertText| |a|||",
    "input|||0||insertText| |a|||",
    "keyup| |32|32|false|||a|||",
    "keydown|a|65|65|false|||a|||",
    "keypress|a|97|97|false|||a|||",
    "beforeinput|||0||insertText|a|a|||",
    "input|||0||insertText|a|a|a||",
    "keyup|a|65|65|false|||a|a||",
    "keydown|@|50|50|false|||a|a||",
    "keypress|@|64|64|false|||a|a||",
    "beforeinput|||0||insertText|@|a|a||",
    "input|||0||insertText|@|a|a@||",
    "keyup|@|50|50|false|||a|a@||",
    "keydown|b|66|66|false|||a|a@||",
    "keypress|b|98|98|false|||a|a@||",
    "beforeinput|||0||insertText|b|a|a@||",
    "input|||0||insertText|b|a|a@b||",
    "keyup|b|66|66|false|||a|a@b||",
    "keydown| |32|32|false|||a|a@b||",
    "keypress| |32|32|false|||a|a@b||",
    "beforeinput|||0||insertText| |a|a@b||",
    "input|||0||insertText| |a|a@b||",
    "keyup| |32|32|false|||a|a@b||",
    "V [a@b]"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("tab-basic-order", async () => {
  setUp(
    '<input id=a><button id=b tabindex=2>b</button><a id=c href=#>c</a><a id=d>noh</a><div id=e tabindex=0>e</div><span id=f tabindex=-1>f</span><input id=g disabled><input id=h type=hidden><div style="display:none"><input id=i></div><div style="visibility:hidden"><input id=j></div><div inert><input id=k></div><fieldset disabled><input id=l></fieldset><div id=m contenteditable>m</div><button id=n tabindex=1>n</button><select id=o><option>x</select><details><summary id=p>s</summary><input id=q></details><input id=r tabindex=2>'
  );

  await tabs(14);
  expect(log).toEqual([
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||n|||",
    "keyup|Tab|9|9|false|||n|||",
    "AT n",
    "keydown|Tab|9|9|false|||n|||",
    "blur|||0||||n|||",
    "focus|||0||||b|||",
    "keyup|Tab|9|9|false|||b|||",
    "AT b",
    "keydown|Tab|9|9|false|||b|||",
    "blur|||0||||b|||",
    "focus|||0||||r||0|0",
    "keyup|Tab|9|9|false|||r||0|0",
    "AT r",
    "keydown|Tab|9|9|false|||r||0|0",
    "blur|||0||||r||0|0",
    "focus|||0||||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "AT a",
    "keydown|Tab|9|9|false|||a||0|0",
    "blur|||0||||a||0|0",
    "focus|||0||||c|c||",
    "keyup|Tab|9|9|false|||c|c||",
    "AT c",
    "keydown|Tab|9|9|false|||c|c||",
    "blur|||0||||c|c||",
    "focus|||0||||e|e||",
    "keyup|Tab|9|9|false|||e|e||",
    "AT e",
    "keydown|Tab|9|9|false|||e|e||",
    "blur|||0||||e|e||",
    "focus|||0||||m|m||",
    "keyup|Tab|9|9|false|||m|m||",
    "AT m",
    "keydown|Tab|9|9|false|||m|m||",
    "blur|||0||||m|m||",
    "focus|||0||||o|x||",
    "keyup|Tab|9|9|false|||o|x||",
    "AT o",
    "keydown|Tab|9|9|false|||o|x||",
    "blur|||0||||o|x||",
    "focus|||0||||p|s||",
    "keyup|Tab|9|9|false|||p|s||",
    "AT p",
    "keydown|Tab|9|9|false|||p|s||",
    "blur|||0||||p|s||",
    "keyup|Tab|9|9|false|||body|||",
    "AT body",
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||n|||",
    "keyup|Tab|9|9|false|||n|||",
    "AT n",
    "keydown|Tab|9|9|false|||n|||",
    "blur|||0||||n|||",
    "focus|||0||||b|||",
    "keyup|Tab|9|9|false|||b|||",
    "AT b",
    "keydown|Tab|9|9|false|||b|||",
    "blur|||0||||b|||",
    "focus|||0||||r||0|0",
    "keyup|Tab|9|9|false|||r||0|0",
    "AT r",
    "keydown|Tab|9|9|false|||r||0|0",
    "blur|||0||||r||0|0",
    "focus|||0||||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "AT a"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("tab-shift-back", async () => {
  setUp("<input id=a><input id=b><input id=c>");
  const [c] = [$("c")];
  c.focus();
  for (let i = 0; i < 3; i++) {
    await userEvent.tab({ shift: true });
    at();
  }
  expect(log).toEqual([
    "focus|||0||||c||0|0",
    "keydown|Shift|16|16|false|||c||0|0",
    "keydown|Tab|9|9|false|||c||0|0",
    "blur|||0||||c||0|0",
    "focus|||0||||b||0|0",
    "keyup|Tab|9|9|false|||b||0|0",
    "keyup|Shift|16|16|false|||b||0|0",
    "AT b",
    "keydown|Shift|16|16|false|||b||0|0",
    "keydown|Tab|9|9|false|||b||0|0",
    "blur|||0||||b||0|0",
    "focus|||0||||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "keyup|Shift|16|16|false|||a||0|0",
    "AT a",
    "keydown|Shift|16|16|false|||a||0|0",
    "keydown|Tab|9|9|false|||a||0|0",
    "blur|||0||||a||0|0",
    "keyup|Tab|9|9|false|||body|||",
    "keyup|Shift|16|16|false|||body|||",
    "AT body"
  ]);
  at();
  expect(log.at(-1)).toBe("AT body");
});

test("tab-shadow", async () => {
  setUp("<input id=a><div id=host></div><input id=z>");
  const [host] = [$("host")];
  const r = host.attachShadow({ mode: "open" });
  r.innerHTML = "<input id=s1><slot></slot><input id=s2>";
  host.innerHTML = "<input id=lt>";
  await tabs(5);
  expect(log).toEqual([
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "AT a",
    "keydown|Tab|9|9|false|||a||0|0",
    "blur|||0||||a||0|0",
    "focus|||0||||host|||",
    "keyup|Tab|9|9|false|||host|||",
    "AT host>s1",
    "keydown|Tab|9|9|false|||host|||",
    "blur|||0||||host|||",
    "focus|||0||||lt||0|0",
    "keyup|Tab|9|9|false|||lt||0|0",
    "AT lt",
    "keydown|Tab|9|9|false|||lt||0|0",
    "blur|||0||||lt||0|0",
    "focus|||0||||host|||",
    "keyup|Tab|9|9|false|||host|||",
    "AT host>s2",
    "keydown|Tab|9|9|false|||host|||",
    "blur|||0||||host|||",
    "focus|||0||||z||0|0",
    "keyup|Tab|9|9|false|||z||0|0",
    "AT z"
  ]);
  at();
  expect(log.at(-1)).toBe("AT z");
});

test("tab-shadow-delegates", async () => {
  setUp("<input id=a><div id=host></div><input id=z>");
  const [host] = [$("host")];
  const r = host.attachShadow({ mode: "open", delegatesFocus: true });
  r.innerHTML = "<input id=s1>";
  host.tabIndex = 0;
  await tabs(3);
  expect(log).toEqual([
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "AT a",
    "keydown|Tab|9|9|false|||a||0|0",
    "blur|||0||||a||0|0",
    "focus|||0||||host|||",
    "keyup|Tab|9|9|false|||host|||",
    "AT host>s1",
    "keydown|Tab|9|9|false|||host|||",
    "blur|||0||||host|||",
    "focus|||0||||z||0|0",
    "keyup|Tab|9|9|false|||z||0|0",
    "AT z"
  ]);
  at();
  expect(log.at(-1)).toBe("AT z");
});

test("tab-radio-group", async () => {
  setUp(
    "<input id=a><input type=radio name=r id=r1><input type=radio name=r id=r2 checked><input type=radio name=r id=r3><input id=z>"
  );

  await tabs(3);
  expect(log).toEqual([
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "AT a",
    "keydown|Tab|9|9|false|||a||0|0",
    "blur|||0||||a||0|0",
    "focus|||0||||r2|on||",
    "keyup|Tab|9|9|false|||r2|on||",
    "AT r2",
    "keydown|Tab|9|9|false|||r2|on||",
    "blur|||0||||r2|on||",
    "focus|||0||||z||0|0",
    "keyup|Tab|9|9|false|||z||0|0",
    "AT z"
  ]);
  at();
  expect(log.at(-1)).toBe("AT z");
});

test("tab-radio-group-none-checked", async () => {
  setUp("<input id=a><input type=radio name=r id=r1><input type=radio name=r id=r2><input id=z>");

  await tabs(2);
  expect(log).toEqual([
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "AT a",
    "keydown|Tab|9|9|false|||a||0|0",
    "blur|||0||||a||0|0",
    "focus|||0||||r1|on||",
    "keyup|Tab|9|9|false|||r1|on||",
    "AT r1"
  ]);
  at();
  expect(log.at(-1)).toBe("AT r1");
});

test("tab-keydown-focus-moved", async () => {
  setUp("<input id=a><input id=b><input id=c><input id=d>");
  const [b, c] = [$("b"), $("c")];
  b.addEventListener("keydown", (e: any) => {
    if (e.key === "Tab") c.focus();
  });
  b.focus();
  await tabs(1);
  expect(log).toEqual([
    "focus|||0||||b||0|0",
    "keydown|Tab|9|9|false|||b||0|0",
    "blur|||0||||b||0|0",
    "focus|||0||||c||0|0",
    "blur|||0||||c||0|0",
    "focus|||0||||d||0|0",
    "keyup|Tab|9|9|false|||d||0|0",
    "AT d"
  ]);
  at();
  expect(log.at(-1)).toBe("AT d");
});

test("tab-keydown-prevent", async () => {
  setUp("<input id=a><input id=b>");
  const [a] = [$("a")];
  a.addEventListener("keydown", (e: any) => e.preventDefault());
  a.focus();
  await tabs(1);
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|Tab|9|9|false|||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "AT a"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("tab-from-nonfocusable-click", async () => {
  setUp("<input id=a><p id=pp>text</p><input id=b>");
  const [a, pp] = [$("a"), $("pp")];
  a.focus();
  await userEvent.click(pp);
  await tabs(1);
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "blur|||0||||a||0|0",
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||b||0|0",
    "keyup|Tab|9|9|false|||b||0|0",
    "AT b"
  ]);
  at();
  expect(log.at(-1)).toBe("AT b");
});

test("tab-from-body-start", async () => {
  setUp("<input id=a><input id=b>");

  await tabs(3);
  expect(log).toEqual([
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "AT a",
    "keydown|Tab|9|9|false|||a||0|0",
    "blur|||0||||a||0|0",
    "focus|||0||||b||0|0",
    "keyup|Tab|9|9|false|||b||0|0",
    "AT b",
    "keydown|Tab|9|9|false|||b||0|0",
    "blur|||0||||b||0|0",
    "keyup|Tab|9|9|false|||body|||",
    "AT body"
  ]);
  at();
  expect(log.at(-1)).toBe("AT body");
});

test("tab-past-end", async () => {
  setUp("<input id=a><input id=b>");
  const [b] = [$("b")];
  b.focus();
  await tabs(2);
  expect(log).toEqual([
    "focus|||0||||b||0|0",
    "keydown|Tab|9|9|false|||b||0|0",
    "blur|||0||||b||0|0",
    "keyup|Tab|9|9|false|||body|||",
    "AT body",
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "AT a"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("tab-focus-removed", async () => {
  setUp("<input id=a><input id=b><input id=c>");
  const [b] = [$("b")];
  b.focus();
  b.remove();
  await tabs(1);
  expect(log).toEqual([
    "focus|||0||||b||0|0",
    "blur|||0||||b||0|0",
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||c||0|0",
    "keyup|Tab|9|9|false|||c||0|0",
    "AT c"
  ]);
  at();
  expect(log.at(-1)).toBe("AT c");
});

test("tab-appended-popup", async () => {
  setUp("<input id=a><input id=b><div id=pop></div>");
  const [a] = [$("a")];
  a.focus();
  const m = document.createElement("div");
  m.innerHTML = "<button id=m1>m</button>";
  document.body.append(m);
  await tabs(3);
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "keydown|Tab|9|9|false|||a||0|0",
    "blur|||0||||a||0|0",
    "focus|||0||||b||0|0",
    "keyup|Tab|9|9|false|||b||0|0",
    "AT b",
    "keydown|Tab|9|9|false|||b||0|0",
    "blur|||0||||b||0|0",
    "focus|||0||||m1|||",
    "keyup|Tab|9|9|false|||m1|||",
    "AT m1",
    "keydown|Tab|9|9|false|||m1|||",
    "blur|||0||||m1|||",
    "keyup|Tab|9|9|false|||body|||",
    "AT body"
  ]);
  at();
  expect(log.at(-1)).toBe("AT body");
});

test("tab-audio-video", async () => {
  setUp("<input id=a><video id=v controls></video><input id=b>");

  await tabs(2);
  expect(log).toEqual([
    "keydown|Tab|9|9|false|||body|||",
    "focus|||0||||a||0|0",
    "keyup|Tab|9|9|false|||a||0|0",
    "AT a",
    "keydown|Tab|9|9|false|||a||0|0",
    "blur|||0||||a||0|0",
    "focus|||0||||v|||",
    "keyup|Tab|9|9|false|||v|||",
    "AT v"
  ]);
  at();
  expect(log.at(-1)).toBe("AT v");
});

test("exec-insertText-input", async () => {
  setUp('<input id=a value="12345">');
  const [a] = [$("a")];
  sel(a, 1, 3);
  log.push("R " + document.execCommand("insertText", false, "XY"));
  log.push("V " + a.value + " " + a.selectionStart);
  log.push("U " + document.execCommand("undo"));
  log.push("V " + a.value);
  log.push("RE " + document.execCommand("redo"));
  log.push("V " + a.value);
  expect(log).toEqual([
    "focus|||0||||a|12345|0|0",
    "input|||0||insertText|XY|a|1XY45|3|3",
    "R true",
    "V 1XY45 3",
    "input|||0||historyUndo||a|12345|1|3",
    "U true",
    "V 12345",
    "input|||0||historyRedo||a|1XY45|3|3",
    "RE true",
    "V 1XY45"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("exec-insertText-unfocused", async () => {
  setUp('<input id=a value="12345"><button id=b>b</button>');
  const [a, b] = [$("a"), $("b")];
  b.focus();
  a.setSelectionRange(1, 3);
  log.push("R " + document.execCommand("insertText", false, "XY"));
  log.push("V " + a.value);
  expect(log).toEqual(["focus|||0||||b|||", "R false", "V 12345"]);
  at();
  expect(log.at(-1)).toBe("AT b");
});

test("exec-insertText-then-key-undo", async () => {
  setUp('<input id=a value="">');
  const [a] = [$("a")];
  a.focus();
  document.execCommand("insertText", false, "12");
  await userEvent.keyboard("{Control>}z{/Control}");
  log.push("V " + a.value);
  await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
  log.push("V " + a.value);
  expect(log).toEqual([
    "focus|||0||||a||0|0",
    "input|||0||insertText|12|a|12|2|2",
    "keydown|Control|17|17|false|||a|12|2|2",
    "keydown|z|90|90|false|||a|12|2|2",
    "beforeinput|||0||historyUndo||a|12|2|2",
    "input|||0||historyUndo||a||0|0",
    "keyup|z|90|90|false|||a||0|0",
    "keyup|Control|17|17|false|||a||0|0",
    "V ",
    "keydown|Control|17|17|false|||a||0|0",
    "keydown|Shift|16|16|false|||a||0|0",
    "keydown|z|90|90|false|||a||0|0",
    "beforeinput|||0||historyRedo||a||0|0",
    "input|||0||historyRedo||a|12|2|2",
    "keyup|z|90|90|false|||a|12|2|2",
    "keyup|Shift|16|16|false|||a|12|2|2",
    "keyup|Control|17|17|false|||a|12|2|2",
    "V 12"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("exec-insertText-maxlength", async () => {
  setUp('<input id=a value="12345" maxlength=5>');
  const [a] = [$("a")];
  sel(a, 5, 5);
  log.push("R " + document.execCommand("insertText", false, "X"));
  log.push("V " + a.value);
  expect(log).toEqual(["focus|||0||||a|12345|0|0", "R true", "V 12345"]);
  at();
  expect(log.at(-1)).toBe("AT a");
});

test("exec-delete-ce", async () => {
  setUp("<div id=a contenteditable>hello</div>");
  const [a] = [$("a")];
  ceCaret(a.firstChild, 3);
  log.push("R " + document.execCommand("delete"));
  log.push("H " + a.innerHTML);
  log.push("R " + document.execCommand("insertText", false, "Z"));
  log.push("H " + a.innerHTML + " nodes " + a.childNodes.length);
  expect(log).toEqual([
    "focus|||0||||a|hello||",
    "input|||0||deleteContentBackward||a|helo||",
    "R true",
    "H helo",
    "input|||0||insertText|Z|a|heZlo||",
    "R true",
    "H heZlo nodes 1"
  ]);
  at();
  expect(log.at(-1)).toBe("AT a");
});
