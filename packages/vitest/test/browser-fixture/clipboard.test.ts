// Copy, cut and paste against Chromium 158: each case's event log was recorded with
// Playwright's keyboard (Control+C, Control+X, Control+V) in Chromium 158.0.8127.36, after a
// copy that puts "PRIME" on the clipboard, and Vitest's userEvent.copy(), cut() and paste()
// here use Meta on macOS. See docs/design/editing.md. Generated from the probe recordings;
// the select event (queued, so its position varies) is not recorded.
import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";

const mac = navigator.platform.startsWith("Mac");
const TYPES = [
  "keydown",
  "copy",
  "cut",
  "paste",
  "beforeinput",
  "input",
  "change",
  "focus",
  "blur",
  "click",
  "keyup"
];
let log: string[] = [];
const describe = (el: any) => (!el ? "null" : el.nodeType === 3 ? "#text" : el.id || el.localName);
const value = (el: any) =>
  el && el.nodeType === 1
    ? el.value !== undefined && el.localName !== "button" && el.localName !== "option"
      ? el.value
      : el.innerHTML
    : "";
const record = (e: any) => {
  const t = e.type;
  const el = e.target;
  const parts = [t, describe(el)];
  if (t === "keydown" || t === "keyup") {
    const key = mac && e.key === "Meta" ? "Control" : e.key;
    if (!["c", "x", "v", "z", "Control"].includes(key)) return;
    parts.push(key);
  }
  if (t === "copy" || t === "cut" || t === "paste") {
    const cd = e.clipboardData;
    parts.push(
      `b=${e.bubbles},c=${e.cancelable},cp=${e.composed},cd=` +
        (cd
          ? "[" + [...cd.types].join(",") + "]" + JSON.stringify(cd.getData("text/plain"))
          : "null")
    );
  }
  if (t === "beforeinput" || t === "input") {
    parts.push(
      e.inputType ?? "",
      JSON.stringify(e.data ?? null),
      e.dataTransfer
        ? "dt[" +
            [...e.dataTransfer.types].join(",") +
            "]" +
            JSON.stringify(e.dataTransfer.getData("text/plain"))
        : "nodt"
    );
    parts.push(`b=${e.bubbles},c=${e.cancelable},cp=${e.composed},ctor=${e.constructor.name}`);
  }
  if (t === "change")
    parts.push(`b=${e.bubbles},c=${e.cancelable},cp=${e.composed},ctor=${e.constructor.name}`);
  parts.push(JSON.stringify(value(el)));
  if (el && el.selectionStart != null) parts.push(el.selectionStart + "-" + el.selectionEnd);
  log.push(parts.join("|"));
};

// The listeners each case adds go on the document; afterEach clears them.
const added: [string, any][] = [];
const addListener = (type: string, listener: any) => {
  added.push([type, listener]);
  document.addEventListener(type, listener);
};

afterEach(() => {
  for (const type of TYPES) document.removeEventListener(type, record, true);
  for (const [type, listener] of added.splice(0)) document.removeEventListener(type, listener);
  (document.activeElement as HTMLElement | null)?.blur?.();
  getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

async function run(html: string, steps: (() => unknown)[]) {
  document.body.innerHTML = html;
  log = [];
  for (const type of TYPES) document.addEventListener(type, record, true);
  for (const step of steps) await step();
  const fields = [...document.querySelectorAll<any>("input,textarea,select,[contenteditable]")]
    .map((e) => e.id + "=" + JSON.stringify(e.value ?? e.innerHTML))
    .join(" ");
  const active: any = document.activeElement;
  log.push("FINAL|" + fields + " active=" + (active.id || active.localName));
  return log;
}

const $ = (id: string): any => document.getElementById(id);
const sel = (id: string, start: number, end: number) => {
  $(id).focus();
  $(id).setSelectionRange(start, end);
};
const prime = [
  () => {
    const input = document.createElement("input");
    input.id = "prime";
    input.value = "PRIME";
    document.body.prepend(input);
    input.focus();
    input.select();
  },
  () => userEvent.copy(),
  () => $("prime").remove()
];

test("clipboard commands use the platform modifier and release it", async () => {
  document.body.innerHTML = '<input id="source" value="hello">';
  sel("source", 1, 4);
  const keys: [string, string, boolean, boolean][] = [];
  const recordKey = (event: KeyboardEvent) => {
    keys.push([event.type, event.key, event.ctrlKey, event.metaKey]);
  };
  addListener("keydown", recordKey);
  addListener("keyup", recordKey);
  await userEvent.copy();
  await userEvent.cut();
  expect($("source").value).toBe("ho");
  await userEvent.paste();
  expect($("source").value).toBe("hello");
  const modifier = mac ? "Meta" : "Control";
  expect(keys).toEqual(
    ["c", "x", "v"].flatMap((key) => [
      ["keydown", modifier, !mac, mac],
      ["keydown", key, !mac, mac],
      ["keyup", key, !mac, mac],
      ["keyup", modifier, false, false]
    ])
  );
});

test("copy-paste-input", async () => {
  const result = await run("<input id=a value=hello><input id=b value=XY>", [
    ...prime,
    async () => {
      sel("a", 1, 4);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 1, 1);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|1-4',
    'keydown|a|c|"hello"|1-4',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|1-4',
    'keyup|a|c|"hello"|1-4',
    'keyup|a|Control|"hello"|1-4',
    'blur|a|"hello"|1-4',
    'focus|b|"XY"|0-0',
    'keydown|b|Control|"XY"|1-1',
    'keydown|b|v|"XY"|1-1',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"ell"|"XY"|1-1',
    'beforeinput|b|insertFromPaste|"ell"|nodt|b=true,c=true,cp=true,ctor=InputEvent|"XY"|1-1',
    'input|b|insertFromPaste|"ell"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"XellY"|4-4',
    'keyup|b|v|"XellY"|4-4',
    'keyup|b|Control|"XellY"|4-4',
    'FINAL|a="hello" b="XellY" active=b'
  ]);
});

test("cut-input-undo-redo", async () => {
  const result = await run("<input id=a value=hello>", [
    ...prime,
    async () => {
      sel("a", 1, 4);
    },
    () => userEvent.cut(),
    () => userEvent.keyboard("{Control>}z{/Control}"),
    () => userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}")
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|1-4',
    'keydown|a|x|"hello"|1-4',
    'cut|a|b=true,c=true,cp=true,cd=[]""|"hello"|1-4',
    'beforeinput|a|deleteByCut|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"hello"|1-4',
    'input|a|deleteByCut|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"ho"|1-1',
    'keyup|a|x|"ho"|1-1',
    'keyup|a|Control|"ho"|1-1',
    'keydown|a|Control|"ho"|1-1',
    'keydown|a|z|"ho"|1-1',
    'beforeinput|a|historyUndo|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"ho"|1-1',
    'input|a|historyUndo|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"hello"|1-4',
    'keyup|a|z|"hello"|1-4',
    'keyup|a|Control|"hello"|1-4',
    'keydown|a|Control|"hello"|1-4',
    'keydown|a|z|"hello"|1-4',
    'beforeinput|a|historyRedo|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"hello"|1-4',
    'input|a|historyRedo|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"ho"|1-1',
    'keyup|a|z|"ho"|1-1',
    'keyup|a|Control|"ho"|1-1',
    'FINAL|a="ho" active=a'
  ]);
});

test("paste-undo", async () => {
  const result = await run("<input id=a value=hello><input id=b value=XY>", [
    ...prime,
    async () => {
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 2);
    },
    () => userEvent.paste(),
    () => userEvent.keyboard("{Control>}z{/Control}")
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|c|"hello"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'keyup|a|c|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'blur|a|"hello"|0-2',
    'focus|b|"XY"|0-0',
    'keydown|b|Control|"XY"|0-2',
    'keydown|b|v|"XY"|0-2',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"he"|"XY"|0-2',
    'beforeinput|b|insertFromPaste|"he"|nodt|b=true,c=true,cp=true,ctor=InputEvent|"XY"|0-2',
    'input|b|insertFromPaste|"he"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"he"|2-2',
    'keyup|b|v|"he"|2-2',
    'keyup|b|Control|"he"|2-2',
    'keydown|b|Control|"he"|2-2',
    'keydown|b|z|"he"|2-2',
    'beforeinput|b|historyUndo|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"he"|2-2',
    'input|b|historyUndo|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"XY"|0-2',
    'keyup|b|z|"XY"|0-2',
    'keyup|b|Control|"XY"|0-2',
    'FINAL|a="hello" b="XY" active=b'
  ]);
});

