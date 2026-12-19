import { describe, expect, it } from "vite-plus/test";
import {
  Element,
  Event,
  FocusEvent,
  HTMLButtonElement,
  HTMLDetailsElement,
  HTMLDialogElement,
  HTMLElement,
  HTMLFormElement,
  HTMLImageElement,
  HTMLInputElement,
  HTMLLinkElement,
  HTMLScriptElement,
  ShadowRoot,
  SubmitEvent,
  Window
} from "./index.js";

it("finds a control's form owner once the document's first form appears", () => {
  const window = new Window();
  const { document } = window;
  const nested = document.createElement("input") as HTMLInputElement;
  const byAttribute = document.createElement("input") as HTMLInputElement;
  const label = document.createElement("label");
  byAttribute.setAttribute("form", "f");
  label.append(nested);
  document.body.append(label, byAttribute);
  expect(nested.form).toBeNull();
  expect(byAttribute.form).toBeNull();
  expect(label.form).toBeNull();

  const form = document.createElement("form") as HTMLFormElement;
  form.id = "f";
  document.body.append(form);
  expect(byAttribute.form).toBe(form);
  expect(nested.form).toBeNull();
  form.append(label);
  expect(nested.form).toBe(form);
  expect(label.form).toBe(form);
  expect(form.elements?.length).toBe(2);
});

