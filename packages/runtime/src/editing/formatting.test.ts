import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { type HTMLElement, Window } from "../index.js";
import {
  type FormattingCase,
  type FormattingResult,
  runFormattingCase
} from "./formatting.fixture.js";

// Chromium 158's results for each case of formatting.fixture.ts.
const chromium = JSON.parse(
  readFileSync(new URL("./formatting.chromium.json", import.meta.url), "utf8")
) as { cases: Record<string, FormattingCase & FormattingResult> };

function run(c: FormattingCase): FormattingResult {
  const window = new Window();
  window.document.body.innerHTML = "<div id=h contenteditable>x</div>";
  return runFormattingCase(window.document, c);
}

describe("execCommand formatting commands", () => {
  for (const [name, recorded] of Object.entries(chromium.cases)) {
    it(`matches Chromium: ${name}`, () => {
      const { steps, events } = recorded;
      expect(run(recorded)).toEqual({ steps, events });
    });
  }

  // Measured in Chromium 158 too; native-dom differs for the reasons in docs/design/editing.md.
  it("keeps the recorded differences from Chromium", () => {
    // Bold reads the markup, not computed style: an <h1> isn't bold (Chromium unbolds it
    // with <span style="font-weight: normal;">).
    expect(run({ name: "h1", html: "<h1>a[b]c</h1>", commands: [["bold"]] }).steps[0].html).toBe(
      "<h1>a<b>b</b>c</h1>"
    );
    // removeFormat isn't run.
    expect(
      run({ name: "remove", html: "<b>a[b</b>c]d", commands: [["removeFormat"]] }).steps[0].ret
    ).toBe(false);
  });

  it("runs none of them in a text control", () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = "<textarea>abcd</textarea>";
    (document.body.firstChild as unknown as HTMLElement).focus();
    for (const command of ["bold", "insertOrderedList", "indent", "createLink"]) {
      expect(document.queryCommandEnabled(command)).toBe(false);
      expect(document.execCommand(command, false, "x")).toBe(false);
    }
    expect(document.queryCommandEnabled("formatBlock")).toBe(false);
    expect(document.execCommand("formatBlock", false, "h1")).toBe(false);
  });
});
