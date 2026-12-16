// (e) Geometry the caret plugins read: line fragments of a wrapped inline element,
// collapsed-range rects, caretRangeFromPoint.
import { expect, test } from "vitest";

const r = (d: DOMRect) => [
  Math.round(d.left),
  Math.round(d.top),
  Math.round(d.width),
  Math.round(d.height)
];

test("geometry", () => {
  document.body.innerHTML = `<div id=box style="width:200px;font:16px/20px monospace;margin:0">
    before <span id=w style="display:inline">one two three four five six seven eight nine ten</span> after</div>`;
  const span = document.getElementById("w")!;
  const text = span.firstChild!;
  const out: Record<string, unknown> = {};
  out.spanRects = [...span.getClientRects()].map(r);
  const range = document.createRange();
  range.setStart(text, 0);
  out.caretStart = r(range.getBoundingClientRect());
  out.caretStartRects = [...range.getClientRects()].map(r);
  range.setStart(text, 20);
  range.collapse(true);
  out.caretMid = r(range.getBoundingClientRect());
  const box = document.getElementById("box")!.getBoundingClientRect();
  const hit = (document as any).caretRangeFromPoint?.(box.left + 50, box.top + 30);
  out.hit = hit && [hit.startContainer.nodeName, hit.startOffset];
  const pos = (document as any).caretPositionFromPoint?.(box.left + 50, box.top + 30);
  out.pos = pos && [pos.offsetNode.nodeName, pos.offset];
  const full = document.createRange();
  full.selectNodeContents(span);
  out.rangeRects = [...full.getClientRects()].map(r);
  throw new Error("GEO " + JSON.stringify(out));
});