it("supports common reflected element affordances and activation defaults", async () => {
  const window = new Window();
  const div = window.document.createElement("div");
  const input = window.document.createElement("input") as HTMLInputElement;
  const button = window.document.createElement("button") as HTMLButtonElement;
  const image = window.document.createElement("img") as HTMLImageElement;
  const link = window.document.createElement("link") as HTMLLinkElement;
  const script = window.document.createElement("script") as HTMLScriptElement;

  div.setAttribute("oncopy", "window.copied = event.type");
  (div as unknown as { oncopy: ((event: Event) => void) | null }).oncopy?.(
    new window.Event("copy")
  );
  expect((window as unknown as { copied: string }).copied).toBe("copy");
  expect(Object.prototype.toString.call(div)).toBe("[object HTMLDivElement]");
  div.inert = true;
  expect(div.getAttribute("inert")).toBe("");
  expect(div.accessKey).toBe("");
  div.accessKey = "s";
  expect(div.getAttribute("accesskey")).toBe("s");
  expect(div.contentEditable).toBe("inherit");
  div.contentEditable = "PLAINTEXT-ONLY";
  expect(div.contentEditable).toBe("plaintext-only");
  expect(div.isContentEditable).toBe(true);
  div.contentEditable = "inherit";
  expect(div.isContentEditable).toBe(false);
  expect(() => {
    div.contentEditable = "bad";
  }).toThrow(SyntaxError);
  // An empty value (<div contenteditable>) is the true state.
  div.setAttribute("contenteditable", "");
  expect([div.contentEditable, div.isContentEditable]).toEqual(["true", true]);
  div.innerHTML = "<span></span>";
  expect((div.firstChild as HTMLElement).isContentEditable).toBe(true);
  div.removeAttribute("contenteditable");
  div.dir = "rtl";
  expect(div.dir).toBe("rtl");
  expect(div.tabIndex).toBe(-1);
  expect(button.tabIndex).toBe(0);
  div.popover = "auto";
  expect(div.popover).toBe("auto");
  div.popover = null;
  expect(div.getAttribute("popover")).toBeNull();

  input.size = 42;
  expect(input.size).toBe(42);
  expect(input.getAttribute("size")).toBe("42");
  input.required = true;
  input.type = "button";
  expect(input.checkValidity()).toBe(true);
  input.popoverTargetElement = div;
  input.popoverTargetAction = "show";
  expect(input.popoverTargetElement).toBe(div);
  expect(input.popoverTargetAction).toBe("show");
  expect(() => {
    input.popoverTargetElement = "bad" as unknown as HTMLElement;
  }).toThrow(TypeError);

  // Chromium 158 has no menu state; keywords are ASCII case-insensitive.
  button.type = "menu";
  expect(button.type).toBe("submit");
  button.type = "ReSeT";
  expect(button.type).toBe("reset");
  const validationButton = window.document.createElement("button") as HTMLButtonElement;
  validationButton.setCustomValidity("invalid");
  validationButton.type = "button";
  expect(validationButton.checkValidity()).toBe(true);

  image.useMap = "test-map";
  image.isMap = true;
  image.loading = "invalid";
  expect(image.useMap).toBe("test-map");
  expect(image.isMap).toBe(true);
  expect(image.loading).toBe("auto");
  expect(image.x).toBe(0);
  expect(image.y).toBe(0);
  await expect(image.decode()).resolves.toBeUndefined();

  link.rel = "stylesheet preload";
  expect(link.relList).toBeInstanceOf(window.DOMTokenList);
  expect(link.relList.supports("stylesheet")).toBe(true);
  link.hreflang = "en";
  expect(link.getAttribute("hreflang")).toBe("en");

  script.blocking = "render";
  script.fetchPriority = "high";
  script.referrerPolicy = "invalid";
  expect(script.blocking.value).toBe("render");
  expect(script.fetchPriority).toBe("high");
  expect(script.referrerPolicy).toBe("");

  const label = window.document.createElement("label");
  const checkbox = window.document.createElement("input") as HTMLInputElement;
  const labelText = window.document.createElement("span");
  let changeCount = 0;
  checkbox.type = "checkbox";
  checkbox.addEventListener("change", () => {
    changeCount++;
  });
  label.append(checkbox, labelText);
  window.document.body.appendChild(label);
  labelText.click();
  expect(checkbox.checked).toBe(true);
  expect(changeCount).toBe(1);
  expect(label.form).toBeNull();

  // Activating a label focuses its control, as Chromium does.
  const textLabel = window.document.createElement("label");
  const textInput = window.document.createElement("input");
  textLabel.append("Name ", textInput);
  window.document.body.appendChild(textLabel);
  const focusCalls: unknown[] = [];
  textInput.focus = (...args: unknown[]) => focusCalls.push(args);
  textLabel.click();
  expect(window.document.activeElement).toBe(textInput);
  expect(focusCalls).toEqual([]);

  // Nor does its click on the control go through a patched dispatchEvent.
  const { dispatchEvent } = window.EventTarget.prototype;
  const patchedDispatches: unknown[] = [];
  window.EventTarget.prototype.dispatchEvent = function (this: EventTarget, event: Event) {
    patchedDispatches.push(this);
    return dispatchEvent.call(this, event);
  };
  try {
    textLabel.click();
  } finally {
    window.EventTarget.prototype.dispatchEvent = dispatchEvent;
  }
  expect(patchedDispatches).not.toContain(textInput);

  // Its click on the control carries the label click's modifier keys, as Chromium's does.
  const controlClicks: boolean[][] = [];
  textInput.addEventListener("click", (event) => {
    const { ctrlKey, shiftKey, altKey, metaKey } = event as unknown as MouseEvent;
    controlClicks.push([ctrlKey, shiftKey, altKey, metaKey]);
  });
  textLabel.dispatchEvent(
    new window.MouseEvent("click", { bubbles: true, ctrlKey: true, shiftKey: true })
  );
  textLabel.dispatchEvent(
    new window.MouseEvent("click", { bubbles: true, altKey: true, metaKey: true })
  );
  expect(controlClicks).toEqual([
    [true, true, false, false],
    [false, false, true, true]
  ]);
  textLabel.remove();

  const form = window.document.createElement("form") as HTMLFormElement;
  const submitButton = window.document.createElement("button") as HTMLButtonElement;
  const resetButton = window.document.createElement("button") as HTMLButtonElement;
  const resetInput = window.document.createElement("input") as HTMLInputElement;
  let submitter: HTMLElement | null = null;
  let resetCount = 0;
  form.addEventListener("submit", (event) => {
    submitter = (event as SubmitEvent).submitter;
  });
  form.addEventListener("reset", () => {
    resetCount++;
  });
  resetInput.defaultValue = "initial";
  resetInput.value = "changed";
  resetButton.type = "reset";
  form.append(submitButton, resetInput, resetButton);
  window.document.body.appendChild(form);
  submitButton.dispatchEvent(new window.MouseEvent("click"));
  expect(submitter).toBe(submitButton);
  resetButton.click();
  expect(resetCount).toBe(1);
  expect(resetInput.value).toBe("initial");

  const details = window.document.createElement("details") as HTMLDetailsElement;
  const summary = window.document.createElement("summary");
  let toggleCount = 0;
  details.addEventListener("toggle", () => {
    toggleCount++;
  });
  details.appendChild(summary);
  expect(details).toBeInstanceOf(HTMLDetailsElement);
  expect(details.constructor).toBe(window.HTMLDetailsElement);
  expect(Object.prototype.toString.call(details)).toBe("[object HTMLDetailsElement]");
  expect(Object.getOwnPropertyNames(window.HTMLDetailsElement.prototype)).toContain("ontoggle");
  expect(Object.getOwnPropertyNames(window.HTMLDetailsElement.prototype)).toContain("open");
  details.ontoggle = () => {
    toggleCount++;
  };
  summary.click();
  expect(details.open).toBe(true);
  // The toggle event is queued as a task, as in Chromium, and changes before it fires
  // coalesce into one event.
  expect(toggleCount).toBe(0);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(toggleCount).toBe(2);
  details.open = false;
  details.open = true;
  details.open = false;
  expect(toggleCount).toBe(2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(toggleCount).toBe(4);

  const dialog = window.document.createElement("dialog") as HTMLDialogElement;
  let closeCount = 0;
  dialog.addEventListener("close", () => {
    closeCount++;
  });
  expect(dialog).toBeInstanceOf(HTMLDialogElement);
  for (const name of ["close", "oncancel", "onclose", "open", "returnValue", "show", "showModal"]) {
    expect(Object.getOwnPropertyNames(window.HTMLDialogElement.prototype)).toContain(name);
  }
  dialog.onclose = () => {
    closeCount++;
  };
  // As Chromium, close() on a closed dialog keeps its returnValue.
  dialog.close("closed-before-open");
  expect(dialog.returnValue).toBe("");
  expect(closeCount).toBe(0);
  window.document.body.append(dialog);
  dialog.showModal();
  dialog.close("ok");
  expect(dialog.open).toBe(false);
  expect(dialog.returnValue).toBe("ok");
  // The close event is a task.
  expect(closeCount).toBe(0);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(closeCount).toBe(2);
});

it("supports focus and blur state with focus events", () => {
  const window = new Window();
  const input = window.document.createElement("input") as HTMLInputElement;
  const calls: string[] = [];

  (input as unknown as { onchange: (event: Event) => void }).onchange = (event) => {
    calls.push(`${event.type}:property`);
  };
  input.addEventListener("focus", (event) => {
    calls.push(
      `${event.type}:${event.bubbles}:${event.composed}:${window.document.activeElement === input}`
    );
  });
  input.addEventListener("focusin", (event) => {
    calls.push(
      `${event.type}:${event.bubbles}:${event.composed}:${window.document.activeElement === input}`
    );
  });
  input.addEventListener("blur", (event) => {
    calls.push(
      `${event.type}:${event.bubbles}:${event.composed}:${window.document.activeElement === input}`
    );
  });
  input.addEventListener("focusout", (event) => {
    calls.push(
      `${event.type}:${event.bubbles}:${event.composed}:${window.document.activeElement === input}`
    );
  });

  window.document.body.appendChild(input);

  expect(window.document.activeElement).toBe(window.document.body);
  input.focus();
  expect(window.document.activeElement).toBe(input);
  input.blur();
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
  expect(window.document.activeElement).toBe(window.document.body);
  input.disabled = true;
  input.focus();
  expect(window.document.activeElement).toBe(window.document.body);
  input.disabled = false;
  window.document.body.inert = true;
  input.focus();
  expect(window.document.activeElement).toBe(window.document.body);
  window.document.body.inert = false;
  input.focus();
  input.remove();
  expect(window.document.activeElement).toBe(window.document.body);
  expect(calls).toEqual([
    "focus:false:true:true",
    "focusin:true:true:true",
    "blur:false:true:false",
    "focusout:true:true:false",
    "change:property",
    "focus:false:true:true",
    "focusin:true:true:true",
    // Chromium blurs a focused element before removing it.
    "blur:false:true:false",
    "focusout:true:true:false"
  ]);
});

it("focuses only focusable areas, as browsers do", () => {
  const window = new Window();
  const document = window.document;
  document.body.innerHTML = [
    '<div id="plain">x</div>',
    '<div id="tabbable" tabindex="-1">x</div>',
    '<div id="bad-tabindex" tabindex="x">x</div>',
    '<a id="anchor">a</a>',
    '<a id="link" href="#x">a</a>',
    '<input id="hidden" type="hidden">',
    '<input id="text">',
    '<button id="button">b</button>',
    '<span id="editable" contenteditable="true"><b id="inner">e</b></span>',
    '<details><summary id="summary">s</summary><summary id="second">t</summary></details>',
    '<video id="video"></video>',
    '<video id="controls" controls></video>',
    '<svg><a id="svg-link" href="#y"><text>t</text></a><rect id="rect"></rect></svg>'
  ].join("");
  const results: Record<string, boolean> = {};
  for (const id of [
    "plain",
    "tabbable",
    "bad-tabindex",
    "anchor",
    "link",
    "hidden",
    "text",
    "button",
    "editable",
    "inner",
    "summary",
    "second",
    "video",
    "controls",
    "svg-link",
    "rect"
  ]) {
    const element = document.getElementById(id) as HTMLElement;
    (document.getElementById("button") as HTMLElement).focus();
    element.focus();
    results[id] = document.activeElement === element;
  }
  expect(results).toEqual({
    plain: false,
    tabbable: true,
    "bad-tabindex": false,
    anchor: false,
    link: true,
    hidden: false,
    text: true,
    button: true,
    editable: true,
    inner: false,
    summary: true,
    second: false,
    video: false,
    controls: true,
    "svg-link": true,
    rect: false
  });

  // A non-focusable element's focus() leaves the focused element alone.
  const text = document.getElementById("text") as HTMLElement;
  text.focus();
  const events: string[] = [];
  text.addEventListener("blur", () => events.push("blur"));
  (document.getElementById("plain") as HTMLElement).focus();
  expect(document.activeElement).toBe(text);
  expect(events).toEqual([]);
});

it("delegates focus from shadow hosts to their first focusable area", () => {
  const window = new Window();
  const document = window.document;
  const outside = document.createElement("button");
  const host = document.createElement("div");
  document.body.append(outside, host);
  const shadowRoot = host.attachShadow({ mode: "closed", delegatesFocus: true });
  expect(shadowRoot.delegatesFocus).toBe(true);
  shadowRoot.innerHTML =
    "<span>label</span><button disabled>off</button><div inert><input></div>" +
    '<div id="nested-host"></div><input id="second">';
  const nestedHost = shadowRoot.getElementById("nested-host")!;
  const nestedRoot = nestedHost.attachShadow({ mode: "open", delegatesFocus: true });
  nestedRoot.innerHTML = '<p>text</p><input id="deep">';
  const deep = nestedRoot.getElementById("deep")!;
  const second = shadowRoot.getElementById("second") as HTMLElement;
  const events: string[] = [];
  deep.addEventListener("focus", () => events.push("deep:focus"));
  host.addEventListener("focusin", () => events.push("host:focusin"));

  outside.focus();
  host.focus();
  expect(document.activeElement).toBe(host);
  expect(shadowRoot.activeElement).toBe(nestedHost);
  expect(nestedRoot.activeElement).toBe(deep);
  expect(events).toEqual(["deep:focus", "host:focusin"]);

  // Focus already inside the host stays where it is.
  second.focus();
  expect(shadowRoot.activeElement).toBe(second);
  host.focus();
  expect(shadowRoot.activeElement).toBe(second);

  // Without a focusable area there is nothing to focus.
  const empty = document.createElement("div");
  document.body.append(empty);
  empty.attachShadow({ mode: "open", delegatesFocus: true }).innerHTML = "<span>x</span>";
  outside.focus();
  empty.focus();
  expect(document.activeElement).toBe(outside);

  // A host without delegatesFocus is not focusable by itself.
  const plain = document.createElement("div");
  document.body.append(plain);
  plain.attachShadow({ mode: "open" }).innerHTML = "<input>";
  plain.focus();
  expect(document.activeElement).toBe(outside);

  // Clones keep the setting.
  const clonable = document.createElement("div");
  clonable.attachShadow({ mode: "open", delegatesFocus: true, clonable: true });
  const clone = clonable.cloneNode(true) as HTMLElement;
  expect(clone.shadowRoot?.delegatesFocus).toBe(true);
});

it("supports focus and blur on SVG elements with related targets", () => {
  const window = new Window();
  const svg = window.document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const div = window.document.createElement("div");
  // Neither is focusable by default; a tabindex makes both focusable areas.
  svg.setAttribute("tabindex", "0");
  div.setAttribute("tabindex", "-1");
  const calls: string[] = [];

  svg.addEventListener("focus", (event) => {
    calls.push(
      `svg:${event.type}:${event.composed}:${(event as FocusEvent).relatedTarget === null}`
    );
  });
  svg.addEventListener("blur", (event) => {
    calls.push(
      `svg:${event.type}:${event.composed}:${(event as FocusEvent).relatedTarget === div}`
    );
  });
  div.addEventListener("focus", (event) => {
    calls.push(
      `div:${event.type}:${event.composed}:${(event as FocusEvent).relatedTarget === svg}`
    );
  });

  svg.focus();
  expect(window.document.activeElement).toBe(window.document.body);
  window.document.body.append(svg, div);
  svg.focus();
  expect(window.document.activeElement).toBe(svg);
  div.focus();
  expect(window.document.activeElement).toBe(div);
  div.blur();
  expect(window.document.activeElement).toBe(window.document.body);
  expect(calls).toEqual(["svg:focus:true:true", "svg:blur:true:true", "div:focus:true:true"]);
});

it("activates the button whose content is clicked", () => {
  const window = new Window();
  window.document.body.innerHTML =
    "<form><button id=submit><span id=label>Send</span></button><button type=reset id=reset><b>Reset</b></button><input name=q value=a></form>";
  const form = window.document.querySelector("form")!;
  const events: string[] = [];
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    events.push(`submit:${(event as unknown as { submitter: Element | null }).submitter?.id}`);
  });
  form.addEventListener("reset", () => events.push("reset"));
  window.document
    .getElementById("label")!
    .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  window.document
    .querySelector("#reset b")!
    .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  expect(events).toEqual(["submit:submit", "reset"]);
});

