// selectOptions() and upload() against Chromium 158: each case's events were recorded with
// Playwright's locator.selectOption() and setInputFiles() in Chromium 158.0.8127.36, which
// Vitest's Playwright provider calls. See docs/design/editing.md.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";

// Needs a binding built with the `layout` feature: selectOptions waits for a visible select.
const hasLayout = () => document.documentElement.getBoundingClientRect().width > 0;
const layoutTest = test.skipIf(!hasLayout());

const TYPES = ["input", "change", "focus", "click"];
let log: string[] = [];
const record = (e: any) => {
  const el = e.target;
  const value =
    el.type === "file"
      ? [...el.files].map((f: File) => `${f.name}:${f.type}:${f.size}`).join(";")
      : el.value;
  log.push(
    `${e.type}|${el.id}|${e.constructor.name},b=${e.bubbles},c=${e.cancelable},cp=${e.composed}|${value}`
  );
};

function setUp(html: string) {
  document.body.innerHTML = html;
  log = [];
  for (const type of TYPES) document.addEventListener(type, record, true);
}

afterEach(() => {
  for (const type of TYPES) document.removeEventListener(type, record, true);
  document.body.innerHTML = "";
});

const $ = (id: string): any => document.getElementById(id);
const selected = (id: string) => [...$(id).selectedOptions].map((o: any) => o.value).join(",");
const INPUT = "input||Event,b=true,c=false,cp=true|";
const CHANGE = "change||Event,b=true,c=false,cp=false|";
const events = (id: string, value: string) => [
  INPUT.replace("||", `|${id}|`) + value,
  CHANGE.replace("||", `|${id}|`) + value
];

layoutTest("select-by-value, by label, the same option", async () => {
  setUp(
    "<select id=s><option value=a>A</option><option value=b>Bee</option><option label=Lab value=c>Text</option></select>"
  );
  await userEvent.selectOptions(page.getByRole("combobox"), "b");
  await userEvent.selectOptions(page.getByRole("combobox"), "Bee");
  await userEvent.selectOptions(page.getByRole("combobox"), "Lab");
  expect(log).toEqual([...events("s", "b"), ...events("s", "b"), ...events("s", "c")]);
  // Matching is on value and label; the option's text isn't its label when it has one.
  await expect(
    userEvent.selectOptions(page.getByRole("combobox"), "Text", { timeout: 300 })
  ).rejects.toThrow(/Timeout 300ms exceeded/);
  expect(document.activeElement).toBe(document.body);
});

layoutTest("select-multiple, empty, element, two values on a single select", async () => {
  setUp(
    "<select id=m multiple><option value=a selected>A</option><option value=b>B</option><option value=c>C</option></select>"
  );
  await userEvent.selectOptions(page.getByRole("listbox"), ["b", "c"]);
  expect(selected("m")).toBe("b,c");
  await userEvent.selectOptions(page.getByRole("listbox"), []);
  expect(selected("m")).toBe("");
  expect(log).toEqual([...events("m", "b"), ...events("m", "")]);

  setUp(
    "<select id=s><option value=a>A</option><option id=o2 value=b>B</option><option value=c>C</option></select>"
  );
  await userEvent.selectOptions(page.getByRole("combobox"), [$("o2")]);
  expect(selected("s")).toBe("b");
  // Options in document order: the first match wins on a single select.
  await userEvent.selectOptions(page.getByRole("combobox"), ["c", "b"]);
  expect(selected("s")).toBe("b");
  expect(log).toEqual([...events("s", "b"), ...events("s", "b")]);
});

layoutTest("select-via-label and in an optgroup", async () => {
  setUp(
    "<label for=s>Pick</label><select id=s><optgroup label=G><option value=a>A</option><option value=b>B</option></optgroup></select>"
  );
  await userEvent.selectOptions(page.getByText("Pick"), "b");
  expect(log).toEqual(events("s", "b"));
});

layoutTest("select-missing, disabled option, disabled or hidden select: timeout", async () => {
  for (const html of [
    "<select id=s><option value=a>A</option></select>",
    "<select id=s><option value=a>A</option><option value=zz disabled>B</option></select>",
    "<select id=s disabled><option value=a>A</option><option value=zz>B</option></select>",
    "<select id=s style=display:none><option value=a>A</option><option value=zz>B</option></select>"
  ]) {
    setUp(html);
    await expect(
      userEvent.selectOptions(page.getByRole("combobox", { includeHidden: true }), "zz", {
        timeout: 300
      })
    ).rejects.toThrow(/Timeout 300ms exceeded/);
    expect([log, selected("s")]).toEqual([[], "a"]);
  }
});

