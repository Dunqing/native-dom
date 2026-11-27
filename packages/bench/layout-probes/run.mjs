// Compares element boxes between Chromium (Playwright) and native-dom.
// Usage: node packages/bench/layout-probes/run.mjs [--verbose] [--filter name] [--json out.json]
// Needs the runtime built (pnpm --filter @native-dom/runtime build) and the native binding
// built with the `layout` feature.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { probes } from "./probes.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { Window } = await import("../../runtime/dist/index.js");

const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const filterIndex = args.indexOf("--filter");
const filter = filterIndex >= 0 ? args[filterIndex + 1] : null;
const jsonIndex = args.indexOf("--json");
const jsonOut = jsonIndex >= 0 ? args[jsonIndex + 1] : null;
const width = 1280;
const height = 720;

function measure(document) {
  const elements = [document.body, ...document.body.querySelectorAll("*")];
  const boxes = elements.map((element) => {
    const r = element.getBoundingClientRect();
    return {
      tag: element.localName,
      rect: [r.x, r.y, r.width, r.height]
    };
  });
  // elementFromPoint on a grid, as indexes into `elements` (-1: the root or null).
  const hits = [];
  for (let y = 3; y < 720; y += 23) {
    for (let x = 5; x < 1280; x += 41) {
      hits.push(elements.indexOf(document.elementFromPoint(x, y)));
    }
  }
  return { boxes, hits };
}

const selected = probes.filter((p) => !filter || p.name.includes(filter));
const page = `<!doctype html><html><head><style>%CSS%</style></head><body>%HTML%</body></html>`;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width, height } });
const tab = await context.newPage();
const chromiumResults = [];
for (const probe of selected) {
  await tab.setContent(page.replace("%CSS%", probe.css).replace("%HTML%", probe.html));
  chromiumResults.push(await tab.evaluate(`(${measure.toString()})(document)`));
}
await browser.close();

const nativeResults = [];
for (const probe of selected) {
  const window = new Window({ width, height });
  const { document } = window;
  document.head.innerHTML = `<style>${probe.css}</style>`;
  document.body.innerHTML = probe.html;
  nativeResults.push(measure(document));
}

let hitTotal = 0;
let hitSame = 0;
let total = 0;
let within1 = 0;
let within5 = 0;
const report = [];
for (const [index, probe] of selected.entries()) {
  const expected = chromiumResults[index].boxes;
  const actual = nativeResults[index].boxes;
  const expectedHits = chromiumResults[index].hits;
  const actualHits = nativeResults[index].hits;
  let probeHits = 0;
  for (const [i, hit] of expectedHits.entries()) {
    hitTotal++;
    if (actualHits[i] === hit) {
      hitSame++;
      probeHits++;
    }
  }
  let probe1 = 0;
  let probe5 = 0;
  const rows = [];
  for (const [i, e] of expected.entries()) {
    const a = actual[i];
    const delta = a
      ? Math.max(...e.rect.map((v, k) => Math.abs(v - a.rect[k])))
      : Number.POSITIVE_INFINITY;
    total++;
    if (delta <= 1) {
      within1++;
      probe1++;
    }
    if (delta <= 5) {
      within5++;
      probe5++;
    }
    rows.push({ tag: e.tag, chromium: e.rect, native: a?.rect, delta });
  }
  report.push({
    name: probe.name,
    elements: expected.length,
    within1: probe1,
    within5: probe5,
    hitPoints: expectedHits.length,
    hitsAgree: probeHits,
    rows
  });
  const hitPct = ((100 * probeHits) / expectedHits.length).toFixed(1);
  console.log(
    `${probe.name.padEnd(22)} ${String(probe1).padStart(3)}/${String(expected.length).padEnd(3)} within 1px, ${probe5}/${expected.length} within 5px, elementFromPoint ${hitPct}%`
  );
  if (verbose) {
    for (const row of rows) {
      if (row.delta > 1) {
        const fmt = (r) => (r ? r.map((v) => +v.toFixed(2)).join(",") : "missing");
        console.log(
          `    ${row.tag.padEnd(10)} chromium [${fmt(row.chromium)}] native [${fmt(row.native)}]`
        );
      }
    }
  }
}
const pct = (n) => ((100 * n) / total).toFixed(1);
console.log(
  `\n${total} elements in ${selected.length} probes: ${within1} (${pct(within1)}%) within 1px, ${within5} (${pct(within5)}%) within 5px`
);
console.log(
  `elementFromPoint: ${hitSame}/${hitTotal} grid points (${((100 * hitSame) / hitTotal).toFixed(1)}%) agree`
);
if (jsonOut) {
  writeFileSync(
    jsonOut,
    JSON.stringify({ total, within1, within5, hitTotal, hitSame, probes: report }, null, 2)
  );
}