it("activates only the nearest element with activation behavior", () => {
  const window = new Window("", "https://example.test/page");
  const { document } = window;
  document.body.innerHTML =
    '<a href="#link"><form><button id=submit>Go</button></form></a><details><summary><label><button type=button id=plain></button></label></summary></details>';
  const events: string[] = [];
  document.querySelector("form")!.addEventListener("submit", (event) => {
    event.preventDefault();
    events.push("submit");
  });
  document.querySelector("details")!.addEventListener("toggle", () => events.push("toggle"));
  (document.getElementById("submit") as HTMLButtonElement).click();
  (document.getElementById("plain") as HTMLButtonElement).click();
  expect(events).toEqual(["submit"]);
  expect(window.location.hash).toBe("");
});

it("dispatches click events with bubbling", () => {
  const window = new Window();
  const parent = window.document.createElement("section");
  const button = window.document.createElement("button");
  const calls: string[] = [];

  button.addEventListener("click", (event) => {
    calls.push(`button:${event.target === button}:${event.currentTarget === button}`);
  });
  parent.addEventListener("click", (event) => {
    calls.push(`parent:${event.target === button}:${event.currentTarget === parent}`);
  });

  parent.appendChild(button);
  window.document.body.appendChild(parent);
  button.click();

  expect(calls).toEqual(["button:true:true", "parent:true:true"]);
});

it("ignores click() on an element whose click() is in progress, as Chromium does", () => {
  const window = new Window("<div id=outer><button>Go</button></div>");
  const outer = window.document.getElementById("outer") as HTMLElement;
  const button = window.document.querySelector("button") as HTMLElement;
  const calls: string[] = [];

  button.addEventListener("click", () => {
    calls.push("button");
    // The button's flag is set, so this click() returns; outer's isn't, so its click() fires.
    button.click();
    outer.click();
  });
  outer.addEventListener("click", (event) => {
    calls.push(`outer:${event.target === button ? "button" : "outer"}`);
    button.click();
  });

  button.click();
  // Chromium 158 logs the same sequences.
  expect(calls).toEqual(["button", "outer:outer", "outer:button"]);

  calls.length = 0;
  outer.click();
  expect(calls).toEqual(["outer:outer", "button", "outer:button"]);

  // The flag is cleared after a listener throws.
  calls.length = 0;
  const throwing = () => {
    throw new Error("boom");
  };
  window.addEventListener("error", (event) => event.preventDefault(), { once: true });
  button.addEventListener("click", throwing, { once: true });
  button.click();
  button.click();
  expect(calls.filter((call) => call === "button")).toHaveLength(2);
});

it("dispatches plain click events without activating form controls", () => {
  const window = new Window('<form><input type="checkbox"><button>Save</button></form>');
  const form = window.document.querySelector("form")!;
  const checkbox = form.querySelector("input") as HTMLInputElement;
  const button = form.querySelector("button")!;
  const clicked: unknown[] = [];
  const submitters: unknown[] = [];

  form.addEventListener("click", (event) => clicked.push(event.target));
  form.addEventListener("submit", (event) => {
    submitters.push((event as InstanceType<typeof window.SubmitEvent>).submitter);
    event.preventDefault();
  });

  checkbox.dispatchEvent(new window.Event("click", { bubbles: true }));
  button.dispatchEvent(new window.Event("click", { bubbles: true }));
  expect(clicked).toEqual([checkbox, button]);
  expect(checkbox.checked).toBe(false);
  expect(submitters).toEqual([]);

  checkbox.click();
  button.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  expect(checkbox.checked).toBe(true);
  expect(submitters).toEqual([button]);
});

describe("removing the focused element", () => {
  // Chromium's behavior, checked against it: the HTML Standard's focus fixup fires nothing.
  it("blurs it first, while it is still connected", () => {
    const window = new Window();
    const { document } = window;
    type Node = NonNullable<ReturnType<typeof document.getElementById>>;
    const removals: [string, (p: Node, b: Node) => void][] = [
      ["removeChild", (p, b) => p.removeChild(b)],
      ["innerHTML", (p) => (p.innerHTML = "")],
      ["textContent", (p) => (p.textContent = "")],
      ["replaceChildren", (p) => p.replaceChildren()],
      ["outerHTML", (p) => (p.outerHTML = "<i></i>")]
    ];
    for (const [, remove] of removals) {
      document.body.innerHTML = `<div id=p><button id=b>b</button></div>`;
      const p = document.getElementById("p")!;
      const b = document.getElementById("b")!;
      const log: string[] = [];
      for (const type of ["blur", "focusout"]) {
        b.addEventListener(type, (event) =>
          log.push(
            `${type} ${(event as unknown as { relatedTarget: unknown }).relatedTarget} ${document.activeElement?.tagName} ${b.isConnected}`
          )
        );
      }
      p.addEventListener("focusout", () => log.push("bubbled"));
      b.focus();
      remove(p, b);
      expect(log).toEqual(["blur null BODY true", "focusout null BODY true", "bubbled"]);
      expect(document.activeElement).toBe(document.body);
    }
  });

  // Checked against Chromium 158: after a `disabled` change, focus fixup runs at the end
  // of the next rendering step, after animation frame callbacks and resize observations,
  // and fires blur and focusout.
  it("blurs a focused control that becomes disabled, at the end of the rendering step", async () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = `<fieldset id=f><div id=p><button id=b>b</button></div></fieldset><input id=i>`;
    const b = document.getElementById("b") as unknown as HTMLButtonElement;
    const log: string[] = [];
    const active = () => document.activeElement?.id || document.activeElement?.tagName;
    for (const type of ["blur", "focusout"]) {
      b.addEventListener(type, () => log.push(`${type} ${active()}`));
    }
    document.getElementById("p")!.addEventListener("focusout", () => log.push("bubbled"));
    const frame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
    const task = async () => {
      await frame();
      await frame();
    };

    b.focus();
    b.disabled = true;
    log.push(`sync ${active()}`);
    window.setTimeout(() => log.push(`timeout ${active()}`), 0);
    window.requestAnimationFrame(() => log.push(`raf ${active()}`));
    new window.ResizeObserver(() => log.push(`ro ${active()}`)).observe(
      document.documentElement as never
    );
    await task();
    expect(log).toEqual([
      "sync b",
      "timeout b",
      "raf b",
      "ro b",
      "blur BODY",
      "focusout BODY",
      "bubbled"
    ]);
    expect(document.activeElement).toBe(document.body);

    // Re-enabled before the rendering step: focus stays.
    log.length = 0;
    b.disabled = false;
    b.focus();
    b.disabled = true;
    b.disabled = false;
    await task();
    expect(log).toEqual([]);
    expect(document.activeElement).toBe(b);

    // A fieldset that becomes disabled blurs the control in it at once, as Chromium 158.
    document.getElementById("f")!.setAttribute("disabled", "");
    expect(log).toEqual(["blur BODY", "focusout BODY", "bubbled"]);
    log.length = 0;
    await task();
    expect(log).toEqual([]);

    // Other elements keep focus: `disabled` does not apply to them.
    const div = document.createElement("div");
    div.tabIndex = 0;
    document.body.append(div);
    div.focus();
    div.setAttribute("disabled", "");
    await task();
    expect(document.activeElement).toBe(div);
  });
});

