import { _setModelData as setModelData } from "ckeditor5";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { createHeadingsEditor, findBlock, getDomBlock } from "../../test/headings-kit.js";

it("debug", async () => {
  const editor = await createHeadingsEditor();
  setModelData(
    editor.model,
    '<paragraph>in[]tro</paragraph><heading2 headingCollapsed="true">Alpha</heading2><paragraph>a1</paragraph><heading2>Beta</heading2><paragraph>b1</paragraph><heading2>Gamma</heading2>'
  );
  const beta = getDomBlock(editor, findBlock(editor, "Beta")) as HTMLElement;
  const s = getComputedStyle(beta, "::after");
  const info: any[] = [];
  info.push({
    html: beta.outerHTML.slice(0, 300),
    content: [...s.content].map((c) => c.codePointAt(0)!.toString(16)),
    vis: s.visibility,
    display: s.display,
    supports: CSS.supports('content: "x" / ""')
  });
  await new Promise((r) => setTimeout(r, 1000));
  for (const name of ["Beta", /Beta/, /^Beta$/, /^Beta./, /.Beta$/, /^Beta \/ ""$/, /^Beta"/]) {
    const els = await page
      .getByRole("heading", { name, exact: typeof name === "string" })
      .elements();
    info.push(String(name) + ":" + els.length);
  }
  const all = await page.getByRole("heading").elements();
  info.push(all.length);
  throw new Error("DBG " + JSON.stringify(info));
});