test("paste-then-type-undo", async () => {
  const result = await run("<input id=a value=ab><input id=b value=>", [
    ...prime,
    async () => {
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste(),
    () => userEvent.keyboard("q"),
    () => userEvent.keyboard("{Control>}z{/Control}"),
    () => userEvent.keyboard("{Control>}z{/Control}")
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"ab"|0-0',
    'keydown|a|Control|"ab"|0-2',
    'keydown|a|c|"ab"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"ab"|0-2',
    'keyup|a|c|"ab"|0-2',
    'keyup|a|Control|"ab"|0-2',
    'blur|a|"ab"|0-2',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"ab"|""|0-0',
    'beforeinput|b|insertFromPaste|"ab"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"ab"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"ab"|2-2',
    'keyup|b|v|"ab"|2-2',
    'keyup|b|Control|"ab"|2-2',
    'beforeinput|b|insertText|"q"|nodt|b=true,c=true,cp=true,ctor=InputEvent|"ab"|2-2',
    'input|b|insertText|"q"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"abq"|3-3',
    'keydown|b|Control|"abq"|3-3',
    'keydown|b|z|"abq"|3-3',
    'beforeinput|b|historyUndo|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"abq"|3-3',
    'input|b|historyUndo|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"ab"|2-2',
    'keyup|b|z|"ab"|2-2',
    'keyup|b|Control|"ab"|2-2',
    'keydown|b|Control|"ab"|2-2',
    'keydown|b|z|"ab"|2-2',
    'beforeinput|b|historyUndo|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"ab"|2-2',
    'input|b|historyUndo|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|""|0-0',
    'keyup|b|z|""|0-0',
    'keyup|b|Control|""|0-0',
    'FINAL|a="ab" b="" active=b'
  ]);
});

test("copy-collapsed", async () => {
  const result = await run("<input id=a value=hello><input id=b value=>", [
    ...prime,
    async () => {
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      sel("a", 3, 3);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|c|"hello"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'keyup|a|c|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'keydown|a|Control|"hello"|3-3',
    'keydown|a|c|"hello"|3-3',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|3-3',
    'keyup|a|c|"hello"|3-3',
    'keyup|a|Control|"hello"|3-3',
    'blur|a|"hello"|3-3',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"he"|""|0-0',
    'beforeinput|b|insertFromPaste|"he"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"he"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"he"|2-2',
    'keyup|b|v|"he"|2-2',
    'keyup|b|Control|"he"|2-2',
    'FINAL|a="hello" b="he" active=b'
  ]);
});

test("copy-setdata-prevent", async () => {
  const result = await run("<input id=a value=hello><input id=b value=>", [
    ...prime,
    async () => {
      addListener("copy", (e: any) => {
        e.clipboardData.setData("text/plain", "custom");
        e.clipboardData.setData("text/html", "<b>c</b>");
        e.preventDefault();
      });
      sel("a", 0, 5);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-5',
    'keydown|a|c|"hello"|0-5',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-5',
    'keyup|a|c|"hello"|0-5',
    'keyup|a|Control|"hello"|0-5',
    'blur|a|"hello"|0-5',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain,text/html]"custom"|""|0-0',
    'beforeinput|b|insertFromPaste|"custom"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"custom"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"custom"|6-6',
    'keyup|b|v|"custom"|6-6',
    'keyup|b|Control|"custom"|6-6',
    'FINAL|a="hello" b="custom" active=b'
  ]);
});

test("copy-setdata-no-prevent", async () => {
  const result = await run("<input id=a value=hello><input id=b value=>", [
    ...prime,
    async () => {
      addListener("copy", (e: any) => {
        e.clipboardData.setData("text/plain", "custom");
      });
      sel("a", 0, 5);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-5',
    'keydown|a|c|"hello"|0-5',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-5',
    'keyup|a|c|"hello"|0-5',
    'keyup|a|Control|"hello"|0-5',
    'blur|a|"hello"|0-5',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"hello"|""|0-0',
    'beforeinput|b|insertFromPaste|"hello"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"hello"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"hello"|5-5',
    'keyup|b|v|"hello"|5-5',
    'keyup|b|Control|"hello"|5-5',
    'FINAL|a="hello" b="hello" active=b'
  ]);
});

test("copy-prevent-nodata", async () => {
  const result = await run("<input id=a value=hello><input id=b value=old>", [
    ...prime,
    async () => {
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      addListener("copy", (e: any) => e.preventDefault());
      sel("a", 2, 5);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 3, 3);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|c|"hello"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'keyup|a|c|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'keydown|a|Control|"hello"|2-5',
    'keydown|a|c|"hello"|2-5',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|2-5',
    'keyup|a|c|"hello"|2-5',
    'keyup|a|Control|"hello"|2-5',
    'blur|a|"hello"|2-5',
    'focus|b|"old"|0-0',
    'keydown|b|Control|"old"|3-3',
    'keydown|b|v|"old"|3-3',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"he"|"old"|3-3',
    'beforeinput|b|insertFromPaste|"he"|nodt|b=true,c=true,cp=true,ctor=InputEvent|"old"|3-3',
    'input|b|insertFromPaste|"he"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"oldhe"|5-5',
    'keyup|b|v|"oldhe"|5-5',
    'keyup|b|Control|"oldhe"|5-5',
    'FINAL|a="hello" b="oldhe" active=b'
  ]);
});

test("cut-prevent", async () => {
  const result = await run("<input id=a value=hello><input id=b value=>", [
    ...prime,
    async () => {
      addListener("cut", (e: any) => e.preventDefault());
      sel("a", 0, 2);
    },
    () => userEvent.cut(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|x|"hello"|0-2',
    'cut|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'keyup|a|x|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'blur|a|"hello"|0-2',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"PRIME"|""|0-0',
    'beforeinput|b|insertFromPaste|"PRIME"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"PRIME"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"PRIME"|5-5',
    'keyup|b|v|"PRIME"|5-5',
    'keyup|b|Control|"PRIME"|5-5',
    'FINAL|a="hello" b="PRIME" active=b'
  ]);
});

test("paste-prevent", async () => {
  const result = await run("<input id=a value=hello><input id=b value=>", [
    ...prime,
    async () => {
      addListener("paste", (e: any) => e.preventDefault());
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|c|"hello"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'keyup|a|c|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'blur|a|"hello"|0-2',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"he"|""|0-0',
    'keyup|b|v|""|0-0',
    'keyup|b|Control|""|0-0',
    'FINAL|a="hello" b="" active=b'
  ]);
});

test("paste-beforeinput-cancel", async () => {
  const result = await run("<input id=a value=hello><input id=b value=>", [
    ...prime,
    async () => {
      addListener("beforeinput", (e: any) => e.preventDefault());
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|c|"hello"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'keyup|a|c|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'blur|a|"hello"|0-2',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"he"|""|0-0',
    'beforeinput|b|insertFromPaste|"he"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'keyup|b|v|""|0-0',
    'keyup|b|Control|""|0-0',
    'FINAL|a="hello" b="" active=b'
  ]);
});

test("cut-beforeinput-cancel", async () => {
  const result = await run("<input id=a value=hello><input id=b value=>", [
    ...prime,
    async () => {
      addListener("beforeinput", (e: any) => e.preventDefault());
      sel("a", 0, 2);
    },
    () => userEvent.cut(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|x|"hello"|0-2',
    'cut|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'beforeinput|a|deleteByCut|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"hello"|0-2',
    'keyup|a|x|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'blur|a|"hello"|0-2',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"he"|""|0-0',
    'beforeinput|b|insertFromPaste|"he"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'keyup|b|v|""|0-0',
    'keyup|b|Control|""|0-0',
    'FINAL|a="hello" b="" active=b'
  ]);
});

test("cut-readonly", async () => {
  const result = await run("<input id=a value=hello readonly><input id=b value=>", [
    ...prime,
    async () => {
      sel("a", 0, 2);
    },
    () => userEvent.cut(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|x|"hello"|0-2',
    'cut|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'keyup|a|x|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'blur|a|"hello"|0-2',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"PRIME"|""|0-0',
    'beforeinput|b|insertFromPaste|"PRIME"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"PRIME"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"PRIME"|5-5',
    'keyup|b|v|"PRIME"|5-5',
    'keyup|b|Control|"PRIME"|5-5',
    'FINAL|a="hello" b="PRIME" active=b'
  ]);
});

test("paste-readonly", async () => {
  const result = await run("<input id=a value=hello><input id=b value=xy readonly>", [
    ...prime,
    async () => {
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|c|"hello"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'keyup|a|c|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'blur|a|"hello"|0-2',
    'focus|b|"xy"|0-0',
    'keydown|b|Control|"xy"|0-0',
    'keydown|b|v|"xy"|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"he"|"xy"|0-0',
    'keyup|b|v|"xy"|0-0',
    'keyup|b|Control|"xy"|0-0',
    'FINAL|a="hello" b="xy" active=b'
  ]);
});

test("paste-maxlength", async () => {
  const result = await run("<input id=a value=hello><input id=b value=xy maxlength=4>", [
    ...prime,
    async () => {
      sel("a", 0, 5);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 1, 1);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-5',
    'keydown|a|c|"hello"|0-5',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-5',
    'keyup|a|c|"hello"|0-5',
    'keyup|a|Control|"hello"|0-5',
    'blur|a|"hello"|0-5',
    'focus|b|"xy"|0-0',
    'keydown|b|Control|"xy"|1-1',
    'keydown|b|v|"xy"|1-1',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"hello"|"xy"|1-1',
    'beforeinput|b|insertFromPaste|"hello"|nodt|b=true,c=true,cp=true,ctor=InputEvent|"xy"|1-1',
    'input|b|insertFromPaste|"he"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"xhey"|3-3',
    'keyup|b|v|"xhey"|3-3',
    'keyup|b|Control|"xhey"|3-3',
    'FINAL|a="hello" b="xhey" active=b'
  ]);
});

test("paste-maxlength-full", async () => {
  const result = await run("<input id=a value=hello><input id=b value=wxyz maxlength=4>", [
    ...prime,
    async () => {
      sel("a", 0, 5);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 1, 1);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-5',
    'keydown|a|c|"hello"|0-5',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-5',
    'keyup|a|c|"hello"|0-5',
    'keyup|a|Control|"hello"|0-5',
    'blur|a|"hello"|0-5',
    'focus|b|"wxyz"|0-0',
    'keydown|b|Control|"wxyz"|1-1',
    'keydown|b|v|"wxyz"|1-1',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"hello"|"wxyz"|1-1',
    'beforeinput|b|insertFromPaste|"hello"|nodt|b=true,c=true,cp=true,ctor=InputEvent|"wxyz"|1-1',
    'input|b|insertFromPaste|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"wxyz"|1-1',
    'keyup|b|v|"wxyz"|1-1',
    'keyup|b|Control|"wxyz"|1-1',
    'FINAL|a="hello" b="wxyz" active=b'
  ]);
});

test("paste-multiline-input", async () => {
  const result = await run("<textarea id=a>l1\nl2\r\nl3</textarea><input id=b value=>", [
    ...prime,
    async () => {
      sel("a", 0, 9);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"l1\\nl2\\nl3"|0-0',
    'keydown|a|Control|"l1\\nl2\\nl3"|0-8',
    'keydown|a|c|"l1\\nl2\\nl3"|0-8',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"l1\\nl2\\nl3"|0-8',
    'keyup|a|c|"l1\\nl2\\nl3"|0-8',
    'keyup|a|Control|"l1\\nl2\\nl3"|0-8',
    'blur|a|"l1\\nl2\\nl3"|0-8',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"l1\\nl2\\nl3"|""|0-0',
    'beforeinput|b|insertFromPaste|"l1\\nl2\\nl3"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"l1 l2 l3"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"l1 l2 l3"|8-8',
    'keyup|b|v|"l1 l2 l3"|8-8',
    'keyup|b|Control|"l1 l2 l3"|8-8',
    'FINAL|a="l1\\nl2\\nl3" b="l1 l2 l3" active=b'
  ]);
});

test("paste-multiline-textarea", async () => {
  const result = await run("<textarea id=a>l1\nl2</textarea><textarea id=b>xy</textarea>", [
    ...prime,
    async () => {
      sel("a", 0, 5);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 1, 1);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"l1\\nl2"|0-0',
    'keydown|a|Control|"l1\\nl2"|0-5',
    'keydown|a|c|"l1\\nl2"|0-5',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"l1\\nl2"|0-5',
    'keyup|a|c|"l1\\nl2"|0-5',
    'keyup|a|Control|"l1\\nl2"|0-5',
    'blur|a|"l1\\nl2"|0-5',
    'focus|b|"xy"|0-0',
    'keydown|b|Control|"xy"|1-1',
    'keydown|b|v|"xy"|1-1',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"l1\\nl2"|"xy"|1-1',
    'beforeinput|b|insertFromPaste|"l1\\nl2"|nodt|b=true,c=true,cp=true,ctor=InputEvent|"xy"|1-1',
    'input|b|insertFromPaste|"l1\\nl2"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"xl1\\nl2y"|6-6',
    'keyup|b|v|"xl1\\nl2y"|6-6',
    'keyup|b|Control|"xl1\\nl2y"|6-6',
    'FINAL|a="l1\\nl2" b="xl1\\nl2y" active=b'
  ]);
});

test("cut-textarea", async () => {
  const result = await run("<textarea id=a>l1\nl2</textarea>", [
    ...prime,
    async () => {
      sel("a", 1, 4);
    },
    () => userEvent.cut()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"l1\\nl2"|0-0',
    'keydown|a|Control|"l1\\nl2"|1-4',
    'keydown|a|x|"l1\\nl2"|1-4',
    'cut|a|b=true,c=true,cp=true,cd=[]""|"l1\\nl2"|1-4',
    'beforeinput|a|deleteByCut|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"l1\\nl2"|1-4',
    'input|a|deleteByCut|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"l2"|1-1',
    'keyup|a|x|"l2"|1-1',
    'keyup|a|Control|"l2"|1-1',
    'FINAL|a="l2" active=a'
  ]);
});

test("page-selection-copy", async () => {
  const result = await run("<p id=p>Some <b id=bb>bold</b> text</p><input id=b value=>", [
    ...prime,
    async () => {
      getSelection()!.setBaseAndExtent($("p").firstChild, 2, $("bb").firstChild, 2);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'keydown|body|Control|"<p id=\\"p\\">Some <b id=\\"bb\\">bold</b> text</p><input id=\\"b\\" value=\\"\\">"',
    'keydown|body|c|"<p id=\\"p\\">Some <b id=\\"bb\\">bold</b> text</p><input id=\\"b\\" value=\\"\\">"',
    'copy|p|b=true,c=true,cp=true,cd=[]""|"Some <b id=\\"bb\\">bold</b> text"',
    'keyup|body|c|"<p id=\\"p\\">Some <b id=\\"bb\\">bold</b> text</p><input id=\\"b\\" value=\\"\\">"',
    'keyup|body|Control|"<p id=\\"p\\">Some <b id=\\"bb\\">bold</b> text</p><input id=\\"b\\" value=\\"\\">"',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain,text/html]"me bo"|""|0-0',
    'beforeinput|b|insertFromPaste|"me bo"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"me bo"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"me bo"|5-5',
    'keyup|b|v|"me bo"|5-5',
    'keyup|b|Control|"me bo"|5-5',
    'FINAL|b="me bo" active=b'
  ]);
});

test("page-selection-cut", async () => {
  const result = await run("<p id=p>Some text</p><input id=b value=>", [
    ...prime,
    async () => {
      getSelection()!.setBaseAndExtent($("p").firstChild, 0, $("p").firstChild, 4);
    },
    () => userEvent.cut(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'keydown|body|Control|"<p id=\\"p\\">Some text</p><input id=\\"b\\" value=\\"\\">"',
    'keydown|body|x|"<p id=\\"p\\">Some text</p><input id=\\"b\\" value=\\"\\">"',
    'cut|p|b=true,c=true,cp=true,cd=[]""|"Some text"',
    'keyup|body|x|"<p id=\\"p\\">Some text</p><input id=\\"b\\" value=\\"\\">"',
    'keyup|body|Control|"<p id=\\"p\\">Some text</p><input id=\\"b\\" value=\\"\\">"',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"PRIME"|""|0-0',
    'beforeinput|b|insertFromPaste|"PRIME"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"PRIME"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"PRIME"|5-5',
    'keyup|b|v|"PRIME"|5-5',
    'keyup|b|Control|"PRIME"|5-5',
    'FINAL|b="PRIME" active=b'
  ]);
});

test("nothing-focused", async () => {
  const result = await run("<p id=p>text</p>", [
    ...prime,
    async () => {
      getSelection()!.removeAllRanges();
    },
    () => userEvent.copy(),
    () => userEvent.cut(),
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'keydown|body|Control|"<p id=\\"p\\">text</p>"',
    'keydown|body|c|"<p id=\\"p\\">text</p>"',
    'copy|body|b=true,c=true,cp=true,cd=[]""|"<p id=\\"p\\">text</p>"',
    'keyup|body|c|"<p id=\\"p\\">text</p>"',
    'keyup|body|Control|"<p id=\\"p\\">text</p>"',
    'keydown|body|Control|"<p id=\\"p\\">text</p>"',
    'keydown|body|x|"<p id=\\"p\\">text</p>"',
    'cut|body|b=true,c=true,cp=true,cd=[]""|"<p id=\\"p\\">text</p>"',
    'keyup|body|x|"<p id=\\"p\\">text</p>"',
    'keyup|body|Control|"<p id=\\"p\\">text</p>"',
    'keydown|body|Control|"<p id=\\"p\\">text</p>"',
    'keydown|body|v|"<p id=\\"p\\">text</p>"',
    'paste|body|b=true,c=true,cp=true,cd=[text/plain]"PRIME"|"<p id=\\"p\\">text</p>"',
    'keyup|body|v|"<p id=\\"p\\">text</p>"',
    'keyup|body|Control|"<p id=\\"p\\">text</p>"',
    "FINAL| active=body"
  ]);
});

test("paste-nonedit-focus", async () => {
  const result = await run("<input id=a value=hello><button id=btn>b</button>", [
    ...prime,
    async () => {
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      $("btn").focus();
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|c|"hello"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'keyup|a|c|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'blur|a|"hello"|0-2',
    'focus|btn|"b"',
    'keydown|btn|Control|"b"',
    'keydown|btn|v|"b"',
    'paste|btn|b=true,c=true,cp=true,cd=[text/plain]"he"|"b"',
    'keyup|btn|v|"b"',
    'keyup|btn|Control|"b"',
    'FINAL|a="hello" active=btn'
  ]);
});

test("ce-paste-text", async () => {
  const result = await run("<input id=a value=hello><div id=ce contenteditable>abc</div>", [
    ...prime,
    async () => {
      sel("a", 1, 3);
    },
    () => userEvent.copy(),
    async () => {
      const ce = $("ce");
      ce.focus();
      getSelection()!.collapse(ce.firstChild, 1);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|1-3',
    'keydown|a|c|"hello"|1-3',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|1-3',
    'keyup|a|c|"hello"|1-3',
    'keyup|a|Control|"hello"|1-3',
    'blur|a|"hello"|1-3',
    'focus|ce|"abc"',
    'keydown|ce|Control|"abc"',
    'keydown|ce|v|"abc"',
    'paste|ce|b=true,c=true,cp=true,cd=[text/plain]"el"|"abc"',
    'beforeinput|ce|insertFromPaste|null|dt[text/plain]"el"|b=true,c=true,cp=true,ctor=InputEvent|"abc"',
    'input|ce|insertFromPaste|null|dt[text/plain]"el"|b=true,c=false,cp=true,ctor=InputEvent|"aelbc"',
    'keyup|ce|v|"aelbc"',
    'keyup|ce|Control|"aelbc"',
    'FINAL|a="hello" ce="aelbc" active=ce'
  ]);
});

test("ce-paste-multiline", async () => {
  const result = await run("<textarea id=a>l1\nl2</textarea><div id=ce contenteditable>abc</div>", [
    ...prime,
    async () => {
      sel("a", 0, 5);
    },
    () => userEvent.copy(),
    async () => {
      const ce = $("ce");
      ce.focus();
      getSelection()!.collapse(ce.firstChild, 3);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"l1\\nl2"|0-0',
    'keydown|a|Control|"l1\\nl2"|0-5',
    'keydown|a|c|"l1\\nl2"|0-5',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"l1\\nl2"|0-5',
    'keyup|a|c|"l1\\nl2"|0-5',
    'keyup|a|Control|"l1\\nl2"|0-5',
    'blur|a|"l1\\nl2"|0-5',
    'focus|ce|"abc"',
    'keydown|ce|Control|"abc"',
    'keydown|ce|v|"abc"',
    'paste|ce|b=true,c=true,cp=true,cd=[text/plain]"l1\\nl2"|"abc"',
    'beforeinput|ce|insertFromPaste|null|dt[text/plain]"l1\\nl2"|b=true,c=true,cp=true,ctor=InputEvent|"abc"',
    'input|ce|insertFromPaste|null|dt[text/plain]"l1\\nl2"|b=true,c=false,cp=true,ctor=InputEvent|"abcl1<div>l2</div>"',
    'keyup|ce|v|"abcl1<div>l2</div>"',
    'keyup|ce|Control|"abcl1<div>l2</div>"',
    'FINAL|a="l1\\nl2" ce="abcl1<div>l2</div>" active=ce'
  ]);
});

test("ce-cut", async () => {
  const result = await run("<div id=ce contenteditable>abcdef</div><input id=b value=>", [
    ...prime,
    async () => {
      const ce = $("ce");
      ce.focus();
      getSelection()!.setBaseAndExtent(ce.firstChild, 1, ce.firstChild, 3);
    },
    () => userEvent.cut(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|ce|"abcdef"',
    'keydown|ce|Control|"abcdef"',
    'keydown|ce|x|"abcdef"',
    'cut|ce|b=true,c=true,cp=true,cd=[]""|"abcdef"',
    'beforeinput|ce|deleteByCut|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"abcdef"',
    'input|ce|deleteByCut|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"adef"',
    'keyup|ce|x|"adef"',
    'keyup|ce|Control|"adef"',
    'blur|ce|"adef"',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain,text/html]"bc"|""|0-0',
    'beforeinput|b|insertFromPaste|"bc"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"bc"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"bc"|2-2',
    'keyup|b|v|"bc"|2-2',
    'keyup|b|Control|"bc"|2-2',
    'FINAL|ce="adef" b="bc" active=b'
  ]);
});

test("ce-copy-to-ce", async () => {
  const result = await run(
    "<div id=ce contenteditable>ab<b>cd</b>ef</div><div id=ce2 contenteditable>xy</div>",
    [
      ...prime,
      async () => {
        const ce = $("ce");
        ce.focus();
        getSelection()!.setBaseAndExtent(ce.firstChild, 1, ce.querySelector("b").firstChild, 1);
      },
      () => userEvent.copy(),
      async () => {
        const c2 = $("ce2");
        c2.focus();
        getSelection()!.collapse(c2.firstChild, 1);
      },
      () => userEvent.paste()
    ]
  );
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|ce|"ab<b>cd</b>ef"',
    'keydown|ce|Control|"ab<b>cd</b>ef"',
    'keydown|ce|c|"ab<b>cd</b>ef"',
    'copy|ce|b=true,c=true,cp=true,cd=[]""|"ab<b>cd</b>ef"',
    'keyup|ce|c|"ab<b>cd</b>ef"',
    'keyup|ce|Control|"ab<b>cd</b>ef"',
    'blur|ce|"ab<b>cd</b>ef"',
    'focus|ce2|"xy"',
    'keydown|ce2|Control|"xy"',
    'keydown|ce2|v|"xy"',
    'paste|ce2|b=true,c=true,cp=true,cd=[text/plain,text/html]"bc"|"xy"',
    'beforeinput|ce2|insertFromPaste|null|dt[text/plain,text/html]"bc"|b=true,c=true,cp=true,ctor=InputEvent|"xy"',
    'input|ce2|insertFromPaste|null|dt[text/plain,text/html]"bc"|b=true,c=false,cp=true,ctor=InputEvent|"xb<b>c</b>y"',
    'keyup|ce2|v|"xb<b>c</b>y"',
    'keyup|ce2|Control|"xb<b>c</b>y"',
    'FINAL|ce="ab<b>cd</b>ef" ce2="xb<b>c</b>y" active=ce2'
  ]);
});

test("ce-plaintext-paste", async () => {
  const result = await run(
    "<textarea id=a>l1\nl2</textarea><div id=ce contenteditable=plaintext-only>abc</div>",
    [
      ...prime,
      async () => {
        sel("a", 0, 5);
      },
      () => userEvent.copy(),
      async () => {
        const ce = $("ce");
        ce.focus();
        getSelection()!.collapse(ce.firstChild, 3);
      },
      () => userEvent.paste()
    ]
  );
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"l1\\nl2"|0-0',
    'keydown|a|Control|"l1\\nl2"|0-5',
    'keydown|a|c|"l1\\nl2"|0-5',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"l1\\nl2"|0-5',
    'keyup|a|c|"l1\\nl2"|0-5',
    'keyup|a|Control|"l1\\nl2"|0-5',
    'blur|a|"l1\\nl2"|0-5',
    'focus|ce|"abc"',
    'keydown|ce|Control|"abc"',
    'keydown|ce|v|"abc"',
    'paste|ce|b=true,c=true,cp=true,cd=[text/plain]"l1\\nl2"|"abc"',
    'beforeinput|ce|insertFromPaste|"l1\\nl2"|nodt|b=true,c=true,cp=true,ctor=InputEvent|"abc"',
    'input|ce|insertFromPaste|"l1\\nl2"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"abcl1\\nl2"',
    'keyup|ce|v|"abcl1\\nl2"',
    'keyup|ce|Control|"abcl1\\nl2"',
    'FINAL|a="l1\\nl2" ce="abcl1\\nl2" active=ce'
  ]);
});

// Not matched: native-dom keeps a number field's caret at the end (no selection API), so the paste goes after "5"; Chromium focus() puts it at the start
test.fails("paste-number", async () => {
  const result = await run("<input id=a value=12x><input id=b type=number value=5>", [
    ...prime,
    async () => {
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      $("b").focus();
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"12x"|0-0',
    'keydown|a|Control|"12x"|0-2',
    'keydown|a|c|"12x"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"12x"|0-2',
    'keyup|a|c|"12x"|0-2',
    'keyup|a|Control|"12x"|0-2',
    'blur|a|"12x"|0-2',
    'focus|b|"5"',
    'keydown|b|Control|"5"',
    'keydown|b|v|"5"',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"12"|"5"',
    'beforeinput|b|insertFromPaste|"12"|nodt|b=true,c=true,cp=true,ctor=InputEvent|"5"',
    'input|b|insertFromPaste|"12"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"125"',
    'keyup|b|v|"125"',
    'keyup|b|Control|"125"',
    'FINAL|a="12x" b="125" active=b'
  ]);
});

test("paste-blur-change", async () => {
  const result = await run("<input id=a value=hello><input id=b value=>", [
    ...prime,
    async () => {
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste(),
    async () => {
      $("b").blur();
    }
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-2',
    'keydown|a|c|"hello"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-2',
    'keyup|a|c|"hello"|0-2',
    'keyup|a|Control|"hello"|0-2',
    'blur|a|"hello"|0-2',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"he"|""|0-0',
    'beforeinput|b|insertFromPaste|"he"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"he"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"he"|2-2',
    'keyup|b|v|"he"|2-2',
    'keyup|b|Control|"he"|2-2',
    'change|b|b=true,c=false,cp=false,ctor=Event|"he"|2-2',
    'blur|b|"he"|2-2',
    'FINAL|a="hello" b="he" active=body'
  ]);
});

test("cut-beforeinput-cancel-clip", async () => {
  const result = await run("<input id=a value=hello><input id=b value=>", [
    ...prime,
    async () => {
      addListener("beforeinput", (e: any) => {
        if (e.inputType === "deleteByCut") e.preventDefault();
      });
      sel("a", 0, 3);
    },
    () => userEvent.cut(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-3',
    'keydown|a|x|"hello"|0-3',
    'cut|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-3',
    'beforeinput|a|deleteByCut|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"hello"|0-3',
    'keyup|a|x|"hello"|0-3',
    'keyup|a|Control|"hello"|0-3',
    'blur|a|"hello"|0-3',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"hel"|""|0-0',
    'beforeinput|b|insertFromPaste|"hel"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"hel"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"hel"|3-3',
    'keyup|b|v|"hel"|3-3',
    'keyup|b|Control|"hel"|3-3',
    'FINAL|a="hello" b="hel" active=b'
  ]);
});

test("cut-readonly-clip", async () => {
  const result = await run("<input id=a value=hello readonly><input id=b value=>", [
    ...prime,
    async () => {
      sel("a", 0, 3);
    },
    () => userEvent.cut(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"hello"|0-0',
    'keydown|a|Control|"hello"|0-3',
    'keydown|a|x|"hello"|0-3',
    'cut|a|b=true,c=true,cp=true,cd=[]""|"hello"|0-3',
    'keyup|a|x|"hello"|0-3',
    'keyup|a|Control|"hello"|0-3',
    'blur|a|"hello"|0-3',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"PRIME"|""|0-0',
    'beforeinput|b|insertFromPaste|"PRIME"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"PRIME"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"PRIME"|5-5',
    'keyup|b|v|"PRIME"|5-5',
    'keyup|b|Control|"PRIME"|5-5',
    'FINAL|a="hello" b="PRIME" active=b'
  ]);
});

test("copy-password", async () => {
  const result = await run("<input id=a type=password value=secret><input id=b value=>", [
    ...prime,
    async () => {
      sel("a", 0, 3);
    },
    () => userEvent.copy(),
    () => userEvent.cut(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"secret"|0-0',
    'keydown|a|Control|"secret"|0-3',
    'keydown|a|c|"secret"|0-3',
    'keyup|a|c|"secret"|0-3',
    'keyup|a|Control|"secret"|0-3',
    'keydown|a|Control|"secret"|0-3',
    'keydown|a|x|"secret"|0-3',
    'keyup|a|x|"secret"|0-3',
    'keyup|a|Control|"secret"|0-3',
    'blur|a|"secret"|0-3',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"PRIME"|""|0-0',
    'beforeinput|b|insertFromPaste|"PRIME"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"PRIME"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"PRIME"|5-5',
    'keyup|b|v|"PRIME"|5-5',
    'keyup|b|Control|"PRIME"|5-5',
    'FINAL|a="secret" b="PRIME" active=b'
  ]);
});

// Not matched: native-dom keeps no selection in email fields, so Ctrl+A then Ctrl+C copies nothing
test.fails("copy-email", async () => {
  const result = await run("<input id=a type=email value=a@b.c><input id=b value=>", [
    ...prime,
    async () => {
      $("a").focus();
      document.execCommand("selectAll");
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 0, 0);
    },
    () => userEvent.paste()
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"a@b.c"',
    'keydown|a|Control|"a@b.c"',
    'keydown|a|c|"a@b.c"',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"a@b.c"',
    'keyup|a|c|"a@b.c"',
    'keyup|a|Control|"a@b.c"',
    'blur|a|"a@b.c"',
    'focus|b|""|0-0',
    'keydown|b|Control|""|0-0',
    'keydown|b|v|""|0-0',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"a@b.c"|""|0-0',
    'beforeinput|b|insertFromPaste|"a@b.c"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""|0-0',
    'input|b|insertFromPaste|"a@b.c"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"a@b.c"|5-5',
    'keyup|b|v|"a@b.c"|5-5',
    'keyup|b|Control|"a@b.c"|5-5',
    'FINAL|a="a@b.c" b="a@b.c" active=b'
  ]);
});

test("paste-replace-selection", async () => {
  const result = await run("<input id=a value=abc><input id=b value=12345>", [
    ...prime,
    async () => {
      sel("a", 0, 3);
    },
    () => userEvent.copy(),
    async () => {
      sel("b", 1, 4);
    },
    () => userEvent.paste(),
    () => userEvent.keyboard("{Control>}z{/Control}")
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"abc"|0-0',
    'keydown|a|Control|"abc"|0-3',
    'keydown|a|c|"abc"|0-3',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"abc"|0-3',
    'keyup|a|c|"abc"|0-3',
    'keyup|a|Control|"abc"|0-3',
    'blur|a|"abc"|0-3',
    'focus|b|"12345"|0-0',
    'keydown|b|Control|"12345"|1-4',
    'keydown|b|v|"12345"|1-4',
    'paste|b|b=true,c=true,cp=true,cd=[text/plain]"abc"|"12345"|1-4',
    'beforeinput|b|insertFromPaste|"abc"|nodt|b=true,c=true,cp=true,ctor=InputEvent|"12345"|1-4',
    'input|b|insertFromPaste|"abc"|nodt|b=true,c=false,cp=true,ctor=InputEvent|"1abc5"|4-4',
    'keyup|b|v|"1abc5"|4-4',
    'keyup|b|Control|"1abc5"|4-4',
    'keydown|b|Control|"1abc5"|4-4',
    'keydown|b|z|"1abc5"|4-4',
    'beforeinput|b|historyUndo|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"1abc5"|4-4',
    'input|b|historyUndo|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"12345"|1-4',
    'keyup|b|z|"12345"|1-4',
    'keyup|b|Control|"12345"|1-4',
    'FINAL|a="abc" b="12345" active=b'
  ]);
});

test("ce-cut-undo", async () => {
  const result = await run("<div id=ce contenteditable>abcdef</div>", [
    ...prime,
    async () => {
      const ce = $("ce");
      ce.focus();
      getSelection()!.setBaseAndExtent(ce.firstChild, 1, ce.firstChild, 3);
    },
    () => userEvent.cut(),
    () => userEvent.keyboard("{Control>}z{/Control}")
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|ce|"abcdef"',
    'keydown|ce|Control|"abcdef"',
    'keydown|ce|x|"abcdef"',
    'cut|ce|b=true,c=true,cp=true,cd=[]""|"abcdef"',
    'beforeinput|ce|deleteByCut|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"abcdef"',
    'input|ce|deleteByCut|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"adef"',
    'keyup|ce|x|"adef"',
    'keyup|ce|Control|"adef"',
    'keydown|ce|Control|"adef"',
    'keydown|ce|z|"adef"',
    'beforeinput|ce|historyUndo|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"adef"',
    'input|ce|historyUndo|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"abcdef"',
    'keyup|ce|z|"abcdef"',
    'keyup|ce|Control|"abcdef"',
    'FINAL|ce="abcdef" active=ce'
  ]);
});

test("ce-paste-over-selection", async () => {
  const result = await run("<input id=a value=XY><div id=ce contenteditable>abcdef</div>", [
    ...prime,
    async () => {
      sel("a", 0, 2);
    },
    () => userEvent.copy(),
    async () => {
      const ce = $("ce");
      ce.focus();
      getSelection()!.setBaseAndExtent(ce.firstChild, 1, ce.firstChild, 3);
    },
    () => userEvent.paste(),
    () => userEvent.keyboard("{Control>}z{/Control}")
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|a|"XY"|0-0',
    'keydown|a|Control|"XY"|0-2',
    'keydown|a|c|"XY"|0-2',
    'copy|a|b=true,c=true,cp=true,cd=[]""|"XY"|0-2',
    'keyup|a|c|"XY"|0-2',
    'keyup|a|Control|"XY"|0-2',
    'blur|a|"XY"|0-2',
    'focus|ce|"abcdef"',
    'keydown|ce|Control|"abcdef"',
    'keydown|ce|v|"abcdef"',
    'paste|ce|b=true,c=true,cp=true,cd=[text/plain]"XY"|"abcdef"',
    'beforeinput|ce|insertFromPaste|null|dt[text/plain]"XY"|b=true,c=true,cp=true,ctor=InputEvent|"abcdef"',
    'input|ce|insertFromPaste|null|dt[text/plain]"XY"|b=true,c=false,cp=true,ctor=InputEvent|"aXYdef"',
    'keyup|ce|v|"aXYdef"',
    'keyup|ce|Control|"aXYdef"',
    'keydown|ce|Control|"aXYdef"',
    'keydown|ce|z|"aXYdef"',
    'beforeinput|ce|historyUndo|null|nodt|b=true,c=true,cp=true,ctor=InputEvent|"aXYdef"',
    'input|ce|historyUndo|null|nodt|b=true,c=false,cp=true,ctor=InputEvent|"abcdef"',
    'keyup|ce|z|"abcdef"',
    'keyup|ce|Control|"abcdef"',
    'FINAL|a="XY" ce="abcdef" active=ce'
  ]);
});

test("paste-event-target-shadow", async () => {
  const result = await run("<div id=host></div>", [
    ...prime,
    async () => {
      const h = $("host");
      const r = h.attachShadow({ mode: "open" });
      r.innerHTML = "<input id=inner>";
      r.getElementById("inner").focus();
    },
    () => userEvent.paste(),
    async () => {
      log.push("inner=" + $("host").shadowRoot.getElementById("inner").value);
    }
  ]);
  expect(result).toEqual([
    'focus|prime|"PRIME"|5-5',
    'keydown|prime|Control|"PRIME"|0-5',
    'keydown|prime|c|"PRIME"|0-5',
    'copy|prime|b=true,c=true,cp=true,cd=[]""|"PRIME"|0-5',
    'keyup|prime|c|"PRIME"|0-5',
    'keyup|prime|Control|"PRIME"|0-5',
    'blur|prime|"PRIME"|0-5',
    'focus|host|""',
    'keydown|host|Control|""',
    'keydown|host|v|""',
    'paste|host|b=true,c=true,cp=true,cd=[text/plain]"PRIME"|""',
    'beforeinput|host|insertFromPaste|"PRIME"|nodt|b=true,c=true,cp=true,ctor=InputEvent|""',
    'input|host|insertFromPaste|"PRIME"|nodt|b=true,c=false,cp=true,ctor=InputEvent|""',
    'keyup|host|v|""',
    'keyup|host|Control|""',
    "inner=PRIME",
    "FINAL| active=host"
  ]);
});

// The copy fallback libraries use without the Clipboard API's permission (VueUse's
// useClipboard): a hidden read-only textarea, select() and execCommand("copy"). Chromium 158
// returns true and copies the selected text.
test("execcommand-copy-fallback", async () => {
  document.body.innerHTML = "";
  const area = document.createElement("textarea");
  area.value = "hello";
  area.setAttribute("readonly", "");
  document.body.append(area);
  area.select();
  expect(document.execCommand("copy")).toBe(true);
  area.remove();
  expect(await navigator.clipboard.readText()).toBe("hello");
});
