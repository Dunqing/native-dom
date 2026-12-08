// :active while a pointer button or Space is held, against Chromium 158: each case's
// result was recorded with Playwright's page.mouse and page.keyboard on the same markup.
import { expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";

// Needs a binding built with the `layout` feature; without it boxes have no size.
const hasLayout = () => document.documentElement.getBoundingClientRect().width > 0;
const layoutTest = test.skipIf(!hasLayout());

const $ = (id: string): any => document.getElementById(id);
const active = () =>
  [...document.querySelectorAll("*")]
    .filter((element) => element.matches(`${element.localName}:active`))
    .map((element) => element.id || element.localName);
const mouse = (type: string, x: number, y: number) =>
  (cdp() as any).send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });

layoutTest("a held mouse button makes the pressed chain :active until release", async () => {
  document.body.innerHTML = `<style>button:active { color: rgb(255, 0, 0) }</style>
    <div id=wrap><button id=b style="width:100px;height:30px">B</button></div>`;
  const log: string[] = [];
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    $("b").addEventListener(type, () => log.push(`${type}:${$("b").matches("button:active")}`));
  }
  const box = $("b").getBoundingClientRect();
  const [x, y] = [box.left + 10, box.top + 10];
  await mouse("mouseMoved", x, y);
  await mouse("mousePressed", x, y);
  expect(active()).toEqual(["html", "body", "wrap", "b"]);
  expect(getComputedStyle($("b")).color).toBe("rgb(255, 0, 0)");
  await mouse("mouseReleased", x, y);
  expect(active()).toEqual([]);
  expect(getComputedStyle($("b")).color).not.toBe("rgb(255, 0, 0)");
  expect(log).toEqual([
    "pointerdown:true",
    "mousedown:true",
    "pointerup:false",
    "mouseup:false",
    "click:false"
  ]);
});

test("a held Space makes a focused button alone :active, until keyup or blur", async () => {
  document.body.innerHTML = `<div id=wrap><button id=b>B</button><input type=submit id=s></div>`;
  const log: string[] = [];
  for (const type of ["keydown", "keyup", "click"]) {
    $("b").addEventListener(type, () => log.push(`${type}:${$("b").matches("button:active")}`));
  }
  $("b").focus();
  await userEvent.keyboard("{Space>}");
  expect(active()).toEqual(["b"]);
  await userEvent.keyboard("{/Space}");
  expect(active()).toEqual([]);
  expect(log).toEqual(["keydown:false", "keyup:true", "click:false"]);

  // Enter makes nothing active; blur ends a button's :active but not a submit input's.
  await userEvent.keyboard("{Enter>}");
  expect(active()).toEqual([]);
  await userEvent.keyboard("{/Enter}");
  await userEvent.keyboard("{Space>}");
  $("b").blur();
  expect(active()).toEqual([]);
  await userEvent.keyboard("{/Space}");
  $("s").focus();
  await userEvent.keyboard("{Space>}");
  $("s").blur();
  expect(active()).toEqual(["s"]);
  await userEvent.keyboard("{/Space}");
  expect(active()).toEqual(["s"]);
  // Removing it ends its :active.
  $("s").remove();
  expect(active()).toEqual([]);
});
