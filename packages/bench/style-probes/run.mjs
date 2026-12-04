// Compares getComputedStyle between a Playwright browser and native-dom running that
// browser's profile, over the pages in probes.mjs (docs/design/browser-profiles.md).
// Usage: node packages/bench/style-probes/run.mjs [--browser=chromium|firefox]
//   [--page=name] [--verbose] [--json=out.json]
// Needs the runtime built (pnpm --filter @native-dom/runtime build) and Playwright's
// browser installed (`pnpm exec playwright install firefox` for Firefox).
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { declarations, pages, properties } from "./probes.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, "").split("=");
    return [key, value ?? true];
  })
);
const browserName = args.browser ?? "chromium";
const verbose = Boolean(args.verbose);
const selected = pages.filter((page) => !args.page || page.name === args.page);

// The runtime's Window still refuses "firefox" (browser-profiles.md, phase 7), so the
// probe fixes the binding's profile itself and keeps the runtime from fixing another:
// only native style code reads the profile here.
const runtimeRequire = createRequire(new URL("../../runtime/package.json", import.meta.url));
const nativeCore = runtimeRequire("@native-dom/native-core");
nativeCore.setBrowserProfile(browserName);
nativeCore.setBrowserProfile = () => {};
const { Window } = await import("../../runtime/dist/index.js");
// Playwright as the workspace pins it (packages/vitest), whose Firefox build is the
// profile's reference.
const playwright = createRequire(new URL("../../vitest/package.json", import.meta.url))(
  "playwright"
);

// Every element of the document, shadow trees included, keyed by its path.
function collect(document, window, properties) {
  const out = [];
  const visit = (root, prefix) => {
    const elements =
      root === document
        ? [document.documentElement, ...document.documentElement.querySelectorAll("*")]
        : [...root.querySelectorAll("*")];
    elements.forEach((element, index) => {
      const key = `${prefix}${index}:${element.localName}`;
      const style = window.getComputedStyle(element);
      const values = {};
      for (const property of properties) {
        values[property] = style.getPropertyValue(property);
      }
      out.push({ key, values });
      if (element.shadowRoot) {
        visit(element.shadowRoot, `${key}/`);
      }
    });
  };
  visit(document, "");
  return out;
}

const shell = (page) =>
  `<!doctype html><html><head><style>${page.css ?? ""}</style></head><body>${page.html}</body></html>`;

// Chromium 158 is the cloud image's build (Playwright's pinned one may be missing);
// Firefox is Playwright's own (`playwright install firefox`).
const browser = await playwright[browserName].launch(
  browserName === "chromium" && process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : {}
);
const version = browser.version();
const tab = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
// The CSSOM serialization of each declaration block: inline cssText, rule cssText and
// each shorthand or longhand named in the block.
function serializeBlocks(document, declarations) {
  const out = [];
  const style = document.createElement("style");
  document.head.append(style);
  for (const text of declarations) {
    const element = document.createElement("div");
    element.setAttribute("style", text);
    style.textContent = `.p { ${text} }`;
    const rule = style.sheet.cssRules[0];
    const name = text.slice(0, text.indexOf(":")).trim();
    out.push({
      key: text,
      values: {
        inline: element.style.cssText,
        rule: rule ? rule.cssText : null,
        value: element.style.getPropertyValue(name)
      }
    });
  }
  style.remove();
  return out;
}

const reference = [];
let referenceBlocks = [];
for (const page of selected) {
  await tab.setContent(shell(page));
  if (page.setup) {
    await tab.evaluate(`(${page.setup})(document, window)`);
  }
  reference.push(
    await tab.evaluate(`(${collect})(document, window, ${JSON.stringify(properties)})`)
  );
}
if (!args.page) {
  await tab.setContent(shell({ html: "" }));
  referenceBlocks = await tab.evaluate(
    `(${serializeBlocks})(document, ${JSON.stringify(declarations)})`
  );
}
await browser.close();

const native = [];
for (const page of selected) {
  const window = new Window({ width: 1280, height: 720 });
  window.document.documentElement.innerHTML = `<head><style>${page.css ?? ""}</style></head><body>${page.html}</body>`;
  page.setup?.(window.document, window);
  native.push(collect(window.document, window, properties));
  window.close?.();
}

let nativeBlocks = [];
if (!args.page) {
  const window = new Window({ width: 1280, height: 720 });
  nativeBlocks = serializeBlocks(window.document, declarations);
}

let total = 0;
let same = 0;
const byProperty = new Map();
const report = [];
for (const [index, page] of selected.entries()) {
  const expected = reference[index];
  const actual = new Map(native[index].map((entry) => [entry.key, entry.values]));
  let pageTotal = 0;
  let pageSame = 0;
  const diffs = [];
  for (const { key, values } of expected) {
    const got = actual.get(key);
    for (const property of properties) {
      pageTotal++;
      const want = values[property];
      const have = got?.[property];
      if (want === have) {
        pageSame++;
        continue;
      }
      diffs.push({ key, property, [browserName]: want, native: have ?? null });
      byProperty.set(property, (byProperty.get(property) ?? 0) + 1);
    }
  }
  total += pageTotal;
  same += pageSame;
  report.push({ page: page.name, values: pageTotal, same: pageSame, diffs });
  console.log(`${page.name.padEnd(10)} ${pageSame}/${pageTotal} values match`);
  if (verbose) {
    for (const diff of diffs) {
      console.log(
        `    ${diff.key.padEnd(28)} ${diff.property.padEnd(26)} ${browserName}: ${JSON.stringify(diff[browserName])}  native: ${JSON.stringify(diff.native)}`
      );
    }
  }
}
if (referenceBlocks.length) {
  const diffs = [];
  let blockTotal = 0;
  let blockSame = 0;
  for (const [index, { key, values }] of referenceBlocks.entries()) {
    for (const [kind, want] of Object.entries(values)) {
      blockTotal++;
      const have = nativeBlocks[index]?.values[kind];
      if (want === have) {
        blockSame++;
      } else {
        diffs.push({ key, property: kind, [browserName]: want, native: have ?? null });
      }
    }
  }
  total += blockTotal;
  same += blockSame;
  report.push({ page: "cssom", values: blockTotal, same: blockSame, diffs });
  console.log(`${"cssom".padEnd(10)} ${blockSame}/${blockTotal} serializations match`);
  if (verbose) {
    for (const diff of diffs) {
      console.log(
        `    ${diff.key.padEnd(28)} ${diff.property.padEnd(8)} ${browserName}: ${JSON.stringify(diff[browserName])}  native: ${JSON.stringify(diff.native)}`
      );
    }
  }
}
console.log(
  `\n${browserName} ${version}: ${same}/${total} values match (${((100 * same) / total).toFixed(2)}%)`
);
const worst = [...byProperty].sort((a, b) => b[1] - a[1]).slice(0, 15);
console.log(`most differing: ${worst.map(([p, n]) => `${p} ${n}`).join(", ")}`);
if (typeof args.json === "string") {
  writeFileSync(
    args.json,
    JSON.stringify({ browser: browserName, version, total, same, pages: report }, null, 2)
  );
}
