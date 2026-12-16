import { expect, test } from "vitest";
test("Selection.toString leaves out display:none text", () => {
  document.body.innerHTML = `<div id=c><p>intro</p><p style="display:none">a1</p><p>b</p></div>`;
  const s = getSelection()!;
  s.selectAllChildren(document.getElementById("c")!);
  expect(JSON.stringify(s.toString())).toBe(JSON.stringify("intro\n\nb"));
});