describe("focus fixup", () => {
  // Checked against Chromium 158: like a `disabled` change, a change that leaves the
  // focused element unfocusable moves focus to the body at the end of the next
  // rendering step, with blur and focusout. A `hidden` attribute on the element, and a
  // `tabindex` or `contenteditable` change that leaves it unfocusable, blur at once.
  it("blurs a focused element that stops being focusable", async () => {
    const window = new Window();
    const { document } = window;
    const frame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
    const task = async () => {
      await frame();
      await frame();
    };
    const cases: [string, (element: HTMLElement) => void, boolean][] = [
      ["<button id=e>b</button>", (e) => (e.style.display = "none"), false],
      ["<div><button id=e>b</button></div>", (e) => (e.parentElement!.className = "gone"), false],
      [
        "<div><button id=e>b</button></div>",
        (e) => ((e.parentElement as unknown as HTMLElement).hidden = true),
        false
      ],
      ["<button id=e>b</button>", (e) => (e.style.visibility = "hidden"), false],
      ["<input id=e>", (e) => ((e as unknown as { inert: boolean }).inert = true), false],
      ["<input id=e>", (e) => e.setAttribute("type", "hidden"), false],
      ["<a id=e href=#>a</a>", (e) => e.removeAttribute("href"), false],
      ["<button id=e>b</button>", (e) => (e.hidden = true), true],
      ["<button id=e style='display: block'>b</button>", (e) => (e.hidden = true), true],
      ["<div id=e tabindex=0>d</div>", (e) => e.removeAttribute("tabindex"), true],
      ["<div id=e tabindex=0>d</div>", (e) => e.setAttribute("tabindex", "x"), true],
      ["<div id=e contenteditable>d</div>", (e) => (e.contentEditable = "false"), true],
      ["<div id=e contenteditable>d</div>", (e) => e.removeAttribute("contenteditable"), true]
    ];
    for (const [html, change, sync] of cases) {
      document.body.innerHTML = `<style>.gone { display: none }</style>${html}`;
      const element = document.getElementById("e") as unknown as HTMLElement;
      const log: string[] = [];
      for (const type of ["blur", "focusout"]) {
        element.addEventListener(type, () =>
          log.push(`${type} ${document.activeElement?.tagName}`)
        );
      }
      element.focus();
      expect(document.activeElement, html).toBe(element);
      change(element);
      expect(log, html).toEqual(sync ? ["blur BODY", "focusout BODY"] : []);
      await task();
      expect(log, html).toEqual(["blur BODY", "focusout BODY"]);
      expect(document.activeElement, html).toBe(document.body);
    }

    // Changes that leave it focusable keep focus.
    document.body.innerHTML = `<button id=e tabindex=0>b</button><div id=d tabindex=0>d</div>`;
    const div = document.getElementById("d") as unknown as HTMLElement;
    div.focus();
    div.tabIndex = -1;
    div.hidden = false;
    await task();
    expect(document.activeElement).toBe(div);
    div.setAttribute("hidden", "");
    div.removeAttribute("hidden");
    expect(document.activeElement).toBe(document.body);
    const keep = document.getElementById("e") as unknown as HTMLElement;
    keep.focus();
    keep.removeAttribute("tabindex");
    expect(document.activeElement).toBe(keep);
    const button = keep;
    button.focus();
    button.style.display = "none";
    button.style.display = "";
    button.textContent = "c";
    await task();
    expect(document.activeElement).toBe(button);
  });
});

describe("a press's focus", () => {
  // The browser-mode shim keeps a selection the focus handlers set, as Chromium 158 does.
  it("reports whether its handlers set the focused control's selection", () => {
    const { document } = new Window();
    document.body.innerHTML = `<button id=b>b</button><input id=i value="hello world">`;
    const input = document.getElementById("i") as unknown as HTMLInputElement;
    const button = document.getElementById("b") as unknown as HTMLElement;
    const press = () =>
      (document.defaultView as unknown as Record<symbol, (input: object) => unknown>)[
        Symbol.for("nativeDom.userInput")
      ]({ type: "press", focus: input, target: input });
    let handler = () => {};
    input.addEventListener("focus", () => handler());
    const results: unknown[] = [];
    for (const onFocus of [() => {}, () => input.select(), () => button.focus()]) {
      input.setSelectionRange(0, 11);
      button.focus();
      handler = onFocus;
      results.push(press());
    }
    // Already focused: no focus, so nothing to report.
    handler = () => {};
    input.focus();
    handler = () => input.select();
    results.push(press());
    expect(results).toEqual([false, true, false, false]);
  });
});

describe(":focus-visible", () => {
  const setup = () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = `<button id=a>a</button><button id=b>b</button><input id=t><div id=c tabindex=0>c</div>`;
    const get = (id: string) => document.getElementById(id) as unknown as HTMLElement;
    const visible = (id: string) => get(id).matches(":focus-visible");
    // The user's input as the browser-mode shim reports it.
    const userInput = (input: object) =>
      (window as unknown as Record<symbol, (input: object) => void>)[
        Symbol.for("nativeDom.userInput")
      ](input);
    const press = (id: string | null) =>
      userInput({ type: "press", focus: id === null ? null : get(id) });
    const key = (key: string, init: object = {}) => userInput({ type: "keydown", key, ...init });
    const tab = (id: string) => {
      key("Tab");
      get(id).focus();
      userInput({ type: "tabFocus" });
    };
    return { window, get, visible, press, key, tab };
  };

  // Checked against Chromium 158 with real input: Playwright's mouse and keyboard.
  it("follows Chromium's heuristics for the user's input", () => {
    const { get, visible, press, tab } = setup();
    const results: boolean[] = [];
    get("a").focus();
    results.push(visible("a"));
    press("b");
    results.push(visible("b"));
    get("a").focus();
    results.push(visible("a"));
    get("b").focus();
    results.push(visible("b"));
    press("t");
    results.push(visible("t"));
    tab("c");
    results.push(visible("c"));
    get("a").focus();
    results.push(visible("a"));
    get("b").focus({ focusVisible: false } as FocusOptions);
    results.push(visible("b"));
    press("c");
    get("a").focus({ focusVisible: true } as FocusOptions);
    results.push(visible("a"));
    expect(results).toEqual([true, false, false, false, true, true, true, false, true]);
  });

  // Checked against Chromium 158 with Playwright's mouse and keyboard.
  it("shows the ring of pointer-focused element once a key is pressed, as Chromium", () => {
    const { get, visible, press, key } = setup();
    press("a");
    const results = [visible("a")];
    key("Control", { ctrlKey: true });
    results.push(visible("a"));
    key("x");
    results.push(visible("a"));
    press("c");
    results.push(visible("c"));
    key("ArrowRight");
    results.push(visible("c"));
    press("b");
    get("a").focus();
    results.push(visible("a"));
    key("Shift");
    results.push(visible("a"));
    press("b");
    get("a").focus({ focusVisible: false } as FocusOptions);
    key("x");
    results.push(visible("a"));
    expect(results).toEqual([false, false, true, false, true, false, true, false]);
    // Computed style follows: a :focus-visible rule applies once the key is pressed.
    const { window, get: getIn, press: pressIn, key: keyIn } = setup();
    const style = window.document.createElement("style");
    style.textContent = "button:focus-visible { outline: 3px solid red }";
    window.document.head.append(style);
    pressIn("a");
    const outline = () => window.getComputedStyle(getIn("a")).outlineStyle;
    const styles = [outline()];
    keyIn("x");
    styles.push(outline());
    expect(styles).toEqual(["none", "solid"]);
  });

  it("counts a key press since the last pointer focus, as Chromium", () => {
    const { get, visible, press, key, tab } = setup();
    const after = (input: () => void) => {
      press("a");
      input();
      get("b").focus();
      return visible("b");
    };
    expect({
      key: after(() => key("x")),
      shift: after(() => key("Shift")),
      capsLock: after(() => key("CapsLock")),
      control: after(() => key("Control", { ctrlKey: true })),
      alt: after(() => key("Alt", { altKey: true })),
      chord: after(() => key("c", { ctrlKey: true })),
      // A press anywhere forgets earlier keys, but pressing a non-focusable area
      // doesn't move focus, so focus Tab moved still shows.
      keyThenPressOutside: after(() => {
        key("x");
        press(null);
      }),
      tabThenPressOutside: after(() => {
        tab("c");
        press(null);
      })
    }).toEqual({
      key: true,
      shift: true,
      capsLock: true,
      control: false,
      alt: false,
      chord: false,
      keyThenPressOutside: false,
      tabThenPressOutside: true
    });
  });

  // Chromium 158 ignores dispatched (untrusted) input events here, so fireEvent and
  // user-event don't hide the focus ring of a later focus().
  it("ignores dispatched input events, as Chromium", () => {
    const { window, get, visible, press } = setup();
    const after = (dispatch: () => void) => {
      (window.document.activeElement as HTMLElement | null)?.blur();
      dispatch();
      get("b").focus();
      return visible("b");
    };
    const fire = (event: object) => get("a").dispatchEvent(event as never);
    expect({
      pointerdown: after(() => fire(new window.PointerEvent("pointerdown", { bubbles: true }))),
      mousedown: after(() => fire(new window.MouseEvent("mousedown", { bubbles: true }))),
      pointerdownThenFocus: after(() => {
        fire(new window.PointerEvent("pointerdown", { bubbles: true }));
        get("a").focus();
      }),
      keydownAfterPress: after(() => {
        press("a");
        fire(new window.KeyboardEvent("keydown", { key: "x", bubbles: true }));
      })
    }).toEqual({
      pointerdown: true,
      mousedown: true,
      pointerdownThenFocus: true,
      keydownAfterPress: false
    });
  });
});

