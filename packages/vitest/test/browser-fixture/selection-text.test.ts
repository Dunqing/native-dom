// Selection.toString() gives the rendered text, as Chromium 158 serializes a selection; the
// results are Chromium's on the same markup (t790).
import { expect, test } from "vitest";

test("getSelection().toString() leaves out hidden text and breaks lines at blocks", () => {
  document.body.innerHTML = `<div id=c><p>intro</p><p style="display:none">a1</p><p>b</p></div>
    <p id=a>  hello   world  </p><p id=b>bold</p>`;
  const selection = getSelection()!;
  selection.selectAllChildren(document.getElementById("c")!);
  const results = [selection.toString(), selection.getRangeAt(0).toString()];
  const text = document.getElementById("a")!.firstChild!;
  selection.setBaseAndExtent(text, 0, text, 9);
  results.push(selection.toString());
  selection.setBaseAndExtent(text, 4, document.getElementById("b")!.firstChild!, 2);
  results.push(selection.toString());
  selection.setBaseAndExtent(document.getElementById("a")!, 1, document.getElementById("b")!, 0);
  results.push(selection.toString());
  expect(results).toEqual(["intro\n\nb", "introa1b", "hello ", "llo world\n\nbo", "\n"]);
});