layoutTest("select-label-whitespace and an aria-disabled option", async () => {
  // Playwright matches labels with white space normalized.
  setUp(
    '<select id=s><option value=a>A</option><option value=b label="Foo  Bar">x</option></select>'
  );
  await userEvent.selectOptions(page.getByRole("combobox"), " Foo Bar");
  expect([log, selected("s")]).toEqual([events("s", "b"), "b"]);
  // An option that isn't enabled as Playwright reads it (aria-disabled) is waited for.
  setUp(
    '<select id=s><option value=a>A</option><option value=b aria-disabled="true">B</option></select>'
  );
  await expect(
    userEvent.selectOptions(page.getByRole("combobox"), "b", { timeout: 300 })
  ).rejects.toThrow(/option being selected is not enabled/);
  expect([log, selected("s")]).toEqual([[], "a"]);
});

layoutTest("select-not-select", async () => {
  setUp("<input id=s>");
  await expect(userEvent.selectOptions(page.getByRole("textbox"), "a")).rejects.toThrow(
    "Element is not a <select> element"
  );
  expect(log).toEqual([]);
});

const file = (name: string, text: string, type = "text/plain") => new File([text], name, { type });

test("upload-one, file properties", async () => {
  setUp("<input id=f type=file>");
  await userEvent.upload($("f"), file("a.txt", "hello"));
  expect(log).toEqual(events("f", "a.txt:text/plain:5"));
  const uploaded: File = $("f").files[0];
  expect([
    uploaded.name,
    uploaded.type,
    uploaded.size,
    typeof uploaded.lastModified,
    uploaded.webkitRelativePath,
    $("f").value,
    await uploaded.text()
  ]).toEqual(["a.txt", "text/plain", 5, "number", "", "C:\\fakepath\\a.txt", "hello"]);
  expect(document.activeElement).toBe(document.body);
});

test("upload-two-multiple, inferred types", async () => {
  setUp("<input id=f type=file multiple>");
  await userEvent.upload($("f"), [file("a.txt", "hi"), file("b.png", "xyz", "image/png")]);
  expect(log).toEqual(events("f", "a.txt:text/plain:2;b.png:image/png:3"));
  log = [];
  await userEvent.upload($("f"), [
    file("a.png", "hi", ""),
    file("b.json", "{}", ""),
    file("c.unknownext", "x", ""),
    file("d.svg", "x", ""),
    file("e.csv", "x", ""),
    file("f.pdf", "x", "")
  ]);
  expect(log).toEqual(
    events(
      "f",
      "a.png:image/png:2;b.json:application/json:2;c.unknownext:application/octet-stream:1;d.svg:image/svg+xml:1;e.csv:text/csv:1;f.pdf:application/pdf:1"
    )
  );
});

test("upload-two-single", async () => {
  setUp("<input id=f type=file>");
  await expect(userEvent.upload($("f"), [file("a.txt", "hi"), file("b.txt", "x")])).rejects.toThrow(
    "Non-multiple file input can only accept single file"
  );
  expect([log, $("f").files.length]).toEqual([[], 0]);
});

test("upload-empty, the same file twice", async () => {
  setUp("<input id=f type=file>");
  await userEvent.upload($("f"), file("a.txt", "hi"));
  await userEvent.upload($("f"), file("a.txt", "hi"));
  await userEvent.upload($("f"), []);
  expect(log).toEqual([
    ...events("f", "a.txt:text/plain:2"),
    ...events("f", "a.txt:text/plain:2"),
    ...events("f", "")
  ]);
});

test("upload-accept, disabled, hidden, via label: no filtering or checks", async () => {
  setUp(
    "<input id=f type=file accept=image/*><input id=g type=file disabled><input id=h type=file style=display:none><label for=i>Files</label><input id=i type=file>"
  );
  await userEvent.upload($("f"), file("a.txt", "hi"));
  await userEvent.upload($("g"), file("a.txt", "hi"));
  await userEvent.upload($("h"), file("a.txt", "hi"));
  await userEvent.upload(page.getByText("Files"), file("a.txt", "hi"));
  expect(log).toEqual(["f", "g", "h", "i"].flatMap((id) => events(id, "a.txt:text/plain:2")));
});

test("upload-not-file: a text input is left alone, other elements throw", async () => {
  setUp("<input id=t><div id=d>x</div>");
  await userEvent.upload($("t"), file("a.txt", "hi"));
  await expect(userEvent.upload($("d"), file("a.txt", "hi"))).rejects.toThrow(
    "Node is not an HTMLInputElement"
  );
  expect(log).toEqual([]);
});

test("clipboard API and keyboard copy and paste share the window's clipboard", async () => {
  setUp("<input id=a value=hello><input id=b>");
  await navigator.clipboard.writeText("fromapi");
  $("b").focus();
  await userEvent.paste();
  expect($("b").value).toBe("fromapi");
  $("a").focus();
  $("a").setSelectionRange(1, 3);
  await userEvent.copy();
  expect(await navigator.clipboard.readText()).toBe("el");
  expect((await navigator.clipboard.read()).map((item) => item.types)).toEqual([["text/plain"]]);
});