describe("focusing elements that are not rendered", () => {
  // Checked against Chromium.
  it("does nothing under display: none or with visibility other than visible", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      `<button id=a style="visibility: hidden">a</button><div style="visibility: hidden"><button id=b>b</button></div>` +
      `<div style="display: none"><button id=c>c</button></div><div tabindex=-1 id=d style="opacity: 0">d</div>` +
      `<div style="visibility: hidden"><div id=e tabindex=-1 style="visibility: visible">e</div></div>`;
    const focuses = (id: string) => {
      const element = document.getElementById(id) as unknown as { focus(): void };
      element.focus();
      return document.activeElement === (element as unknown);
    };
    expect(["a", "b", "c", "d", "e"].map(focuses)).toEqual([false, false, false, true, true]);
  });

  it("does not focus UA-hidden base and basefont elements on sheetless documents", () => {
    const window = new Window();
    const { document } = window;
    for (const tag of ["base", "basefont"]) {
      const el = document.body.appendChild(document.createElement(tag)) as unknown as HTMLElement;
      el.tabIndex = 0;
      el.focus();
      expect(window.getComputedStyle(el).display, tag).toBe("none");
      expect(document.activeElement, tag).not.toBe(el);
    }
  });

  it("follows Chromium for display: contents, content-visibility and image map areas", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      `<div id=a tabindex=-1 style="display: contents">a</div><div style="display: contents"><button id=b>b</button></div>` +
      `<div style="content-visibility: hidden"><button id=c>c</button></div><button id=d style="content-visibility: hidden">d</button>` +
      `<map name=m><area id=e href="#" shape=rect coords="0,0,10,10"></map><img usemap="#m" width=20 height=20>` +
      `<map name=n><area id=f href="#" shape=rect coords="0,0,10,10"></map>`;
    const focuses = (id: string) => {
      const element = document.getElementById(id) as unknown as { focus(): void };
      element.focus();
      return document.activeElement === (element as unknown);
    };
    expect(["a", "b", "c", "d", "e", "f"].map(focuses)).toEqual([
      false,
      true,
      false,
      true,
      true,
      false
    ]);
  });

  it("applies content-visibility: hidden only to boxes that can be size-contained", () => {
    const window = new Window();
    const { document } = window;
    // Chromium 158 leaves the contents of display: contents, inline and table boxes rendered.
    const displays = ["contents", "inline", "table", "table-cell", "block", "inline-block"];
    document.body.innerHTML = displays
      .map(
        (display) =>
          `<div style="display: ${display}; content-visibility: hidden"><button id=${display}>x</button></div>`
      )
      .join("");
    const shown = displays.map((display) => {
      const button = document.getElementById(display) as unknown as HTMLElement;
      button.focus();
      return [button.checkVisibility(), document.activeElement === button];
    });
    expect(shown).toEqual([
      [true, true],
      [true, true],
      [true, true],
      [true, true],
      [false, false],
      [false, false]
    ]);
  });

  it("checks the flat tree: shadow hosts, slots and shadow-tree ancestors", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      `<div id=h1><button id=a>a</button></div>` +
      `<div id=h2 style="display: none"><button id=b>b</button></div>` +
      `<div id=h3><button id=c>c</button></div>` +
      `<div id=h4 style="visibility: hidden"><button id=d>d</button></div>` +
      `<div id=h5></div>`;
    const shadow = (id: string, html: string) => {
      const root = document.getElementById(id)!.attachShadow({ mode: "open" });
      root.innerHTML = html;
      return root;
    };
    // Slotted into a slot under display: none in the shadow tree.
    shadow("h1", `<div style="display: none"><slot></slot></div>`);
    // The host is display: none.
    shadow("h2", `<slot></slot>`);
    // The slot itself is display: none, and a shadow-tree button under display: none.
    const third = shadow(
      "h3",
      `<slot style="display: none"></slot><div style="display: none"><button id=e>e</button></div>` +
        `<div style="visibility: hidden"><button id=f>f</button></div><button id=g>g</button>`
    );
    // Visibility inherits through the slot.
    shadow("h4", `<slot></slot>`);
    // A shadow-tree button inside a slot's fallback under display: none.
    const fifth = shadow(
      "h5",
      `<div style="display: none"><slot><button id=i>i</button></slot></div>`
    );
    const focuses = (element: { focus(): void } | null) => {
      element!.focus();
      const active = (element as unknown as Element).getRootNode() as unknown as {
        activeElement: unknown;
      };
      return active.activeElement === (element as unknown);
    };
    const light = (id: string) => document.getElementById(id) as unknown as HTMLElement;
    expect([light("a"), light("b"), light("c"), light("d")].map(focuses)).toEqual([
      false,
      false,
      false,
      false
    ]);
    const inShadow = (root: ShadowRoot, id: string) =>
      root.getElementById(id) as unknown as HTMLElement;
    expect([inShadow(third, "e"), inShadow(third, "f"), inShadow(third, "g")].map(focuses)).toEqual(
      [false, false, true]
    );
    expect(focuses(inShadow(fifth, "i"))).toBe(false);
    // Showing the ancestors makes them focusable.
    (
      document.getElementById("h1")!.shadowRoot!.firstChild as unknown as HTMLElement
    ).style.display = "";
    light("h2").style.display = "";
    expect([light("a"), light("b")].map(focuses)).toEqual([true, true]);
  });

  it("follows slot reassignment by name and by assign()", () => {
    const window = new Window();
    const { document } = window;
    const focuses = (element: HTMLElement) => {
      element.focus();
      const focused = document.activeElement === element;
      element.blur();
      return focused;
    };
    document.body.innerHTML = `<div id=h><button id=a slot=x>a</button></div><div id=m><button id=b>b</button></div>`;
    const named = document.getElementById("h")!.attachShadow({ mode: "open" });
    named.innerHTML = `<div style="display: none"><slot id=hidden name=x></slot></div><slot id=shown name=y></slot>`;
    const a = document.getElementById("a") as unknown as HTMLElement;
    const slot = (root: ShadowRoot, id: string) =>
      root.getElementById(id) as unknown as HTMLElement & { assign(...nodes: unknown[]): void };
    expect([focuses(a), a.checkVisibility()]).toEqual([false, false]);
    // Renaming the slots moves a into the shown one and back.
    slot(named, "hidden").setAttribute("name", "z");
    slot(named, "shown").setAttribute("name", "x");
    expect([focuses(a), a.checkVisibility()]).toEqual([true, true]);
    slot(named, "shown").setAttribute("name", "y");
    slot(named, "hidden").setAttribute("name", "x");
    expect([focuses(a), a.checkVisibility()]).toEqual([false, false]);

    const manual = document.getElementById("m")!.attachShadow({
      mode: "open",
      slotAssignment: "manual"
    });
    manual.innerHTML = `<div style="display: none"><slot id=hidden></slot></div><slot id=shown></slot>`;
    const b = document.getElementById("b") as unknown as HTMLElement;
    slot(manual, "hidden").assign(b);
    expect(focuses(b)).toBe(false);
    slot(manual, "shown").assign(b);
    expect(focuses(b)).toBe(true);
    slot(manual, "hidden").assign(b);
    expect(focuses(b)).toBe(false);
  });

  it("keeps tree-keyed caches and follows :focus styles as focus moves", () => {
    const window = new Window();
    const { document } = window;
    document.head.innerHTML = `<style>button:focus { color: rgb(1, 2, 3) }</style>`;
    document.body.innerHTML = `<p>text</p><button id=a>a</button><button id=b>b</button>`;
    const a = document.getElementById("a") as unknown as HTMLButtonElement;
    const b = document.getElementById("b") as unknown as HTMLButtonElement;
    const buttons = document.getElementsByTagName("button");
    const sheets = document.styleSheets;
    const range = document.createRange();
    range.selectNodeContents(document.body);
    expect(buttons.length).toBe(2);
    expect(document.body.textContent).toBe("textab");
    const color = (element: unknown) =>
      window.getComputedStyle(element as unknown as Element).color;
    expect(color(a)).toBe("rgb(0, 0, 0)");
    for (const [target, other] of [
      [a, b],
      [b, a]
    ] as const) {
      target.focus();
      expect(document.activeElement).toBe(target);
      expect(document.querySelector(":focus")).toBe(target);
      expect(color(target)).toBe("rgb(1, 2, 3)");
      expect(color(other)).toBe("rgb(0, 0, 0)");
      expect(document.styleSheets.length).toBe(sheets.length);
      expect(buttons.length).toBe(2);
      expect(document.body.textContent).toBe("textab");
      expect(range.endOffset).toBe(3);
    }
    // A tree change after the focus moves still reaches the caches.
    b.remove();
    expect(buttons.length).toBe(1);
    expect(document.body.textContent).toBe("texta");
    expect(range.endOffset).toBe(2);
    expect(document.activeElement).toBe(document.body);
    a.focus();
    a.blur();
    expect(color(a)).toBe("rgb(0, 0, 0)");
  });

  it("gives which as Chromium 158: a key's keyCode, a button plus one, else 0", () => {
    const window = new Window();
    const w = window as unknown as Record<string, new (type: string, init?: object) => any>;
    expect(new w.KeyboardEvent("keydown", { keyCode: 65 }).which).toBe(65);
    // Chromium ignores the init's which.
    expect(new w.KeyboardEvent("keydown", { which: 65 }).which).toBe(0);
    expect(new w.MouseEvent("click", { button: 2 }).which).toBe(3);
    expect(new w.PointerEvent("pointermove", { button: -1 }).which).toBe(0);
    expect(new w.FocusEvent("focus").which).toBe(0);
    expect(new w.InputEvent("input").which).toBe(0);
    expect(Object.getOwnPropertyNames(w.UIEvent.prototype)).toContain("which");
  });

  it("runs execCommand's insertText, undo and redo on the focused text control", () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = `<input id=a value=12345><button id=b>b</button>`;
    const input = document.getElementById("a") as unknown as HTMLInputElement;
    const events: string[] = [];
    for (const type of ["beforeinput", "input"]) {
      input.addEventListener(type, (event) => {
        const { inputType, data } = event as unknown as { inputType: string; data: string };
        events.push(`${type}:${inputType}:${data}:${input.value}`);
      });
    }
    expect(document.queryCommandEnabled("undo")).toBe(false);
    // Nothing editable focused.
    expect(document.execCommand("insertText", false, "XY")).toBe(false);
    input.focus();
    input.setSelectionRange(1, 3);
    expect(document.execCommand("insertText", false, "XY")).toBe(true);
    expect([input.value, input.selectionStart]).toEqual(["1XY45", 3]);
    expect(document.queryCommandEnabled("undo")).toBe(true);
    expect(document.execCommand("undo")).toBe(true);
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["12345", 1, 3]);
    expect(document.execCommand("redo")).toBe(true);
    expect(input.value).toBe("1XY45");
    // execCommand fires input only, as in Chromium.
    expect(events).toEqual([
      "input:insertText:XY:1XY45",
      "input:historyUndo:null:12345",
      "input:historyRedo:null:1XY45"
    ]);
    // A value script set since makes the undo a no-op that still fires input.
    input.value = "zz";
    expect(document.execCommand("undo")).toBe(true);
    expect(input.value).toBe("zz");
  });

  // Chromium 158 inserts before the text node: no empty Text node is left in front.
  it("inserts a line break or markup at a text node's start without an empty Text node", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = `<div id=ce contenteditable>abc</div>`;
    const ce = document.getElementById("ce")!;
    const run = (command: string, value?: string) => {
      ce.innerHTML = "abc";
      ce.focus();
      document.getSelection()!.collapse(ce.firstChild, 0);
      document.execCommand(command, false, value);
      return [...ce.childNodes].map((node) => node.nodeName);
    };
    expect(run("insertLineBreak")).toEqual(["BR", "#text"]);
    expect(run("insertHTML", "<b>x</b>")).toEqual(["B", "#text"]);
  });

  // Measured in Chromium 158 (t255 repro/editing/ed1.mjs and its follow-ups).
  it("runs execCommand's paragraph, line break and markup commands", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = `<div id=ce contenteditable></div><input id=i><textarea id=t></textarea>`;
    const ce = document.getElementById("ce")!;
    const events: string[] = [];
    ce.addEventListener("input", (event) => {
      const { inputType, data } = event as unknown as { inputType: string; data: string };
      events.push(`${inputType}:${data}`);
    });
    const run = (command: string, value?: string) => {
      ce.innerHTML = "one <b>two</b> three";
      ce.focus();
      document.getSelection()!.collapse(ce.firstChild, 2);
      return [document.execCommand(command, false, value), ce.innerHTML];
    };
    expect(run("insertParagraph")).toEqual([true, "on<div>e <b>two</b> three</div>"]);
    expect(run("insertLineBreak")).toEqual([true, "on<br>e <b>two</b> three"]);
    // insertHTML keeps scripts (they don't run), unlike a paste.
    expect(run("insertHTML", "<i>q</i><script>1</script>")).toEqual([
      true,
      "on<i>q</i><script>1</script>e <b>two</b> three"
    ]);
    expect(events).toEqual(["insertParagraph:null", "insertLineBreak:null", ":null"]);
    const control = (id: string, command: string, value?: string) => {
      const element = document.getElementById(id) as unknown as HTMLInputElement;
      element.value = "hello";
      element.focus();
      element.setSelectionRange(2, 2);
      return [document.execCommand(command, false, value), element.value];
    };
    expect(control("i", "insertParagraph")).toEqual([true, "hello"]);
    expect(control("i", "insertHTML", "<i>q</i>x")).toEqual([true, "heqxllo"]);
    expect(control("t", "insertParagraph")).toEqual([true, "he\nllo"]);
    expect(control("t", "insertLineBreak")).toEqual([true, "he\nllo"]);
    expect(control("t", "insertHTML", "<i>q</i>x")).toEqual([true, "heqxllo"]);
    // insertParagraph adds a paragraph in a plaintext-only host too (Enter breaks the line).
    ce.setAttribute("contenteditable", "plaintext-only");
    ce.textContent = "plain";
    ce.focus();
    document.getSelection()!.collapse(ce.firstChild, 5);
    document.execCommand("insertParagraph");
    document.execCommand("insertText", false, "x");
    expect(ce.innerHTML).toBe("plain<div>x</div>");
  });

  it("selects a focused editing host's content and keeps a <br> when it is emptied", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = `<div id=ce contenteditable>one <b>two</b> three</div><p>static</p>`;
    const ce = document.getElementById("ce")!;
    ce.focus();
    expect(document.execCommand("selectAll")).toBe(true);
    expect(document.getSelection()!.toString()).toBe("one two three");
    expect(document.execCommand("delete")).toBe(true);
    expect(ce.innerHTML).toBe("<br>");
    ce.innerHTML = "<p>one</p><p>two</p>";
    document.getSelection()!.selectAllChildren(ce);
    document.execCommand("delete");
    expect(ce.innerHTML).toBe("<p><br></p>");
  });

  it("makes adjacent execCommand typing one undo step, and a deletion another", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = `<input id=i value=hello>`;
    const input = document.getElementById("i") as unknown as HTMLInputElement;
    input.focus();
    input.setSelectionRange(5, 5);
    document.execCommand("insertText", false, "1");
    document.execCommand("insertText", false, "2");
    expect([document.execCommand("undo"), input.value]).toEqual([true, "hello"]);
    expect(document.execCommand("undo")).toBe(false);
    expect([document.execCommand("redo"), input.value]).toEqual([true, "hello12"]);
    // Typing after a deletion extends the deletion's step (Chromium's TypingCommand).
    input.value = "hello";
    input.setSelectionRange(5, 5);
    document.execCommand("insertText", false, "1");
    document.execCommand("delete");
    document.execCommand("insertText", false, "2");
    document.execCommand("undo");
    expect(input.value).toBe("hello1");
    document.execCommand("undo");
    expect(input.value).toBe("hello");
  });

  it("undoes separate steps in an editing host, keeping the newest when the history outgrows its limit", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = `<div id=ce contenteditable><p>a</p><p>b</p></div>`;
    const ce = document.getElementById("ce")!;
    ce.focus();
    const selection = document.getSelection()!;
    // Moving the caret between edits makes each its own step; neighbours share their text.
    for (const index of [0, 1, 0]) {
      selection.collapse(ce.children[index].firstChild!, 1);
      document.execCommand("insertText", false, "x");
    }
    expect(ce.innerHTML).toBe("<p>axx</p><p>bx</p>");
    document.execCommand("undo");
    expect(ce.innerHTML).toBe("<p>ax</p><p>bx</p>");
    document.execCommand("undo");
    document.execCommand("undo");
    expect([ce.innerHTML, document.execCommand("undo")]).toEqual(["<p>a</p><p>b</p>", false]);
    document.execCommand("redo");
    expect(ce.innerHTML).toBe("<p>ax</p><p>b</p>");

    // A host of about 1 MB: the history keeps a few of its steps (native-dom's limit of
    // 4M characters; Chromium keeps 1000 steps).
    ce.innerHTML = `<p>${"y".repeat(1 << 20)}</p><p>z</p>`;
    for (let index = 0; index < 8; index++) {
      selection.collapse(ce.children[index & 1].firstChild!, 0);
      document.execCommand("insertText", false, String(index));
    }
    let undone = 0;
    while (document.execCommand("undo")) {
      undone++;
    }
    // Two steps fit: the oldest's text before it, and each step's text after it.
    expect(undone).toBe(2);
    expect(ce.textContent!.slice(0, 4)).toBe("420y");
  });

  it("copies and cuts the selection through execCommand", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = `<p id=p>static text</p><div id=ce contenteditable>edit me</div>`;
    const events: string[] = [];
    for (const type of ["copy", "cut"]) {
      document.addEventListener(type, (event) => {
        const { clipboardData, isTrusted } = event as unknown as {
          clipboardData: { types: string[] };
          isTrusted: boolean;
        };
        events.push(`${type}:${clipboardData.types.length}:${isTrusted}`);
      });
    }
    const selection = document.getSelection()!;
    selection.collapse(document.getElementById("p")!.firstChild, 1);
    expect([document.queryCommandEnabled("copy"), document.execCommand("copy")]).toEqual([
      false,
      false
    ]);
    selection.selectAllChildren(document.getElementById("p")!);
    expect([document.queryCommandEnabled("copy"), document.queryCommandEnabled("cut")]).toEqual([
      true,
      false
    ]);
    expect(document.execCommand("copy")).toBe(true);
    const ce = document.getElementById("ce")!;
    ce.focus();
    selection.selectAllChildren(ce);
    expect(document.queryCommandEnabled("cut")).toBe(true);
    expect(document.execCommand("cut")).toBe(true);
    expect(ce.innerHTML).toBe("<br>");
    expect(events).toEqual(["copy:0:true", "cut:0:true"]);
  });

  it("moves focus in sequential navigation order through the user-input hook", () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML =
      `<input id=a><button id=b tabindex=2>b</button><div id=c tabindex=0>c</div>` +
      `<div style="display:none"><input id=d></div><button id=e tabindex=1>e</button>` +
      `<input type=radio name=r id=f><input type=radio name=r id=g checked><input id=h>`;
    const hook = (window as unknown as Record<symbol, (input: object) => unknown>)[
      Symbol.for("nativeDom.userInput")
    ].bind(window);
    const order: string[] = [];
    for (let i = 0; i < 7; i++) {
      hook({ type: "tab", shift: false });
      const active = document.activeElement as unknown as { id: string; localName: string };
      order.push(active.id || active.localName);
    }
    // Positive tabindex first, then tree order; one stop per radio group; past the end
    // focus leaves the page, and the next Tab starts over.
    expect(order).toEqual(["e", "b", "a", "c", "g", "h", "body"]);
    hook({ type: "tab", shift: true });
    expect((document.activeElement as unknown as { id: string }).id).toBe("h");
  });

  // native-core picks the elements Tab looks at (focusScopeCandidates); each kind it
  // must not miss, in light trees, shadow trees and slots.
  it("finds every kind of tab stop, in shadow trees and slots too", () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML =
      `<div><span id=a tabindex=0>a</span><a id=nohref>x</a><a id=b href=#>b</a></div>` +
      `<svg><a id=c href=#><text>c</text></a><g id=d tabindex=0></g></svg>` +
      `<math><mi id=e tabindex=0>e</mi></math>` +
      `<div id=f contenteditable><p id=inner contenteditable>f</p></div>` +
      `<details><summary id=g>g</summary><summary id=second>s</summary></details>` +
      `<div id=host><textarea id=i></textarea></div>` +
      `<input type=hidden id=hidden><audio id=j controls></audio><video id=nocontrols></video>`;
    // A prefixed name: native-core keeps the qualified name, `svg:a`.
    const prefixed = document.createElementNS("http://www.w3.org/2000/svg", "svg:a");
    prefixed.id = "p";
    prefixed.setAttribute("href", "#");
    document.getElementById("d")!.after(prefixed);
    const host = document.getElementById("host")!;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<button id=h1>h1</button><slot></slot><select id=h2></select>`;
    const hook = (window as unknown as Record<symbol, (input: object) => unknown>)[
      Symbol.for("nativeDom.userInput")
    ].bind(window);
    const order: string[] = [];
    for (let i = 0; i < 13; i++) {
      hook({ type: "tab", shift: false });
      const active = document.activeElement as unknown as {
        id: string;
        localName: string;
        shadowRoot: ShadowRoot | null;
      };
      const inner = active.shadowRoot?.activeElement as { id: string } | null | undefined;
      order.push(inner?.id ?? (active.id || active.localName));
    }
    expect(order).toEqual(["a", "b", "c", "d", "p", "e", "f", "g", "h1", "i", "h2", "j", "body"]);

    // In designMode every element is editable: the document's root is the editing host.
    document.designMode = "on";
    (document.activeElement as unknown as { blur(): void }).blur();
    hook({ type: "tab", shift: false });
    expect((document.activeElement as unknown as { localName: string }).localName).toBe("html");
  });
});

// Chromium 158 reads the attributes, not the properties, which tests replace (Base UI's
// FloatingFocusManager tests set HTMLElement.prototype.inert; jsdom-era setups define
// isContentEditable).
it("decides focusability from the inert and contenteditable attributes, not the properties", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<button id=b>b</button><div id=e contenteditable>e</div>";
  const prototype = window.HTMLElement.prototype;
  const inert = Object.getOwnPropertyDescriptor(prototype, "inert")!;
  const editable = Object.getOwnPropertyDescriptor(prototype, "isContentEditable")!;
  Object.defineProperty(prototype, "inert", { configurable: true, writable: true, value: true });
  Object.defineProperty(prototype, "isContentEditable", {
    configurable: true,
    writable: true,
    value: false
  });
  try {
    const focused = (id: string) => {
      (document.getElementById(id) as unknown as HTMLElement).focus();
      return (document.activeElement as unknown as { id: string }).id;
    };
    expect([focused("b"), focused("e")]).toEqual(["b", "e"]);
  } finally {
    Object.defineProperty(prototype, "inert", inert);
    Object.defineProperty(prototype, "isContentEditable", editable);
  }
});

it("fires nothing for click() on a disabled form control, as Chromium does", () => {
  // Expected values were read from Chromium 158: click() returns at a disabled button,
  // input, select, textarea, option or optgroup, or one in a disabled fieldset outside its
  // first legend, but not at the disabled fieldset itself. A dispatched click still fires.
  const window = new Window();
  const { document } = window;
  document.body!.innerHTML =
    "<form id=f><button id=b disabled>b</button><input id=i disabled><select id=s disabled></select>" +
    "<textarea id=t disabled></textarea><input id=c type=checkbox disabled>" +
    "<input id=rd type=radio disabled><fieldset disabled><button id=fb>x</button>" +
    "<legend><button id=lb>y</button></legend></fieldset><fieldset id=fsd disabled></fieldset>" +
    "<option id=o disabled></option><optgroup id=og disabled><option id=oo></option></optgroup>" +
    "<a id=an disabled href='#'>a</a><div id=d disabled>d</div>" +
    "<button id=sb type=submit disabled></button><label id=l for=c>l</label></form>";
  const calls: string[] = [];
  document.getElementById("f")!.addEventListener("submit", (event) => {
    calls.push("submit");
    event.preventDefault();
  });
  for (const element of document.querySelectorAll("[id]") as Iterable<HTMLElement>) {
    if (element.id === "f") {
      continue;
    }
    for (const type of ["click", "input", "change"]) {
      element.addEventListener(type, (event) => {
        calls.push(`${type}@${element.id}`);
        // Keeps the legend's button from submitting and the link from navigating.
        if (element.id !== "l") {
          event.preventDefault();
        }
      });
    }
    element.click();
  }
  const checkbox = document.getElementById("c") as HTMLInputElement;
  expect(calls).toEqual(["click@lb", "click@fsd", "click@an", "click@d", "click@l"]);
  expect([checkbox.checked, (document.getElementById("rd") as HTMLInputElement).checked]).toEqual([
    false,
    false
  ]);
  document.getElementById("b")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  expect(calls.at(-1)).toBe("click@b");
  window.close();
});

it("lets blur and focus handlers cancel or redirect a focus change", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<input id=a><input id=b><input id=c>";
  const [a, b, c] = ["a", "b", "c"].map((id) => document.getElementById(id) as HTMLInputElement);
  const log: string[] = [];
  for (const element of [a, b, c]) {
    for (const type of ["focus", "blur", "focusin", "focusout"]) {
      element.addEventListener(type, (event) => {
        const related = (event as FocusEvent).relatedTarget as Element | null;
        log.push(`${type}@${element.id}:${related?.id ?? ""}`);
      });
    }
  }
  a.focus();
  log.length = 0;
  // Validate on blur: the field refocuses itself, and b never gets focus (Chromium).
  a.addEventListener("blur", () => a.focus(), { once: true });
  b.focus();
  expect(document.activeElement).toBe(a);
  expect(log).toEqual(["blur@a:b", "focus@a:", "focusin@a:", "focusout@a:"]);
  log.length = 0;
  // A blur handler that removes or disables the target leaves focus on the body.
  a.addEventListener("blur", () => b.remove(), { once: true });
  b.focus();
  expect(document.activeElement).toBe(document.body);
  expect(log).toEqual(["blur@a:b", "focusout@a:b"]);
  document.body.append(b);
  a.focus();
  a.addEventListener("blur", () => (b.disabled = true), { once: true });
  log.length = 0;
  b.focus();
  expect(document.activeElement).toBe(document.body);
  expect(log).toEqual(["blur@a:b", "focusout@a:b"]);
  // A focus handler that moves focus skips the stale focusin.
  c.addEventListener("focus", () => a.focus(), { once: true });
  log.length = 0;
  c.focus();
  expect(document.activeElement).toBe(a);
  expect(log).toEqual(["focus@c:", "blur@c:a", "focusout@c:a", "focus@a:c", "focusin@a:c"]);
});

it("blurs the focused element when it or an ancestor is moved or replaced", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<ul id=l><li id=x><input id=a></li><li id=y>y</li></ul><input id=b>";
  const list = document.getElementById("l")!;
  const [x, y] = [document.getElementById("x")!, document.getElementById("y")!];
  const a = document.getElementById("a") as HTMLInputElement;
  const log: string[] = [];
  a.addEventListener("blur", () => log.push(`blur:${a.isConnected}`));
  a.addEventListener("focusout", () => log.push("focusout"));
  a.focus();
  // Moving a sibling keeps focus.
  list.insertBefore(y, x);
  expect(document.activeElement).toBe(a);
  // Chromium: moving the focused element's subtree removes it first.
  list.appendChild(x);
  expect(document.activeElement).toBe(document.body);
  expect(log).toEqual(["blur:true", "focusout"]);
  for (const move of [
    () => list.insertBefore(x, y),
    () => x.after(a),
    () => list.replaceChild(document.createElement("li"), x),
    () => a.replaceWith(document.createElement("i"))
  ]) {
    list.append(x);
    x.append(a);
    a.focus();
    log.length = 0;
    move();
    expect(document.activeElement).toBe(document.body);
    expect(log).toEqual(["blur:true", "focusout"]);
  }
  // moveBefore() keeps focus.
  document.body.append(a);
  a.focus();
  (list as unknown as { moveBefore(node: unknown, child: null): void }).moveBefore(a, null);
  expect(document.activeElement).toBe(a);
});

it("blurs the focused element that append() or replaceChildren() moves", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div id=a><input id=i></div><div id=b></div>";
  const [a, b] = [document.getElementById("a")!, document.getElementById("b")!];
  const i = document.getElementById("i") as HTMLInputElement;
  const log: string[] = [];
  i.addEventListener("blur", () => log.push(`blur:${i.isConnected}`));
  i.addEventListener("focusout", () => log.push("focusout"));
  i.focus();
  // Appending other nodes keeps focus.
  b.append(document.createElement("span"), "t");
  expect(document.activeElement).toBe(i);
  expect(log).toEqual([]);
  // Chromium: the element, or an ancestor, is removed first, even into a detached node.
  for (const move of [
    () => b.append(i),
    () => b.append(a),
    () => b.append(i, "x"),
    () => b.replaceChildren(i),
    () => b.replaceChildren("x", a),
    () => document.createElement("div").append(i)
  ]) {
    document.body.prepend(a);
    a.append(i);
    i.focus();
    log.length = 0;
    move();
    expect(document.activeElement).toBe(document.body);
    expect(log).toEqual(["blur:true", "focusout"]);
  }
  // Focus in a moved shadow host's tree.
  const host = document.createElement("div");
  document.body.append(host);
  host.attachShadow({ mode: "open" }).append(i);
  i.focus();
  log.length = 0;
  b.append(document.createElement("p"), host);
  expect(document.activeElement).toBe(document.body);
  expect(log).toEqual(["blur:true", "focusout"]);
  // A blur listener that moves the target first is seen by the insertion's checks.
  document.body.prepend(a);
  a.append(i);
  i.focus();
  i.addEventListener("blur", () => i.append(b), { once: true });
  expect(() => b.append(a)).toThrow(expect.objectContaining({ name: "HierarchyRequestError" }));
});

it("focuses on select(), through a label, and blurs through a shadow host", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<input id=i value=abc><textarea id=t>abc</textarea><input id=c type=checkbox>" +
    "<label id=l for=i>L</label><label id=l2>x<button id=b>b</button></label>" +
    "<label id=l3 for=d>d</label><input id=d disabled><div id=h></div>";
  const byId = (id: string) => document.getElementById(id) as HTMLInputElement;
  // Chromium: select() focuses the control first, whatever its type.
  byId("i").select();
  expect(document.activeElement).toBe(byId("i"));
  expect([byId("i").selectionStart, byId("i").selectionEnd]).toEqual([0, 3]);
  byId("t").select();
  expect(document.activeElement).toBe(byId("t"));
  byId("c").select();
  expect(document.activeElement).toBe(byId("c"));
  // A label that can't take focus passes it to its control.
  byId("l").focus();
  expect(document.activeElement).toBe(byId("i"));
  byId("l2").focus();
  expect(document.activeElement).toBe(byId("b"));
  byId("b").blur();
  byId("l3").focus();
  expect(document.activeElement).toBe(document.body);
  // So does a label with a tabindex that isn't rendered.
  byId("l").tabIndex = 0;
  byId("l").style.display = "none";
  byId("l").focus();
  expect(document.activeElement).toBe(byId("i"));
  byId("i").blur();
  // A host's blur() blurs the element focused in its shadow tree.
  const shadow = byId("h").attachShadow({ mode: "open" });
  shadow.innerHTML = "<input id=inner>";
  (shadow.getElementById("inner") as HTMLInputElement).focus();
  expect(document.activeElement).toBe(byId("h"));
  byId("h").blur();
  expect(document.activeElement).toBe(document.body);
  expect(shadow.activeElement).toBeNull();
});

it("keeps elements that can't be disabled focusable with a disabled attribute", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<span id=a tabindex=-1 disabled>a</span><span id=b tabindex=0 disabled>b</span><button id=c disabled></button>";
  for (const id of ["a", "b"]) {
    const element = document.getElementById(id) as HTMLElement;
    element.focus();
    expect(document.activeElement).toBe(element);
  }
  (document.getElementById("c") as HTMLElement).focus();
  expect(document.activeElement).toBe(document.getElementById("b"));
});

describe("the summary for its details", () => {
  const SVG = "http://www.w3.org/2000/svg";
  it("makes only a details element's first HTML summary child focusable and toggling", () => {
    const window = new Window();
    const details = window.document.createElement("details") as HTMLDetailsElement;
    const svgSummary = window.document.createElementNS(SVG, "summary");
    const main = window.document.createElement("summary");
    const second = window.document.createElement("summary");
    const span = window.document.createElement("span");
    second.append(span);
    details.append(svgSummary, main, second);
    window.document.body.append(details);
    expect([main.tabIndex, second.tabIndex]).toEqual([0, -1]);
    second.click();
    span.click();
    expect(details.open).toBe(false);
    main.click();
    expect(details.open).toBe(true);
    main.focus();
    expect(window.document.activeElement).toBe(main);
    second.focus();
    expect(window.document.activeElement).toBe(main);

    const other = window.document.createElementNS("urn:x", "details");
    const summary = window.document.createElement("summary");
    other.append(summary);
    expect(summary.tabIndex).toBe(-1);
  });
});
