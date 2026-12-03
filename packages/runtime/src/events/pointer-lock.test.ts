import { expect, it } from "vite-plus/test";
import { Window, type Element } from "../index.js";

// Each case was checked against headless Chromium 158.
function setup() {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div id=a></div><div id=b></div><div id=host></div>";
  const log: string[] = [];
  const id = () => document.pointerLockElement?.id ?? null;
  for (const type of ["pointerlockchange", "pointerlockerror"]) {
    document.addEventListener(type, (event) => {
      expect([event.isTrusted, event.bubbles, event.composed]).toEqual([true, false, false]);
      log.push(`${type}:${id()}`);
    });
  }
  const request = (element: Element, options?: unknown) => {
    const promise = (element.requestPointerLock as (options?: unknown) => Promise<void>)(options);
    log.push(`sync:${id()}`);
    return promise.then(
      () => log.push(`resolved:${id()}`),
      (error: Error) => log.push(`rejected:${error.name}`)
    );
  };
  const flush = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return log.splice(0);
  };
  const byId = (name: string) => document.getElementById(name)!;
  return { window, document, request, flush, byId };
}

it("grants a lock on a later task, settles the promise, then fires pointerlockchange", async () => {
  const { window, document, request, flush, byId } = setup();
  let handled = 0;
  document.onpointerlockchange = () => handled++;
  void request(byId("a"));
  expect(await flush()).toEqual(["sync:null", "resolved:a", "pointerlockchange:a"]);
  expect(handled).toBe(1);
  // A document holding the lock moves it at once.
  void request(byId("b"));
  expect(await flush()).toEqual(["sync:b", "resolved:b", "pointerlockchange:b"]);
  expect(document.exitPointerLock()).toBeUndefined();
  expect(document.pointerLockElement).toBeNull();
  expect(await flush()).toEqual(["pointerlockchange:null"]);
  document.exitPointerLock();
  expect(await flush()).toEqual([]);
  expect(window.Element.prototype.requestPointerLock.length).toBe(0);
  expect(["onpointerlockchange" in window, "onpointerlockchange" in byId("a")]).toEqual([
    false,
    false
  ]);
  window.close();
});

it("rejects disconnected elements, unadjusted movement and bad options", async () => {
  const { window, document, request, flush, byId } = setup();
  void request(document.createElement("div"));
  expect(await flush()).toEqual([
    "sync:null",
    "rejected:WrongDocumentError",
    "pointerlockerror:null"
  ]);
  void request(byId("a"), { unadjustedMovement: true });
  void request(byId("a"), 5);
  expect(await flush()).toEqual([
    "sync:null",
    "sync:null",
    "rejected:NotSupportedError",
    "rejected:TypeError"
  ]);
  window.close();
});

it("exits when the lock element leaves the document, and before a pending grant", async () => {
  const { window, document, request, flush, byId } = setup();
  await request(byId("a"));
  await flush();
  byId("a").remove();
  expect(document.pointerLockElement).toBeNull();
  expect(await flush()).toEqual(["pointerlockchange:null"]);

  const wrapper = document.createElement("section");
  wrapper.append(document.createElement("i"));
  document.body.append(wrapper);
  await request(wrapper.firstElementChild!);
  await flush();
  wrapper.remove();
  expect(await flush()).toEqual(["pointerlockchange:null"]);

  void request(byId("b"));
  document.exitPointerLock();
  expect(await flush()).toEqual(["sync:null", "resolved:null", "pointerlockchange:null"]);
  window.close();
});

it("retargets the lock element against the document and shadow roots", async () => {
  const { window, document, request, flush, byId } = setup();
  const root = byId("host").attachShadow({ mode: "open" });
  root.innerHTML = "<span id=inner></span>";
  await request(root.firstElementChild!);
  expect(await flush()).toEqual(["sync:null", "resolved:host", "pointerlockchange:host"]);
  expect(document.pointerLockElement).toBe(byId("host"));
  expect(root.pointerLockElement).toBe(root.firstElementChild);
  window.close();
});
