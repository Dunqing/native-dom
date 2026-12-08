// fill() and clear() against Chromium 158: each case's result was recorded with
// Playwright's locator.fill() and clear() in Chromium 158 (t256 repro/input-layer I09 and
// follow-up probes). See docs/design/editing.md.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";

let log: string[] = [];
const $ = (id: string): any => document.getElementById(id);
const listen = (id: string, types: string[]) => {
  for (const type of types) {
    $(id).addEventListener(type, (e: any) =>
      log.push(
        type +
          (e.inputType !== undefined ? `:${e.inputType}:${JSON.stringify(e.data)}` : "") +
          (e.key ? `:${e.key}` : "")
      )
    );
  }
};
function setUp(html: string) {
  document.body.innerHTML = html;
  log = [];
}

afterEach(() => {
  (document.activeElement as HTMLElement | null)?.blur?.();
  document.body.innerHTML = "";
});

test("change fires before Enter submits a filled field", async () => {
  setUp(`<form id=f><input id=t value=a><button>go</button></form>`);
  listen("t", ["keydown", "change"]);
  $("f").addEventListener("submit", (e: Event) => {
    e.preventDefault();
    log.push("submit");
  });
  await page.getByRole("textbox").fill("xyz");
  await userEvent.keyboard("{Enter}");
  expect([log, $("t").value]).toEqual([["keydown:Enter", "change", "submit"], "xyz"]);
});

test("a color fills lowercased", async () => {
  setUp(`<input type=color id=t>`);
  listen("t", ["input", "change"]);
  await userEvent.fill($("t"), "#FF0000");
  expect([log, $("t").value]).toEqual([["input", "change"], "#ff0000"]);
});

test("Control+Z undoes a fill, and Control+Shift+Z redoes it", async () => {
  setUp(`<input id=t value=abc><textarea id=a>abc</textarea><div id=c contenteditable>old</div>`);
  listen("t", ["beforeinput", "input"]);
  await userEvent.fill($("t"), "xyz");
  await userEvent.keyboard("{Control>}z{/Control}");
  expect([log, $("t").value, $("t").selectionStart, $("t").selectionEnd]).toEqual([
    [
      'beforeinput:insertText:"xyz"',
      'input:insertText:"xyz"',
      "beforeinput:historyUndo:null",
      "input:historyUndo:null"
    ],
    "abc",
    0,
    3
  ]);
  await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
  expect($("t").value).toBe("xyz");
  // Each fill is its own step.
  await userEvent.fill($("t"), "x");
  await userEvent.fill($("t"), "y");
  await userEvent.keyboard("{Control>}z{/Control}");
  expect($("t").value).toBe("x");
  await userEvent.fill($("a"), "x\ny");
  await userEvent.keyboard("{Control>}z{/Control}");
  expect($("a").value).toBe("abc");
  await userEvent.fill($("c"), "xyz");
  await userEvent.keyboard("{Control>}z{/Control}");
  expect($("c").innerHTML).toBe("old");
});

test("clear() presses Delete on the selected content", async () => {
  setUp(
    `<input id=t value=abc><input id=e><input type=number id=n value=12>` +
      `<div id=c contenteditable><p>one</p><p>two</p></div>`
  );
  for (const id of ["t", "e", "n", "c"]) listen(id, ["keydown", "keyup", "beforeinput", "input"]);
  await userEvent.clear($("t"));
  expect([log, $("t").value]).toEqual([
    [
      "keydown:Delete",
      "beforeinput:deleteContentForward:null",
      "input:deleteContentForward:null",
      "keyup:Delete"
    ],
    ""
  ]);
  log = [];
  await userEvent.clear($("e"));
  expect(log).toEqual(["keydown:Delete", "beforeinput:deleteContentForward:null", "keyup:Delete"]);
  await userEvent.clear($("n"));
  expect($("n").value).toBe("");
  log = [];
  await userEvent.clear($("c"));
  expect([log, $("c").innerHTML]).toEqual([
    [
      "keydown:Delete",
      "beforeinput:deleteContentForward:null",
      "input:deleteContentForward:null",
      "keyup:Delete"
    ],
    "<p><br></p>"
  ]);
});

test("fill() in an editing host keeps its first paragraph", async () => {
  const cases: [string, string, string][] = [
    ["old", "\n", "<br><div><br></div>"],
    ["<p>one</p><p>two</p>", "xyz", "<p>xyz</p>"],
    ["<p>one</p><p>two</p>", "a\nb", "<p>a</p><p>b</p>"],
    ["x<div>two</div>", "xyz", "xyz"]
  ];
  const results: string[] = [];
  for (const [html, text] of cases) {
    setUp(`<div id=c contenteditable>${html}</div>`);
    await userEvent.fill($("c"), text);
    results.push($("c").innerHTML);
  }
  expect(results).toEqual(cases.map(([, , expected]) => expected));
});
