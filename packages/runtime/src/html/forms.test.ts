import { describe, expect, it, onTestFinished } from "vite-plus/test";
import {
  Element,
  Event,
  HTMLButtonElement,
  HTMLDataListElement,
  HTMLElement,
  HTMLFieldSetElement,
  HTMLFormElement,
  HTMLIFrameElement,
  HTMLInputElement,
  HTMLOptionElement,
  HTMLOutputElement,
  HTMLSelectElement,
  HTMLTableElement,
  HTMLTextAreaElement,
  RadioNodeList,
  Text,
  Window
} from "../index.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";
import { getRuntimeStats, resetRuntimeStats } from "../stats.js";

// A directionless text-control selection reads "forward" in Chromium off macOS.
const NONE = process.platform === "darwin" ? "none" : "forward";

it("does not dispatch form activation for same-named elements outside HTML", () => {
  const window = new Window();
  const { document } = window;
  const form = document.createElement("form");
  const label = document.createElement("label");
  const foreignInput = document.createElementNS(null, "input");
  foreignInput.id = "foreign";
  foreignInput.setAttribute("required", "");
  label.htmlFor = foreignInput.id;
  form.append(label, foreignInput, document.createElementNS("urn:other", "button"));
  document.body.append(form);
  for (const element of form.children) {
    expect(element.dispatchEvent(new window.MouseEvent("click"))).toBe(true);
  }
  expect(label.control).toBeNull();
  expect(form.elements).toHaveLength(0);
  expect(form.checkValidity()).toBe(true);
});

it("groups radios only by a non-empty name within one form owner and tree", () => {
  const window = new Window();
  const document = window.document;
  const radio = (name?: string) => {
    const input = document.createElement("input") as HTMLInputElement;
    input.type = "radio";
    if (name !== undefined) {
      input.name = name;
    }
    return input;
  };

  // Radios without a name, or with an empty one, are in no group.
  const unnamed = [radio(), radio(), radio("")];
  document.body.append(...unnamed);
  for (const input of unnamed) {
    input.checked = true;
  }
  expect(unnamed.map((input) => input.checked)).toEqual([true, true, true]);
  unnamed[1].dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  expect(unnamed.map((input) => input.checked)).toEqual([true, true, true]);

  // Checking an unnamed radio does not search the document for a group.
  const querySelectorAll = document.querySelectorAll.bind(document);
  let documentQueries = 0;
  document.querySelectorAll = ((selectors: string) => {
    documentQueries++;
    return querySelectorAll(selectors);
  }) as typeof document.querySelectorAll;
  unnamed[0].checked = false;
  unnamed[0].checked = true;
  expect(documentQueries).toBe(0);

  // A named group spans one tree: a detached radio or one in a shadow root
  // does not uncheck connected radios with the same name.
  const connected = radio("pick");
  document.body.append(connected);
  connected.checked = true;
  const detachedHost = document.createElement("div");
  const detached = [radio("pick"), radio("pick")];
  detachedHost.append(...detached);
  detached[0].checked = true;
  expect(connected.checked).toBe(true);
  detached[1].checked = true;
  expect(detached[0].checked).toBe(false);
  expect(connected.checked).toBe(true);
  const lone = radio("pick");
  lone.checked = true;
  expect(connected.checked).toBe(true);

  const shadowHost = document.createElement("div");
  document.body.append(shadowHost);
  const shadowRoot = shadowHost.attachShadow({ mode: "open" });
  const shadowed = [radio("pick"), radio("pick")];
  shadowRoot.append(...shadowed);
  shadowed[0].checked = true;
  expect(connected.checked).toBe(true);
  shadowed[1].checked = true;
  expect(shadowed[0].checked).toBe(false);
  expect(connected.checked).toBe(true);

  const sibling = radio("pick");
  document.body.append(sibling);
  sibling.checked = true;
  expect(connected.checked).toBe(false);
  expect(shadowed[1].checked).toBe(true);
});

it("checks a required radio group within its own tree and form owner", () => {
  const window = new Window();
  const document = window.document;
  const radio = (name: string, { checked = false, required = false } = {}) => {
    const input = document.createElement("input") as HTMLInputElement;
    input.type = "radio";
    input.name = name;
    input.checked = checked;
    input.required = required;
    return input;
  };

  // A detached radio is its own group's tree, not the document's.
  const required = radio("g", { required: true });
  const checked = radio("g", { checked: true });
  document.body.append(required, checked);
  expect(required.validity?.valueMissing).toBe(false);
  checked.remove();
  expect(required.validity?.valueMissing).toBe(true);
  expect(required.matches(":invalid")).toBe(true);
  const lone = radio("g", { required: true });
  expect(lone.validity?.valueMissing).toBe(true);

  // A disconnected subtree, and a shadow root, each hold their own group.
  const container = document.createElement("div");
  container.append(lone);
  container.append(radio("g", { checked: true }));
  expect(lone.validity?.valueMissing).toBe(false);
  const host = document.createElement("div");
  document.body.append(host);
  const shadowRoot = host.attachShadow({ mode: "open" });
  const shadowed = radio("g", { required: true });
  shadowRoot.append(shadowed);
  expect(shadowed.matches(":invalid")).toBe(true);
  shadowRoot.append(radio("g", { checked: true }));
  expect(shadowed.matches(":valid")).toBe(true);
  expect(required.validity?.valueMissing).toBe(true);

  // A form splits the group; an unnamed radio is never in a required group (Chromium).
  const form = document.createElement("form");
  const inForm = radio("g", { required: true });
  form.append(inForm);
  document.body.append(form, radio("g", { checked: true }));
  expect(required.validity?.valueMissing).toBe(false);
  expect(inForm.validity?.valueMissing).toBe(true);
  const unnamed = radio("", { required: true });
  document.body.append(unnamed);
  expect(unnamed.validity?.valueMissing).toBe(false);
  expect(unnamed.matches(":valid")).toBe(true);
});

it("unchecks the group's other radios when a checked radio joins it by insertion", () => {
  const { document } = new Window();
  const radio = (checked: boolean, name = "g") => {
    const input = document.createElement("input") as HTMLInputElement;
    input.type = "radio";
    input.name = name;
    input.checked = checked;
    return input;
  };

  // Becoming connected joins the document's group.
  const connected = radio(true);
  document.body.append(connected);
  const moving = radio(true);
  const holder = document.createElement("div");
  holder.append(moving);
  expect(connected.checked).toBe(true);
  document.body.appendChild(holder);
  expect(connected.checked).toBe(false);
  expect(moving.checked).toBe(true);

  // A disconnected tree without a form owner keeps both checked; a form owner doesn't.
  const container = document.createElement("div");
  const [first, second] = [radio(true), radio(true)];
  container.append(first, second);
  expect([first.checked, second.checked]).toEqual([true, true]);
  const form = document.createElement("form");
  const owned = radio(true);
  form.appendChild(owned);
  form.insertBefore(radio(true), null);
  expect(owned.checked).toBe(false);
  // An unnamed radio is in no group.
  const unnamed = radio(true, "");
  form.append(unnamed, radio(true, ""));
  expect(unnamed.checked).toBe(true);

  // Of several inserted together, the last checked one in tree order stays checked.
  const fragment = document.createDocumentFragment();
  const [a, b] = [radio(true, "f"), radio(true, "f")];
  fragment.append(a, b);
  form.appendChild(fragment);
  expect([a.checked, b.checked]).toEqual([false, true]);
  const [c, d] = [radio(true, "f"), radio(true, "f")];
  form.append(c, d);
  expect([b.checked, c.checked, d.checked]).toEqual([false, false, true]);
  form.innerHTML = '<input type="radio" name="h" checked><input type="radio" name="h" checked>';
  expect([...form.children].map((input) => (input as HTMLInputElement).checked)).toEqual([
    false,
    true
  ]);
  form.insertAdjacentHTML("beforeend", '<input type="radio" name="h" checked>');
  expect([...form.children].map((input) => (input as HTMLInputElement).checked)).toEqual([
    false,
    false,
    true
  ]);
  container.innerHTML =
    '<input type="radio" name="h" checked><input type="radio" name="h" checked>';
  expect([...container.children].map((input) => (input as HTMLInputElement).checked)).toEqual([
    true,
    true
  ]);
});

it("unchecks the group when a checked radio joins inside an element that took its init in the append", () => {
  for (const observed of [false, true]) {
    const window = new Window("<form id='f'><input type='radio' name='g' checked id='a'></form>");
    const { document } = window;
    const observer = new window.MutationObserver(() => {});
    if (observed) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
    // As React builds it: the row's children first, then its own attributes.
    const row = document.createElement("div");
    const input = document.createElement("input") as HTMLInputElement;
    input.setAttribute("type", "radio");
    input.setAttribute("name", "g");
    input.setAttribute("checked", "");
    row.appendChild(input);
    row.setAttribute("class", "row");
    document.getElementById("f")!.appendChild(row);

    expect([(document.getElementById("a") as HTMLInputElement).checked, input.checked]).toEqual([
      false,
      true
    ]);
    observer.disconnect();
  }
});

it("selects only radios through RadioNodeList.value", () => {
  const { document } = new Window();
  const form = document.createElement("form");
  form.innerHTML =
    '<textarea name="choice">a</textarea><input type="radio" name="choice" value="a">';
  const choices = form.elements!.namedItem("choice") as RadioNodeList<HTMLInputElement>;
  const textarea = form.querySelector("textarea")!;
  const radio = form.querySelector("input") as HTMLInputElement;
  expect(choices.value).toBe("");
  choices.value = "a";
  expect(radio.checked).toBe(true);
  expect(Object.hasOwn(textarea, "checked")).toBe(false);
  expect(choices.value).toBe("a");
});

it("exposes form control members only on the interfaces that have them", () => {
  const window = new Window(
    '<label for="c">C</label><input id="c" type="checkbox">' +
      "<select><option>a</option><option selected>b</option></select><div checked></div>"
  );
  const { document } = window;
  window.customElements.define("x-plain", class extends window.HTMLElement {});
  const controlOnly = [
    "checkValidity",
    "checked",
    "form",
    "indeterminate",
    "labels",
    "name",
    "select",
    "selectionStart",
    "type",
    "validity",
    "value"
  ];

  for (const tagName of ["span", "div", "x-plain", "label", "dialog"]) {
    const element = document.createElement(tagName);
    expect(controlOnly.filter((name) => name in element)).toEqual(
      tagName === "label" ? ["form"] : []
    );
  }

  const label = document.querySelector("label") as HTMLElement;
  expect(label.control).toBe(document.getElementById("c"));
  expect(label.htmlFor).toBe("c");
  expect(document.createElement("textarea").type).toBe("textarea");
  expect(document.createElement("button").willValidate).toBe(true);
  expect(document.createElement("fieldset").validity).toBeInstanceOf(window.ValidityState);
  for (const [tagName, name] of [
    ["a", "name"],
    ["details", "name"],
    ["embed", "name"],
    ["img", "name"],
    ["meta", "name"],
    ["li", "type"],
    ["ul", "type"],
    ["param", "value"],
    ["select", "autocomplete"],
    ["script", "htmlFor"],
    ["body", "text"]
  ] as const) {
    const element = document.createElement(tagName) as unknown as Record<string, string>;
    const attribute = name === "htmlFor" ? "for" : name.toLowerCase();
    element[name] = "x";
    expect((element as unknown as Element).getAttribute(attribute)).toBe("x");
    expect(element[name]).toBe("x");
  }

  expect([...document.querySelectorAll(":checked")].map((element) => element.localName)).toEqual([
    "option"
  ]);
});

it("supports basic form element properties", () => {
  const window = new Window(
    "<label for='name'>Name</label><input id='name' value='Ada'><input id='agree' checked>"
  );
  const name = window.document.getElementById("name") as HTMLInputElement;
  const agree = window.document.getElementById("agree") as HTMLInputElement;
  const button = window.document.createElement("button") as HTMLButtonElement;
  const span = window.document.createElement("span");
  const label = window.document.querySelector("label") as HTMLElement;

  expect(name.type).toBe("text");
  name.type = "email";
  name.accept = "application/pdf";
  name.name = "contact";
  name.placeholder = "name@example.com";
  expect(name.value).toBe("Ada");
  name.value = "Grace";
  name.required = true;
  name.readOnly = true;
  expect(name.getAttribute("type")).toBe("email");
  expect(name.getAttribute("accept")).toBe("application/pdf");
  expect(name.getAttribute("name")).toBe("contact");
  expect(name.getAttribute("placeholder")).toBe("name@example.com");
  expect(name.value).toBe("Grace");
  expect(name.defaultValue).toBe("Ada");
  expect(name.hasAttribute("required")).toBe(true);
  expect(name.hasAttribute("readonly")).toBe(true);
  expect(label.htmlFor).toBe("name");
  expect(label.control).toBe(name);
  expect([...(name.labels ?? [])]).toEqual([label]);
  expect(window.document.getElementsByTagName("input").length).toBe(2);
  expect(name).toBeInstanceOf(window.HTMLInputElement);
  expect(button).toBeInstanceOf(window.HTMLButtonElement);
  expect("required" in name).toBe(true);
  expect("required" in button).toBe(false);
  expect("disabled" in button).toBe(true);
  expect("disabled" in span).toBe(false);
  expect(
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set
  ).toBeTypeOf("function");
  expect(
    Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set
  ).toBeTypeOf("function");

  expect(agree.checked).toBe(true);
  agree.type = "checkbox";
  expect(agree.value).toBe("on");
  agree.value = "custom";
  expect(agree.value).toBe("custom");
  agree.checked = false;
  expect(agree.checked).toBe(false);
  expect(agree.defaultChecked).toBe(true);
  agree.checked = true;
  expect(agree.checked).toBe(true);

  expect(button.disabled).toBe(false);
  button.disabled = true;
  expect(button.hasAttribute("disabled")).toBe(true);
  button.disabled = false;
  expect(button.hasAttribute("disabled")).toBe(false);
});

it("supports event handler attributes and common form control reflection", () => {
  const window = new Window({ settings: { enableJavaScriptEvaluation: true } });
  const form = window.document.createElement("form") as HTMLFormElement;
  const input = window.document.createElement("input") as HTMLInputElement;

  form.target = "_blank";
  form.encoding = "multipart/form-data";
  form.enctype = "multipart/form-data";
  form.acceptCharset = "utf-8";
  form.autocomplete = "off";
  form.method = "post";
  form.noValidate = true;
  form.action = "/submit";

  expect(form.target).toBe("_blank");
  expect(form.encoding).toBe("multipart/form-data");
  expect(form.enctype).toBe("multipart/form-data");
  expect(form.acceptCharset).toBe("utf-8");
  expect(form.autocomplete).toBe("off");
  expect(form.method).toBe("post");
  expect(form.noValidate).toBe(true);
  expect(form.getAttribute("novalidate")).toBe("");
  expect(form.action).toBe("");

  window[HAPPY_DOM_API].setURL("https://example.test/base/");
  expect(form.action).toBe("https://example.test/submit");

  const inputHandlers = input as unknown as {
    onchange: ((event: Event) => unknown) | null;
    oninput: ((event: Event) => unknown) | null;
  };

  input.setAttribute("oninput", "window.seenInput = event.type");
  expect(inputHandlers.oninput).toBeTypeOf("function");
  input.dispatchEvent(new window.Event("input"));
  expect((window as unknown as { seenInput: string }).seenInput).toBe("input");

  inputHandlers.onchange = () => {
    (window as unknown as { changed: boolean }).changed = true;
  };
  input.dispatchEvent(new window.Event("change"));
  expect(input.getAttribute("onchange")).toBeNull();
  expect((window as unknown as { changed: boolean }).changed).toBe(true);
});

it("exposes form control APIs on dedicated prototypes", () => {
  const window = new Window();
  const expectedPrototypeMembers = new Map<object, string[]>([
    [
      window.HTMLButtonElement.prototype,
      [
        "checkValidity",
        "form",
        "formAction",
        "formEnctype",
        "formMethod",
        "formNoValidate",
        "formTarget",
        "labels",
        "name",
        "popoverTargetAction",
        "popoverTargetElement",
        "reportValidity",
        "setCustomValidity",
        "tabIndex",
        "validationMessage",
        "validity"
      ]
    ],
    [
      window.HTMLFieldSetElement.prototype,
      [
        "checkValidity",
        "form",
        "name",
        "reportValidity",
        "setCustomValidity",
        "validationMessage",
        "willValidate"
      ]
    ],
    [
      window.HTMLFormElement.prototype,
      [
        "autocomplete",
        "checkValidity",
        "elements",
        "name",
        "onformdata",
        "onreset",
        "onsubmit",
        "reportValidity",
        "requestSubmit",
        "reset",
        "submit"
      ]
    ],
    [
      window.HTMLInputElement.prototype,
      [
        "autocomplete",
        "autofocus",
        "checkValidity",
        "defaultChecked",
        "defaultValue",
        "form",
        "formAction",
        "formEnctype",
        "formMethod",
        "formNoValidate",
        "formTarget",
        "indeterminate",
        "inputMode",
        "labels",
        "max",
        "maxLength",
        "min",
        "minLength",
        "name",
        "oninput",
        "oninvalid",
        "onselectionchange",
        "placeholder",
        "popoverTargetAction",
        "popoverTargetElement",
        "readOnly",
        "reportValidity",
        "select",
        "selectionDirection",
        "selectionEnd",
        "selectionStart",
        "setCustomValidity",
        "setRangeText",
        "setSelectionRange",
        "stepDown",
        "stepUp",
        "tabIndex",
        "validationMessage",
        "validity",
        "valueAsDate",
        "valueAsNumber",
        "willValidate"
      ]
    ],
    [
      window.HTMLObjectElement.prototype,
      [
        "checkValidity",
        "form",
        "name",
        "reportValidity",
        "setCustomValidity",
        "tabIndex",
        "validationMessage",
        "validity",
        "willValidate"
      ]
    ],
    [window.HTMLOptionElement.prototype, ["form", "index", "selected", "text", "value"]],
    [
      window.HTMLOutputElement.prototype,
      [
        "checkValidity",
        "form",
        "htmlFor",
        "labels",
        "name",
        "reportValidity",
        "setCustomValidity",
        "validationMessage",
        "validity",
        "willValidate"
      ]
    ],
    [
      window.HTMLSelectElement.prototype,
      [
        "autofocus",
        "checkValidity",
        "form",
        "labels",
        "multiple",
        "name",
        "onchange",
        "oninput",
        "options",
        "reportValidity",
        "selectedIndex",
        "selectedOptions",
        "setCustomValidity",
        "tabIndex",
        "type",
        "validationMessage",
        "validity",
        "willValidate"
      ]
    ],
    [
      window.HTMLTextAreaElement.prototype,
      [
        "autocomplete",
        "autofocus",
        "checkValidity",
        "defaultValue",
        "form",
        "inputMode",
        "labels",
        "maxLength",
        "minLength",
        "name",
        "oninput",
        "onselectionchange",
        "placeholder",
        "readOnly",
        "reportValidity",
        "select",
        "selectionDirection",
        "selectionEnd",
        "selectionStart",
        "setCustomValidity",
        "setRangeText",
        "setSelectionRange",
        "tabIndex",
        "textLength",
        "validationMessage",
        "validity",
        "value"
      ]
    ]
  ]);

  for (const [prototype, names] of expectedPrototypeMembers) {
    expect(Object.getOwnPropertyNames(prototype)).toEqual(expect.arrayContaining(names));
  }
});

it("supports form control selection and sanitized values", () => {
  const window = new Window();
  const input = window.document.createElement("input") as HTMLInputElement;
  const textarea = window.document.createElement("textarea") as HTMLTextAreaElement;

  input.setAttribute("value", "VALUE");
  // Like Chromium, the selection starts at 0 until script sets the value.
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe(0);
  input.selectionStart = 2;
  input.selectionEnd = 20;
  expect(input.selectionStart).toBe(2);
  expect(input.selectionEnd).toBe(5);
  input.value = "\nNew\rValue\n";
  expect(input.value).toBe("NewValue");
  expect(input.selectionStart).toBe(8);
  expect(input.selectionDirection).toBe(NONE);
  input.type = "invalid";
  expect(input.type).toBe("text");
  expect(input.getAttribute("type")).toBe("invalid");
  input.type = "image";
  input.height = 50;
  input.width = 60;
  expect(input.height).toBe(50);
  expect(input.width).toBe(60);
  expect(input.getAttribute("height")).toBe("50");
  expect(input.getAttribute("width")).toBe("60");
  const detachedCheckboxCloneSource = window.document.createElement("input") as HTMLInputElement;
  detachedCheckboxCloneSource.type = "checkbox";
  const detachedCheckboxClone = detachedCheckboxCloneSource.cloneNode() as HTMLInputElement;
  expect(detachedCheckboxClone.type).toBe("checkbox");
  expect(detachedCheckboxClone.value).toBe("on");

  input.type = "email";
  input.multiple = true;
  input.value = "  a@example.test , b@example.test  ";
  expect(input.value).toBe("a@example.test,b@example.test");
  input.type = "color";
  input.value = "bad";
  expect(input.value).toBe("#000000");
  input.type = "range";
  input.min = "20";
  input.max = "60";
  input.value = "bad";
  expect(input.value).toBe("40");
  input.type = "number";
  input.min = "";
  input.max = "";
  input.step = "";
  input.value = "NaN";
  expect(input.value).toBe("");
  input.stepUp();
  expect(input.value).toBe("1");
  input.step = "2";
  input.stepUp(3);
  expect(input.value).toBe("6");
  input.min = "1";
  input.value = "10";
  input.stepUp();
  expect(input.value).toBe("11");
  input.max = "12";
  input.stepUp(10);
  expect(input.value).toBe("11");
  input.stepDown();
  expect(input.value).toBe("9");
  input.type = "date";
  input.value = "2020-02-31";
  expect(input.value).toBe("");
  input.value = "2020-02-29";
  expect(input.value).toBe("2020-02-29");
  input.type = "datetime-local";
  input.value = "2020-01-01 00:00:00.100";
  expect(input.value).toBe("2020-01-01T00:00:00.1");
  input.type = "month";
  input.min = "2020-02";
  // A value below min stays; it is a range underflow, not sanitized away.
  input.value = "2020-01";
  expect(input.value).toBe("2020-01");
  expect(input.validity?.rangeUnderflow).toBe(true);
  input.value = "2020-13";
  expect(input.value).toBe("");
  input.type = "time";
  // A valid time string is kept as written, as in Chromium.
  input.value = "00:00:09.000";
  expect(input.value).toBe("00:00:09.000");
  input.type = "week";
  input.min = "";
  input.max = "";
  input.value = "2021-W53";
  expect(input.value).toBe("");
  input.value = "2020-W53";
  expect(input.value).toBe("2020-W53");
  input.type = "checkbox";
  input.value = "checked-value";
  expect(input.getAttribute("value")).toBe("checked-value");
  let detachedInputEvents = 0;
  input.addEventListener("input", () => {
    detachedInputEvents++;
  });
  input.checked = false;
  input.indeterminate = true;
  input.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  expect(input.checked).toBe(true);
  expect(input.indeterminate).toBe(false);
  expect(detachedInputEvents).toBe(0);

  const firstRadio = window.document.createElement("input") as HTMLInputElement;
  const secondRadio = window.document.createElement("input") as HTMLInputElement;
  firstRadio.type = "radio";
  secondRadio.type = "radio";
  firstRadio.name = "choice";
  secondRadio.name = "choice";
  window.document.body.append(firstRadio, secondRadio);
  firstRadio.checked = true;
  secondRadio.checked = true;
  expect(firstRadio.checked).toBe(false);
  expect(secondRadio.checked).toBe(true);

  const datalist = window.document.createElement("datalist");
  datalist.id = "choices";
  window.document.body.appendChild(datalist);
  input.setAttribute("list", "choices");
  expect(input.list).toBe(datalist);

  textarea.textContent = "Hello";
  // Chromium 158 keeps a new textarea's caret at 0 when its text content is set.
  expect(textarea.selectionStart).toBe(0);
  textarea.value = "Hello world";
  expect((textarea as HTMLTextAreaElement & { textLength: number }).textLength).toBe(11);
  textarea.setSelectionRange(1, 4, "forward");
  expect(textarea.selectionStart).toBe(1);
  expect(textarea.selectionEnd).toBe(4);
  expect(textarea.selectionDirection).toBe("forward");
  textarea.select();
  expect(textarea.selectionStart).toBe(0);
  expect(textarea.selectionEnd).toBe(11);
});

it("keeps a textarea's selection when its children change, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const textarea = (dirty: boolean, start = 2, end = 3) => {
    const element = document.createElement("textarea") as HTMLTextAreaElement;
    document.body.append(element);
    element.textContent = "abcdef";
    if (dirty) {
      element.value = "abcdef";
    }
    element.setSelectionRange(start, end, "backward");
    return element;
  };
  const text = (element: HTMLTextAreaElement) =>
    element.firstChild as unknown as { data: string; appendData(data: string): void };
  const selection = (element: HTMLTextAreaElement) => [
    element.value,
    element.selectionStart,
    element.selectionEnd,
    element.selectionDirection
  ];
  // A dirty value doesn't follow the children, so the selection stays (React sets
  // defaultValue on every update of a controlled textarea).
  const edits: ((element: HTMLTextAreaElement) => void)[] = [
    (element) => (element.defaultValue = "abcdefgh"),
    (element) => (element.textContent = ""),
    (element) => (text(element).data = "a"),
    (element) => text(element).appendData("gh")
  ];
  for (const edit of edits) {
    const element = textarea(true);
    edit(element);
    expect(selection(element)).toEqual(["abcdef", 2, 3, "backward"]);
  }
  // A clean value clamps the selection and resets its direction; replacing every child
  // collapses it at 0, unless a lone Text child already holds the text.
  let element = textarea(false);
  text(element).data = "abcdefgh";
  expect(selection(element)).toEqual(["abcdefgh", 2, 3, NONE]);
  text(element).data = "a";
  expect(selection(element)).toEqual(["a", 1, 1, NONE]);
  text(element).data = "abcdef";
  expect(selection(element)).toEqual(["abcdef", 1, 1, NONE]);
  element = textarea(false, 6, 6);
  element.append("gh");
  expect(selection(element)).toEqual(["abcdefgh", 6, 6, NONE]);
  element = textarea(false);
  element.defaultValue = "abcdef";
  expect(selection(element)).toEqual(["abcdef", 2, 3, "backward"]);
  element.textContent = "abcdefgh";
  expect(selection(element)).toEqual(["abcdefgh", 0, 0, NONE]);
  element.textContent = null as unknown as string;
  expect(element.value).toBe("");
  // A form reset clamps the selection to the default value.
  const form = document.createElement("form");
  document.body.append(form);
  element = textarea(true, 6, 6);
  form.append(element);
  element.defaultValue = "ab";
  form.reset();
  expect(selection(element)).toEqual(["ab", 2, 2, NONE]);
  text(element).appendData("cdef");
  expect(selection(element)).toEqual(["abcdef", 2, 2, NONE]);
});

it("runs a clean textarea's children changed steps for every child mutation, as Chromium does", async () => {
  // Expected values from Chromium 158.0.8127.88 (NONE: "forward" off macOS). Each step that changes the value clamps the selection to it and resets
  // the direction; a replacement clamps to the value between its removal and insertion.
  type Case = [string, string[], number, number, (textarea: HTMLTextAreaElement) => void];
  const cases = (document: Window["document"]): [...Case, [number, number, string, string]][] => [
    [
      "appendChild",
      ["hello world"],
      3,
      6,
      (t) => t.appendChild(document.createTextNode("XY")),
      [3, 6, NONE, "hello worldXY"]
    ],
    [
      "empty Text",
      ["hello world"],
      3,
      6,
      (t) => t.appendChild(document.createTextNode("")),
      [3, 6, "backward", "hello world"]
    ],
    [
      "comment",
      ["hello world"],
      3,
      6,
      (t) => t.appendChild(document.createComment("c")),
      [3, 6, "backward", "hello world"]
    ],
    [
      "removeChild",
      ["hello", " world"],
      4,
      9,
      (t) => t.removeChild(t.lastChild!),
      [4, 5, NONE, "hello"]
    ],
    ["remove only", ["hello world"], 3, 6, (t) => t.firstChild!.remove(), [0, 0, NONE, ""]],
    [
      "moved out",
      ["hello", " world"],
      4,
      9,
      (t) => document.body.appendChild(t.lastChild!),
      [4, 5, NONE, "hello"]
    ],
    [
      "moveBefore out",
      ["ab", "cd"],
      3,
      4,
      (t) => document.body.moveBefore(t.lastChild!, null),
      [2, 2, NONE, "ab"]
    ],
    [
      "append() out",
      ["ab", "cd"],
      3,
      4,
      (t) => document.body.append(t.lastChild!, "x"),
      [2, 2, NONE, "ab"]
    ],
    [
      "reordered",
      ["ab", "cd"],
      3,
      4,
      (t) => t.insertBefore(t.lastChild!, t.firstChild),
      [2, 2, NONE, "cdab"]
    ],
    [
      "replaceChildren",
      ["hello world"],
      3,
      6,
      (t) => t.replaceChildren("hello world!!"),
      [0, 0, NONE, "hello world!!"]
    ],
    [
      "replaceChildren own",
      ["ab", "cd"],
      1,
      2,
      (t) => t.replaceChildren(t.lastChild!),
      [0, 0, NONE, "cd"]
    ],
    [
      "innerHTML same",
      ["hello world"],
      3,
      6,
      (t) => (t.innerHTML = "hello world"),
      [0, 0, NONE, "hello world"]
    ],
    [
      "innerHTML",
      ["hello", " world"],
      3,
      6,
      (t) => (t.innerHTML = "hello world!!"),
      [0, 0, NONE, "hello world!!"]
    ],
    [
      "replaceChild",
      ["hello", " world"],
      8,
      10,
      (t) => t.replaceChild(document.createTextNode("xy"), t.firstChild!),
      [6, 6, NONE, "xy world"]
    ],
    [
      "replaceWith",
      ["hello world"],
      3,
      9,
      (t) => t.firstChild!.replaceWith("hey"),
      [0, 0, NONE, "hey"]
    ],
    [
      "nodeValue",
      ["hello world"],
      3,
      9,
      (t) => (t.firstChild!.nodeValue = "hey"),
      [3, 3, NONE, "hey"]
    ],
    [
      "nodeValue same length",
      ["hello world"],
      3,
      9,
      (t) => (t.firstChild!.nodeValue = "HELLO WORLD"),
      [3, 9, NONE, "HELLO WORLD"]
    ],
    [
      "data unchanged",
      ["hello world"],
      3,
      9,
      (t) => ((t.firstChild as Text).data = "hello world"),
      [3, 9, "backward", "hello world"]
    ],
    [
      "Text textContent",
      ["hello world"],
      3,
      9,
      (t) => (t.firstChild!.textContent = "hey"),
      [3, 3, NONE, "hey"]
    ],
    ["normalize", ["hello", " world"], 3, 9, (t) => t.normalize(), [3, 9, NONE, "hello world"]],
    [
      "ancestor normalize",
      ["hello", " world"],
      3,
      9,
      () => document.body.normalize(),
      [3, 9, NONE, "hello world"]
    ],
    [
      "replaceChild self",
      ["abc", "de"],
      1,
      5,
      (t) => t.replaceChild(t.lastChild!, t.lastChild!),
      [1, 3, NONE, "abcde"]
    ],
    [
      "splitText",
      ["hello world"],
      3,
      9,
      (t) => (t.firstChild as Text).splitText(5),
      [3, 5, NONE, "hello world"]
    ],
    [
      "insertAdjacentHTML",
      ["hello world"],
      3,
      6,
      (t) => t.insertAdjacentHTML("beforeend", "zz"),
      [3, 6, NONE, "hello worldzz"]
    ],
    [
      "outerHTML",
      ["hello world"],
      3,
      6,
      (t) => {
        const span = document.createElement("span");
        t.appendChild(span);
        span.outerHTML = "zz";
      },
      [3, 6, NONE, "hello worldzz"]
    ],
    [
      "Range.insertNode",
      ["hello world"],
      3,
      9,
      (t) => {
        const range = document.createRange();
        range.setStart(t.firstChild!, 2);
        range.insertNode(document.createTextNode("QQ"));
      },
      [2, 2, NONE, "heQQllo world"]
    ],
    [
      "Range.deleteContents",
      ["hello world"],
      3,
      9,
      (t) => {
        const range = document.createRange();
        range.setStart(t.firstChild!, 1);
        range.setEnd(t.firstChild!, 8);
        range.deleteContents();
      },
      [3, 4, NONE, "hrld"]
    ]
  ];
  for (const observed of [false, true]) {
    const window = new Window();
    const { document } = window;
    if (observed) {
      new window.MutationObserver(() => {}).observe(document, { childList: true, subtree: true });
    }
    for (const [name, parts, start, end, edit, expected] of cases(document)) {
      const textarea = document.createElement("textarea") as HTMLTextAreaElement;
      document.body.append(textarea);
      for (const part of parts) {
        textarea.appendChild(document.createTextNode(part));
      }
      textarea.setSelectionRange(start, end, "backward");
      edit(textarea);
      const actual = [
        textarea.selectionStart,
        textarea.selectionEnd,
        textarea.selectionDirection,
        textarea.value
      ];
      expect([name, observed, ...actual]).toEqual([name, observed, ...expected]);
      textarea.remove();
    }
    // A lone Text child that already holds the text stays, so the selection does, unless
    // the document has mutation observers.
    const textarea = document.createElement("textarea") as HTMLTextAreaElement;
    document.body.append(textarea);
    textarea.textContent = "abcdef";
    textarea.setSelectionRange(2, 3, "backward");
    textarea.textContent = "abcdef";
    expect([textarea.selectionStart, textarea.selectionEnd, textarea.selectionDirection]).toEqual(
      observed ? [0, 0, NONE] : [2, 3, "backward"]
    );
    // Chromium fires selectionchange when a step moved the selection or its direction.
    let events = 0;
    textarea.addEventListener("selectionchange", () => events++);
    textarea.setSelectionRange(2, 3, "backward");
    await new Promise((resolve) => setTimeout(resolve, 0));
    events = 0;
    textarea.appendChild(document.createComment("c"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toBe(0);
    textarea.append("gh");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toBe(1);
    window.close();
  }
});

it("fires no select or selectionchange between a directionless and a forward selection off macOS", async () => {
  // Chromium 158 on Linux: setSelectionRange(0, 2) then (0, 2, "forward") fires nothing.
  const window = new Window();
  const document = window.document;
  const input = document.createElement("input") as HTMLInputElement;
  input.value = "abcd";
  document.body.append(input);
  let events = 0;
  input.addEventListener("select", () => events++);
  input.addEventListener("selectionchange", () => events++);
  input.setSelectionRange(0, 2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(input.selectionDirection).toBe(NONE);
  events = 0;
  input.setSelectionRange(0, 2, "forward");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(input.selectionDirection).toBe("forward");
  // On macOS "none" and "forward" differ, so the change is a real one there.
  if (NONE === "forward") expect(events).toBe(0);
  window.close();
});

it("keeps a range input valid: its value is clamped and step-snapped, as in Chromium", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<form id=f><input id=a type=range min=0 max=10 value=50>" +
    "<input id=b type=range min=0 max=10 step=3 value=4>" +
    "<input id=c type=range min=5 max=1 value=3><input id=d type=range value=-5>" +
    "<input id=e type=range min=0 max=10 value=abc><input id=g type=range></form>";
  const input = (id: string) => document.getElementById(id) as HTMLInputElement;
  expect(["a", "b", "c", "d", "e"].map((id) => input(id).value)).toEqual([
    "10",
    "3",
    "5",
    "0",
    "5"
  ]);
  input("g").value = "500";
  input("g").min = "-3";
  for (const id of ["a", "b", "c", "d", "e", "g"]) {
    const { validity } = input(id);
    expect([validity?.valid, validity?.rangeOverflow, validity?.stepMismatch]).toEqual([
      true,
      false,
      false
    ]);
  }
  const form = document.getElementById("f") as HTMLFormElement;
  expect(form.checkValidity()).toBe(true);
  expect(document.querySelectorAll(":invalid, :out-of-range")).toHaveLength(0);
  expect(document.querySelectorAll(":in-range")).toHaveLength(6);
});

it("keeps an input's value and selection across a type change between text types", () => {
  const window = new Window();
  const input = window.document.createElement("input") as HTMLInputElement;
  input.type = "password";
  input.value = "123456";
  input.setSelectionRange(1, 4);
  input.type = "text";
  expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["123456", 1, 4]);
  // A hidden input's value attribute becomes a text input's value, sanitized.
  const hidden = window.document.createElement("input") as HTMLInputElement;
  hidden.type = "hidden";
  hidden.value = " a\rb ";
  hidden.type = "text";
  expect(hidden.value).toBe(" ab ");
});

it("fires select once per change on a later task and starts the selection at 0, as Chromium does", async () => {
  const window = new Window('<input id="i" value="foobar">');
  const input = window.document.getElementById("i") as HTMLInputElement;
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 0]);
  const events: Array<[boolean, boolean, boolean]> = [];
  input.addEventListener("select", (event) =>
    events.push([event.isTrusted, event.bubbles, event.cancelable])
  );
  const task = () => new Promise((resolve) => setTimeout(resolve, 0));

  input.select();
  expect(events).toEqual([]);
  await task();
  expect(events).toEqual([[true, true, false]]);
  // The same selection again fires nothing; two changes fire once.
  input.select();
  await task();
  expect(events).toHaveLength(1);
  input.setSelectionRange(1, 2);
  input.selectionEnd = 3;
  await task();
  expect(events).toHaveLength(2);

  // Selecting an empty control that was never selected fires no select,
  // only the selectionchange of its first selection (Chromium 158).
  const empty = window.document.createElement("input");
  window.document.body.append(empty);
  const emptyEvents: string[] = [];
  empty.addEventListener("select", () => emptyEvents.push("select"));
  empty.addEventListener("selectionchange", () => emptyEvents.push("selectionchange"));
  empty.select();
  await task();
  empty.setSelectionRange(0, 0);
  await task();
  expect(emptyEvents).toEqual(["selectionchange"]);
});

it("fires selectionchange at text controls whose selection changes, as Chromium does", async () => {
  const window = new Window('<input id="i" value="hello"><textarea id="t">abc</textarea>');
  const { document } = window;
  const input = document.getElementById("i") as HTMLInputElement;
  const textarea = document.getElementById("t") as HTMLTextAreaElement;
  const log: string[] = [];
  input.addEventListener("selectionchange", (event) =>
    log.push(`input ${event.bubbles} ${event.cancelable}`)
  );
  textarea.addEventListener("selectionchange", () => log.push("textarea"));
  document.addEventListener("selectionchange", (event) =>
    log.push(`document ${(event.target as Element).id}`)
  );
  const task = () => new Promise((resolve) => setTimeout(resolve, 0));
  const step = async (change: () => void) => {
    log.length = 0;
    change();
    // On a later task, not synchronously or in a microtask.
    await Promise.resolve();
    expect(log).toEqual([]);
    await task();
    return [...log];
  };

  expect(await step(() => input.setSelectionRange(1, 2))).toEqual([
    "input true false",
    "document i"
  ]);
  expect(await step(() => input.setSelectionRange(1, 2))).toEqual([]);
  // Changes before the event fires share one event.
  expect(
    await step(() => {
      input.setSelectionRange(0, 1);
      input.selectionEnd = 3;
    })
  ).toEqual(["input true false", "document i"]);
  expect(await step(() => input.select())).toHaveLength(2);
  // A new value moves the caret to its end; the same value keeps it.
  input.setSelectionRange(1, 1);
  await task();
  expect(await step(() => (input.value = "hello"))).toEqual([]);
  expect(input.selectionStart).toBe(1);
  expect(await step(() => (input.value = "world"))).toHaveLength(2);
  // setRangeText() fires only when the selection ends up moved, not for
  // the value change in between.
  expect(await step(() => input.setRangeText("W", 0, 1))).toEqual([]);
  expect(await step(() => input.setRangeText("ab", 0, 1, "select"))).toHaveLength(2);
  input.value = "";
  await task();
  expect(await step(() => input.setRangeText("foo"))).toEqual([]);
  expect(await step(() => textarea.setSelectionRange(1, 1))).toEqual(["textarea", "document t"]);
  const detached = document.createElement("input");
  detached.value = "abc";
  let detachedEvents = 0;
  detached.addEventListener("selectionchange", () => detachedEvents++);
  detached.setSelectionRange(1, 2);
  await task();
  expect(detachedEvents).toBe(1);
  // A control in a shadow tree fires it at its document instead, sharing
  // the event with the document's own selection.
  const host = document.createElement("div");
  document.body.append(host);
  const shadowInput = document.createElement("input");
  shadowInput.value = "abc";
  host.attachShadow({ mode: "open" }).append(shadowInput);
  await task();
  let shadowInputEvents = 0;
  shadowInput.addEventListener("selectionchange", () => shadowInputEvents++);
  expect(
    await step(() => {
      shadowInput.setSelectionRange(0, 1);
      document.getSelection()!.collapse(textarea, 0);
    })
  ).toEqual(["document undefined"]);
  expect(shadowInputEvents).toBe(0);
});

it("iterates a select's options and a form's elements, past the indexed accessors", () => {
  const window = new Window();
  const { document } = window;
  const form = document.createElement("form") as HTMLFormElement;
  const select = document.createElement("select") as HTMLSelectElement;
  const input = document.createElement("input");
  form.append(select, input);
  select.length = 300;
  // Chromium 158: [...select] lists the options and [...form] its listed elements.
  const options = [...select];
  expect(options).toHaveLength(300);
  expect(options[299]).toBe(select.item(299));
  expect([...form]).toEqual([select, input]);
  expect(Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, Symbol.iterator)).toEqual(
    expect.objectContaining({ enumerable: false, writable: true, configurable: true })
  );

  // Live like Array's iterator: an option added mid-iteration is visited.
  select.length = 1;
  const seen = [];
  for (const option of select) {
    seen.push(option);
    if (seen.length === 1) {
      select.add(document.createElement("option"));
    }
  }
  expect(seen).toHaveLength(2);
});

it("supports select option value and selected collections", () => {
  const window = new Window();
  const select = window.document.createElement("select") as HTMLSelectElement;
  const first = window.document.createElement("option");
  const second = window.document.createElement("option");
  const inserted = window.document.createElement("option") as HTMLOptionElement;

  first.value = "first";
  first.text = "First";
  second.text = "Second";
  select.add(first);
  select.add(second);

  expect(select.length).toBe(2);
  expect(first.selected).toBe(true);
  expect(second.selected).toBe(false);
  second.selected = true;
  expect((select.options as unknown as { selectedIndex: number }).selectedIndex).toBe(1);
  expect(select.selectedIndex).toBe(1);
  expect(select.value).toBe("Second");
  expect(select.selectedOptions?.item(0)).toBe(second);

  select.value = "first";
  expect(select.selectedIndex).toBe(0);
  expect(second.selected).toBe(false);
  select.selectedIndex = -1;
  expect(select.value).toBe("");
  expect(select.selectedIndex).toBe(-1);
  select.value = "first";
  // A value no option has deselects them all, as in Chromium 158.
  select.value = "missing";
  expect([select.value, select.selectedIndex, first.selected]).toEqual(["", -1, false]);

  inserted.value = "inserted";
  (select.options as unknown as { add(element: HTMLElement, before?: number): void }).add(
    inserted,
    1
  );
  expect(select.item(1)).toBe(inserted);
  expect(inserted.index).toBe(1);
  (select.options as unknown as { remove(index: number): void }).remove(1);
  expect([...select.options!]).toEqual([first, second]);
  expect(() => select.add(inserted, window.document.createElement("option"))).toThrow(
    window.DOMException
  );

  select.length = 4;
  expect(select.length).toBe(4);
  expect(select.item(3)).toBeInstanceOf(window.HTMLOptionElement);
  select.length = 1;
  expect([...select.options!]).toEqual([first]);
});

it("keeps select.options members when an option is named like one", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    '<select><option id="remove">x</option><option name="add">y</option>' +
    '<option id="selectedIndex">z</option><option name="length">w</option></select>';
  const select = document.querySelector("select") as HTMLSelectElement;

  // Chromium: the members win over the supported names, which namedItem() still finds.
  const options = select.options as unknown as {
    length: number;
    selectedIndex: number;
    add(element: HTMLElement): void;
    remove(index: number): void;
    namedItem(name: string): Element | null;
  };
  expect([options.length, options.selectedIndex]).toEqual([4, 0]);
  expect([typeof options.add, typeof options.remove]).toEqual(["function", "function"]);
  expect(options.namedItem("remove")).toBe(select.firstElementChild);
  expect(select.options).toBe(options);

  options.remove(0);
  options.add(document.createElement("option"));
  options.selectedIndex = 2;
  expect([options.length, select.selectedIndex]).toEqual([4, 2]);
});

it("supports datalist options as a live named collection", () => {
  const window = new Window();
  const datalist = window.document.createElement("datalist") as HTMLDataListElement;
  const first = window.document.createElement("option");
  const second = window.document.createElement("option");
  const third = window.document.createElement("option");

  third.id = "third_id";
  third.setAttribute("name", "third_name");
  datalist.append(first, second, third);

  expect(datalist.options).toBeInstanceOf(window.HTMLCollection);
  expect(datalist.options.length).toBe(3);
  expect(datalist.options.item(0)).toBe(first);
  expect(datalist.options.namedItem("third_id")).toBe(third);
  expect(datalist.options.namedItem("third_name")).toBe(third);
  second.remove();
  expect(datalist.options.length).toBe(2);
  expect(datalist.options.item(1)).toBe(third);
});

it("supports form ownership, select options, and submit/reset events", () => {
  const window = new Window(
    '<form id="profile"><input id="name" name="name" value="Ada"><input id="agree" type="checkbox" checked><textarea id="bio">Hello</textarea><select id="role"><option value="dev">Developer</option><option selected>Manager</option></select><button type="submit">Save</button></form>'
  );
  const form = window.document.getElementById("profile") as HTMLFormElement;
  const name = window.document.getElementById("name") as HTMLElement;
  const agree = window.document.getElementById("agree") as HTMLElement;
  const bio = window.document.getElementById("bio") as HTMLElement;
  const role = window.document.getElementById("role") as HTMLElement;
  const calls: string[] = [];

  form.addEventListener("submit", (event) => {
    calls.push(`${event.type}:${event.bubbles}:${event.cancelable}`);
    // requestSubmit() without a submitter: null, as in Chromium.
    expect((event as unknown as { submitter: unknown }).submitter).toBeNull();
    event.preventDefault();
  });
  form.addEventListener("reset", (event) => {
    calls.push(`${event.type}:${event.bubbles}:${event.cancelable}`);
  });

  expect(name.form).toBe(form);
  expect([...(form.elements ?? [])].map((element) => element.id)).toEqual([
    "name",
    "agree",
    "bio",
    "role",
    ""
  ]);
  const elements = form.elements!;
  expect(elements.namedItem("name")).toBe(name);
  const choiceOne = window.document.createElement("input") as HTMLInputElement;
  const choiceTwo = window.document.createElement("input") as HTMLInputElement;
  choiceOne.type = "radio";
  choiceTwo.type = "radio";
  choiceOne.name = "choice";
  choiceTwo.name = "choice";
  choiceOne.value = "one";
  choiceTwo.value = "two";
  choiceTwo.checked = true;
  form.append(choiceOne, choiceTwo);
  const choices = elements.namedItem("choice") as RadioNodeList<HTMLInputElement>;
  expect(Array.isArray(choices)).toBe(true);
  expect(choices).toBeInstanceOf(RadioNodeList);
  expect(choices).toBeInstanceOf(window.RadioNodeList);
  expect(Object.prototype.toString.call(choices)).toBe("[object RadioNodeList]");
  expect(choices.value).toBe("two");
  choices.value = "one";
  expect(choiceOne.checked).toBe(true);
  expect(choices.item(0)).toBe(choiceOne);
  expect("choice" in elements).toBe(true);
  expect(Object.getOwnPropertyDescriptor(elements, "choice")?.value).toBeInstanceOf(RadioNodeList);
  expect(form.length).toBe(7);
  expect(elements.length).toBe(7);
  expect((form as unknown as Record<string, HTMLInputElement[]>).choice).toHaveLength(2);
  choiceOne.name = "updatedChoice";
  expect((form as unknown as Record<string, HTMLElement>).updatedChoice).toBe(choiceOne);
  expect((form as unknown as Record<string, HTMLElement>).choice).toBe(choiceTwo);
  choiceTwo.remove();
  expect(form.length).toBe(6);
  expect(elements.length).toBe(6);
  expect((form as unknown as Record<string, unknown>).choice).toBeUndefined();
  expect((elements.namedItem("updatedChoice") as HTMLInputElement).value).toBe("one");

  expect(name.defaultValue).toBe("Ada");
  expect(agree.defaultChecked).toBe(true);
  expect(bio.value).toBe("Hello");
  expect(role.value).toBe("Manager");
  expect(role.selectedIndex).toBe(1);
  expect(
    [...(role.options ?? [])].map((option) => [option.value, option.text, option.selected])
  ).toEqual([
    ["dev", "Developer", false],
    ["Manager", "Manager", true]
  ]);

  name.value = "Grace";
  agree.checked = false;
  bio.value = "Updated";
  role.value = "dev";
  form.requestSubmit();
  form.reset();

  expect(calls).toEqual(["submit:true:true", "reset:true:true"]);
  expect(name.value).toBe("Ada");
  expect(agree.checked).toBe(true);
  expect(bio.value).toBe("Hello");
  expect(role.value).toBe("Manager");

  const detached = window.document.createElement("form") as HTMLFormElement;
  detached.innerHTML = '<input id="detached" name="detached" required>';
  expect([...(detached.elements ?? [])].map((element) => element.id)).toEqual(["detached"]);
  expect(detached.reportValidity()).toBe(false);
});

it("installs parsed form named properties before elements is read", () => {
  const window = new Window(
    '<form><input name="field" value="value"><input type="submit" name="button1"></form>'
  );
  const form = window.document.querySelector("form") as HTMLFormElement;
  const field = window.document.querySelector('input[name="field"]') as HTMLInputElement;
  const button = window.document.querySelector('input[name="button1"]') as HTMLInputElement;

  expect((form as unknown as Record<string, HTMLElement>).field).toBe(field);
  expect((form as unknown as Record<string, HTMLElement>).button1).toBe(button);
});

it("installs parsed form named properties without wrapping unnamed controls", () => {
  resetRuntimeStats(true);
  let window: Window;
  let stats: ReturnType<typeof getRuntimeStats>;
  try {
    window = new Window(
      '<form><svg><input name="vector"></svg><input id="query"><button>A</button><button>B</button><button name="action">C</button></form>'
    );
    stats = getRuntimeStats();
  } finally {
    resetRuntimeStats(false);
  }
  const form = window.document.querySelector("form") as unknown as Record<string, unknown>;

  expect(stats.wrappers.byKind.BUTTON).toBeUndefined();
  expect(form.query).toBe(window.document.getElementById("query"));
  expect("vector" in form).toBe(false);
  expect(typeof form.action).toBe("string");

  // Forms share one getter per name, which keeps them out of V8 dictionary mode.
  const other = new Window('<form><input id="query"></form>');
  const otherForm = other.document.querySelector("form") as unknown as Record<string, unknown>;
  expect(Object.getOwnPropertyDescriptor(otherForm, "query")?.get).toBe(
    Object.getOwnPropertyDescriptor(form, "query")?.get
  );
  expect(otherForm.query).toBe(other.document.getElementById("query"));
});

it("installs form named properties when a form is first wrapped", () => {
  resetRuntimeStats(true);
  let window: Window;
  let stats: ReturnType<typeof getRuntimeStats>;
  try {
    window = new Window(
      '<form id="profile"><input name="first"></form><form><input id="second"></form>'
    );
    stats = getRuntimeStats();
  } finally {
    resetRuntimeStats(false);
  }
  const { document } = window;
  const named = (form: unknown) => form as Record<string, unknown>;

  expect(stats.wrappers.byKind.FORM).toBeUndefined();
  expect(named((window as unknown as Record<string, unknown>).profile).first).toBe(
    document.querySelector('[name="first"]')
  );
  const second = document.getElementById("second") as HTMLInputElement;
  expect(named(second.form).second).toBe(second);

  // Forms outside the window's document have named properties too.
  const parsed = new window.DOMParser().parseFromString(
    '<form><input name="field"></form>',
    "text/html"
  );
  expect(named(parsed.querySelector("form")).field).toBe(parsed.querySelector("input"));
  const container = document.createElement("div");
  container.innerHTML = '<form><input name="detached"></form>';
  expect(named(container.querySelector("form")).detached).toBe(container.querySelector("input"));
  // An SVG element named form is not an HTML form.
  container.innerHTML = '<svg><form><input name="vector"></form></svg>';
  expect("vector" in named(container.querySelector("form"))).toBe(false);

  // Inserting HTML installs window names without wrapping the inserted forms.
  resetRuntimeStats(true);
  try {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<form id="inserted"><input name="third"></form>'
    );
    stats = getRuntimeStats();
  } finally {
    resetRuntimeStats(false);
  }
  expect(stats.wrappers.byKind.FORM).toBeUndefined();
  expect(named((window as unknown as Record<string, unknown>).inserted).third).toBe(
    document.querySelector('[name="third"]')
  );
});

it("installs named properties for controls inserted into a wrapped form", () => {
  const window = new Window(
    '<form id="profile"><div id="group"></div></form><form><div id="other"></div></form>'
  );
  const { document } = window;
  const form = document.getElementById("profile") as HTMLFormElement;
  const named = form as unknown as Record<string, unknown>;

  const appended = document.createElement("input");
  appended.name = "appended";
  form.appendChild(appended);
  expect("appended" in form).toBe(true);
  expect(named.appended).toBe(appended);

  form.insertAdjacentHTML("beforeend", '<input name="adjacent">');
  expect("adjacent" in form).toBe(true);
  expect(named.adjacent).toBe(form.querySelector('[name="adjacent"]'));

  const group = document.getElementById("group") as HTMLElement;
  group.innerHTML = '<select name="nested"></select><span></span>';
  expect("nested" in form).toBe(true);
  expect(named.nested).toBe(form.querySelector("select"));

  (group.lastChild as HTMLElement).outerHTML = '<output name="replaced"></output>';
  expect("replaced" in form).toBe(true);
  expect(named.replaced).toBe(form.querySelector("output"));

  const fragment = document.createDocumentFragment();
  fragment.append(document.createElement("textarea"));
  (fragment.firstChild as HTMLElement).id = "fromFragment";
  form.insertBefore(fragment, appended);
  expect("fromFragment" in form).toBe(true);
  expect(named.fromFragment).toBe(form.querySelector("textarea"));

  const detached = document.createElement("form");
  const field = document.createElement("input");
  field.name = "field";
  detached.appendChild(field);
  expect("field" in detached).toBe(true);
  expect((detached as unknown as Record<string, unknown>).field).toBe(field);

  // Inserting into a form without a wrapper still leaves it unwrapped.
  const other = document.getElementById("other") as HTMLElement;
  resetRuntimeStats(true);
  let stats: ReturnType<typeof getRuntimeStats>;
  try {
    other.innerHTML = '<input name="unwrapped">';
    stats = getRuntimeStats();
  } finally {
    resetRuntimeStats(false);
  }
  expect(stats.wrappers.byKind.FORM).toBeUndefined();
});

it("uses native collectors for form, select, and label relationships", () => {
  resetRuntimeStats(true);
  try {
    const window = new Window(
      '<form id="profile"><label for="name">Name</label><input id="name"><select id="role"><option>Dev</option></select></form><input id="external" form="profile">'
    );
    resetRuntimeStats(true);
    const form = window.document.getElementById("profile") as HTMLElement;
    const select = window.document.getElementById("role") as HTMLElement;
    const label = window.document.querySelector("label") as HTMLElement;
    const input = window.document.getElementById("name") as HTMLElement;

    expect([...(form.elements ?? [])].map((element) => element.id)).toEqual([
      "name",
      "role",
      "external"
    ]);
    expect([...(select.options ?? [])].map((option) => option.text)).toEqual(["Dev"]);
    expect(label.control).toBe(input);
    expect([...(input.labels ?? [])]).toEqual([label]);

    const stats = getRuntimeStats();
    expect(stats.nativeCalls.formControlIds).toBe(1);
    expect(stats.nativeCalls.optionElementIds).toBe(1);
    expect(stats.nativeCalls.labelControlId).toBe(1);
    expect(stats.nativeCalls.labelIdsForControl).toBe(1);
  } finally {
    resetRuntimeStats(false);
  }
});

it("includes only the activated submit control in a GET form submission", () => {
  const window = new Window(
    '<form action="/next"><input name="action" value="first"><button name="action" value="save">Save</button><input type="submit" name="action" value=""><input name="action" value="last"></form>',
    "https://example.test/"
  );
  const { document } = window;
  const button = document.querySelector("button") as HTMLButtonElement;
  const submitInput = document.querySelector('input[type="submit"]') as HTMLInputElement;
  button.click();
  expect(window.location.href).toBe(
    "https://example.test/next?action=first&action=save&action=last"
  );

  submitInput.click();
  expect(window.location.href).toBe("https://example.test/next?action=first&action=&action=last");
});

it("submits a form once, letting the last planned navigation of a frame win", async () => {
  const window = new Window(
    '<iframe name=frame></iframe><form action="/done" target=frame><input name=n value=v1><input type=submit></form>',
    "https://example.test/page"
  );
  const { document } = window;
  const form = document.querySelector("form") as HTMLFormElement;
  const input = document.querySelector("input[name=n]") as HTMLInputElement;
  const submitter = document.querySelector("input[type=submit]") as HTMLInputElement;
  const iframe = document.querySelector("iframe") as HTMLIFrameElement;
  const events: string[] = [];
  form.addEventListener("submit", (event) => {
    events.push(`submit:${(event as unknown as { submitter: Element }).submitter === submitter}`);
    // Fires no submit event, and a submission during one does nothing.
    form.submit();
    form.requestSubmit();
  });
  form.addEventListener("formdata", (event) => {
    events.push(`formdata:${(event as unknown as { formData: FormData }).formData.get("n")}`);
  });
  submitter.addEventListener("click", () => {
    input.value = "v2";
    form.submit();
    input.value = "v3";
  });
  const loaded = new Promise<string>((resolve) => {
    iframe.onload = () => resolve(iframe.contentWindow!.location.href);
  });
  submitter.click();
  expect(await loaded).toBe("https://example.test/done?n=v3");
  expect(events).toEqual(["formdata:v2", "submit:true", "formdata:v3", "formdata:v3"]);
  expect(window.location.href).toBe("https://example.test/page");
  expect(() => form.requestSubmit(input)).toThrow(TypeError);
});

it("allows form-control methods to be replaced on individual elements", () => {
  const window = new Window("<form><input></form>");
  const input = window.document.querySelector("input") as HTMLInputElement;
  const form = window.document.querySelector("form") as HTMLFormElement;
  const calls: string[] = [];

  input.checkValidity = () => false;
  form.requestSubmit = () => {
    calls.push("requestSubmit");
  };

  expect(input.checkValidity()).toBe(false);
  form.requestSubmit();
  expect(calls).toEqual(["requestSubmit"]);
  expect(window.document.createElement("input").checkValidity()).toBe(true);
});

it("submits every selected, enabled option of a select multiple", () => {
  const window = new Window();
  window.document.body.innerHTML = `
      <form>
        <select name="s" multiple>
          <option selected>a</option>
          <option value="b" selected>B</option>
          <option value="c">c</option>
          <option value="d" selected disabled>d</option>
          <optgroup disabled><option value="e" selected>e</option></optgroup>
        </select>
      </form>`;
  const form = window.document.querySelector("form") as HTMLElement;
  expect(new window.FormData(form).getAll("s")).toEqual(["a", "b"]);
  const entries: unknown[] = [];
  form.addEventListener("formdata", (event) => {
    entries.push(...(event as unknown as { formData: FormData }).formData.getAll("s"));
  });
  (form as unknown as { requestSubmit(): void }).requestSubmit();
  expect(entries).toEqual(["a", "b"]);
});

it("supports FormData and basic constraint validation", async () => {
  const window = new Window(
    '<form id="profile"><input id="name" name="name" value="Ada" required><input name="skip" value="x" disabled><input name="agree" type="checkbox" checked><input name="off" type="checkbox"><textarea name="bio">Hello</textarea><select name="role"><option value="dev">Developer</option><option selected>Manager</option></select><button type="submit" name="button" value="save">Save</button></form><input id="external" form="profile" name="external" value="42">'
  );
  const form = window.document.getElementById("profile") as HTMLElement;
  const name = window.document.getElementById("name") as HTMLElement;
  const calls: string[] = [];

  form.addEventListener("submit", (event) => {
    calls.push(`${event.type}:${event instanceof window.SubmitEvent}:${event.defaultPrevented}`);
  });

  expect([...(form.elements ?? [])].map((element) => element.id || element.name)).toEqual([
    "name",
    "skip",
    "agree",
    "off",
    "bio",
    "role",
    "button",
    "external"
  ]);

  const formData = new window.FormData(form);
  expect([...formData.entries()]).toEqual([
    ["name", "Ada"],
    ["agree", "on"],
    ["bio", "Hello"],
    ["role", "Manager"],
    ["external", "42"]
  ]);
  formData.append("name", "Grace");
  formData.set("bio", "Updated");
  formData.delete("role");
  expect(formData.get("name")).toBe("Ada");
  expect(formData.getAll("name")).toEqual(["Ada", "Grace"]);
  expect(formData.get("bio")).toBe("Updated");
  expect(formData.has("role")).toBe(false);

  const file = new window.File(["file"], "profile.txt", { type: "text/plain" });
  const fileInput = window.document.createElement("input");
  fileInput.type = "file";
  fileInput.name = "avatar";
  (fileInput as unknown as { files: Array<typeof file> }).files.push(file);
  form.appendChild(fileInput);
  expect(new window.FormData(form).get("avatar")).toBe(file);
  expect(
    new window.FormData(form, form.elements?.namedItem("button") as HTMLElement).get("button")
  ).toBe("save");

  const blobData = new window.FormData();
  blobData.append("blob", new window.Blob(["data"]));
  const blobFile = blobData.get("blob") as InstanceType<typeof window.File>;
  expect(blobFile).toBeInstanceOf(window.File);
  expect(blobFile.name).toBe("blob");
  expect(blobFile.size).toBe(4);
  expect(blobFile.type).toBe("");
  expect(await blobFile.text()).toBe("data");
  expect(() => blobData.append("bad", "value", "bad.txt")).toThrow(
    'Failed to execute "append" on "FormData": parameter 2 is not of type "Blob".'
  );

  name.value = "";
  expect(name.willValidate).toBe(true);
  expect(name.validity?.valid).toBe(false);
  expect(name.validity?.valueMissing).toBe(true);
  expect(name.validationMessage).toBe("Please fill out this field.");
  expect(name.checkValidity()).toBe(false);
  expect(form.checkValidity()).toBe(false);
  expect(form.reportValidity()).toBe(false);
  form.requestSubmit();
  expect(calls).toEqual([]);

  name.value = "Ada";
  name.setCustomValidity("bad");
  expect(name.validity?.customError).toBe(true);
  expect(name.validationMessage).toBe("bad");
  expect(form.checkValidity()).toBe(false);
  name.setCustomValidity("");
  expect(form.checkValidity()).toBe(true);
  form.requestSubmit();
  expect(calls).toEqual(["submit:true:false"]);

  const typed = window.document.createElement("form");
  typed.innerHTML =
    '<input id="email" type="email" required><input id="age" type="number" min="18" max="100" required><input id="username" minlength="3" maxlength="5"><input id="code" pattern="^[A-Z]{2}$">';
  window.document.body.appendChild(typed);
  const email = window.document.getElementById("email") as HTMLInputElement;
  const age = window.document.getElementById("age") as HTMLInputElement;
  const username = window.document.getElementById("username") as HTMLInputElement;
  const code = window.document.getElementById("code") as HTMLInputElement;

  email.value = undefined as unknown as string;
  age.value = undefined as unknown as string;
  username.value = "ab";
  code.value = "x";
  expect(email.validity?.typeMismatch).toBe(true);
  expect(age.value).toBe("");
  expect(age.validity?.valueMissing).toBe(true);
  // Like Chromium, tooShort applies only to a user edit, which an input
  // event stands for, not to a value set by script.
  expect(username.validity?.tooShort).toBe(false);
  username.dispatchEvent(new window.InputEvent("input", { bubbles: true }));
  expect(username.validity?.tooShort).toBe(true);
  expect(code.validity?.patternMismatch).toBe(true);
  age.value = "101";
  expect(age.validity?.rangeOverflow).toBe(true);
  age.value = "17";
  expect(age.validity?.rangeUnderflow).toBe(true);
  email.value = "test@example.com";
  age.value = "25";
  username.value = "valid";
  code.value = "AB";
  expect(typed.reportValidity()).toBe(true);
});

describe("Option legacy factory", () => {
  it("creates options with text, value and selectedness", () => {
    const window = new Window();
    const empty = new window.Option();
    expect(empty).toBeInstanceOf(window.HTMLOptionElement);
    expect(Object.getPrototypeOf(empty)).toBe(window.HTMLOptionElement.prototype);
    expect(empty.hasChildNodes()).toBe(false);
    expect(empty.hasAttribute("value")).toBe(false);

    const option = new window.Option("Label", "v", true, false);
    expect(option.textContent).toBe("Label");
    expect(option.getAttribute("value")).toBe("v");
    expect(option.getAttribute("selected")).toBe("");
    expect(option.selected).toBe(false);
    expect(new window.Option("", "").hasChildNodes()).toBe(false);
    expect(new window.Option("a", "b", false, true).selected).toBe(true);
    expect(() => (window.Option as unknown as () => unknown)()).toThrow(TypeError);
  });
});

describe("stepUp and stepDown", () => {
  const input = (attributes: Record<string, string>) => {
    const element = new Window().document.createElement("input") as HTMLInputElement;
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, value);
    }
    return element;
  };

  it("steps from the step base and clamps to min and max", () => {
    const number = input({ type: "number", min: "1", max: "10", step: "3", value: "2" });
    number.stepUp();
    expect(number.value).toBe("4");
    number.stepUp(5);
    expect(number.value).toBe("10");
    // 10 is not on a step from 1; stepping down goes to the step below it.
    number.stepDown();
    expect(number.value).toBe("7");
    // Below min, stepping down would raise the value, so it stays.
    const low = input({ type: "number", min: "300", value: "200" });
    low.stepDown();
    expect(low.value).toBe("200");
  });

  it("steps dates, times and weeks in their own units", () => {
    const date = input({ type: "date", value: "2024-01-31" });
    date.stepUp();
    expect(date.value).toBe("2024-02-01");
    const time = input({ type: "time", value: "10:00" });
    time.stepDown(30);
    expect(time.value).toBe("09:30");
    const month = input({ type: "month", value: "2024-12" });
    month.stepUp();
    expect(month.value).toBe("2025-01");
    const week = input({ type: "week", value: "2024-W52" });
    week.stepUp();
    expect(week.value).toBe("2025-W01");
  });

  it("throws InvalidStateError for types and steps that cannot step", () => {
    for (const element of [input({ type: "text" }), input({ type: "number", step: "any" })]) {
      expect(() => element.stepUp()).toThrow(
        expect.objectContaining({ name: "InvalidStateError" })
      );
    }
  });
});

describe("form controls as in Chromium", () => {
  it("validates, labels and selects as the HTML Standard does", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      `<form id=f><input id=d type=date min=2020-01-02 value=2020-01-01>` +
      `<fieldset disabled><input id=x required></fieldset>` +
      `<select id=s><option>a</option><option selected>b</option><option selected>c</option></select>` +
      `<option id=o> a \n b </option><output id=out>5</output></form>` +
      `<svg><a id=svga></a></svg><label for=""><input id=unlabeled></label>`;
    const date = document.getElementById("d") as HTMLInputElement;
    expect(date.validity?.rangeUnderflow).toBe(true);
    expect((document.getElementById("x") as HTMLInputElement).willValidate).toBe(false);
    const select = document.getElementById("s") as HTMLSelectElement;
    // Of two `selected` options the first wins here; Chromium 158 keeps the most
    // recently inserted, the second (select-options.ts).
    expect(select.value).toBe("b");
    expect(select.selectedOptions).toBe(select.selectedOptions);
    expect((document.getElementById("o") as HTMLOptionElement).text).toBe("a b");
    expect(document.getElementById("svga")!.tagName).toBe("a");
    const input = document.getElementById("unlabeled") as HTMLInputElement;
    expect(input.labels).toHaveLength(0);
    const output = document.getElementById("out") as HTMLOutputElement;
    output.value = "6";
    (document.getElementById("f") as HTMLFormElement).reset();
    expect(output.value).toBe("5");
    // Chromium's English validation messages, and none for a barred control.
    const required = document.createElement("input") as HTMLInputElement;
    required.required = true;
    expect(required.validationMessage).toBe("Please fill out this field.");
    required.disabled = true;
    expect(required.validationMessage).toBe("");
    const email = document.createElement("input");
    email.type = "email";
    email.value = "user";
    expect(email.validationMessage).toBe(
      "Please include an '@' in the email address. 'user' is missing an '@'."
    );
    expect(date.validationMessage).toBe("Value must be 2020-01-02 or later.");
    // A clone starts with its selection at the start, so select() changes it.
    const text = document.createElement("input");
    text.value = "abc";
    expect(text.selectionStart).toBe(3);
    expect((text.cloneNode() as HTMLInputElement).selectionStart).toBe(0);
  });

  it("exposes HTMLElement's IDL attributes as Chromium 158 does", () => {
    const { document } = new Window();
    document.body.innerHTML =
      '<div translate="no" spellcheck="false"><span></span></div><img><a href="x"></a><a></a>';
    const [div, span, img, link, anchor] = [
      ...document.body.querySelectorAll("div, span, img, a")
    ] as HTMLElement[];
    expect([div.translate, span.translate, img.translate]).toEqual([false, false, true]);
    span.translate = true;
    expect(span.getAttribute("translate")).toBe("yes");
    expect([div.draggable, img.draggable, link.draggable, anchor.draggable]).toEqual([
      false,
      true,
      true,
      false
    ]);
    expect([span.spellcheck, img.spellcheck]).toEqual([false, true]);
    div.setAttribute("dir", "RTL");
    div.setAttribute("enterkeyhint", "x");
    expect([div.dir, div.enterKeyHint, div.inputMode]).toEqual(["rtl", "", ""]);
    const email = document.createElement("input");
    email.type = "email";
    expect([div.autocorrect, email.autocorrect, div.writingSuggestions]).toEqual([
      true,
      false,
      "true"
    ]);
    anchor.outerText = "a\nb";
    expect(document.body.innerHTML.endsWith('<a href="x"></a>a<br>b')).toBe(true);
  });

  it("reflects obsolete presentational attributes and their element interfaces", () => {
    const window = new Window();
    const { document } = window;
    const table = document.createElement("table") as HTMLTableElement & Record<string, unknown>;
    table.border = "1";
    table.cellPadding = null;
    expect([table.getAttribute("border"), table.getAttribute("cellpadding")]).toEqual(["1", ""]);
    const col = document.createElement("col") as HTMLElement & { span: number; ch: string };
    col.setAttribute("span", "2147483648");
    col.setAttribute("char", ".");
    expect([col.span, col.ch]).toEqual([1000, "."]);
    const cell = document.createElement("td") as HTMLElement & { rowSpan: number; noWrap: boolean };
    cell.setAttribute("rowspan", "0");
    cell.noWrap = true;
    expect([cell.rowSpan, cell.hasAttribute("nowrap")]).toEqual([0, true]);
    expect(document.createElement("marquee")).toBeInstanceOf(window.HTMLMarqueeElement);
    expect(document.createElement("frame")).toBeInstanceOf(window.HTMLFrameElement);
    expect(
      (document.createElement("marquee") as unknown as { scrollAmount: number }).scrollAmount
    ).toBe(6);
    document.body.setAttribute("bgcolor", "red");
    expect((document as unknown as { bgColor: string }).bgColor).toBe("red");
    expect(window.HTMLMediaElement.HAVE_ENOUGH_DATA).toBe(4);
    expect(document.createElement("li").tabIndex).toBe(-1);
    // Reflected attributes are enumerable, as Web IDL attributes are.
    const keys: string[] = [];
    for (const key in document.createElement("table")) keys.push(key);
    expect(keys).toEqual(expect.arrayContaining(["align", "bgColor", "translate", "draggable"]));
  });

  it("gives SVG elements Chromium 158's interfaces and members", () => {
    const window = new Window();
    const { document } = window;
    const svg = (name: string) => document.createElementNS("http://www.w3.org/2000/svg", name);
    const g = svg("g");
    expect(g).toBeInstanceOf(window.SVGGElement);
    expect(Object.getPrototypeOf(window.SVGGElement.prototype)).toBe(
      window.SVGGraphicsElement.prototype
    );
    expect(["getBBox" in g, "x" in g, "transform" in g]).toEqual([true, false, true]);
    const rect = svg("rect");
    expect(rect).toBeInstanceOf(window.SVGGeometryElement);
    expect(["x" in rect, "getTotalLength" in rect, "cx" in rect]).toEqual([true, true, false]);
    expect(svg("clipPath")).toBeInstanceOf(window.SVGClipPathElement);
    // The parser adjusts the case of SVG names such as linearGradient.
    document.body.innerHTML = "<svg><linearGradient></linearGradient></svg>";
    expect(document.body.querySelector("svg")!.firstChild).toBeInstanceOf(
      window.SVGLinearGradientElement
    );
    expect(svg("tspan")).toBeInstanceOf(window.SVGTextPositioningElement);
    expect(svg("unknown").constructor).toBe(window.SVGElement);
    expect(
      (svg("feBlend") as unknown as { SVG_FEBLEND_MODE_SCREEN: number }).SVG_FEBLEND_MODE_SCREEN
    ).toBe(3);
    expect(Object.hasOwn(window.SVGElement, "SVG_FEBLEND_MODE_SCREEN")).toBe(false);
    expect(window.SVGUnitTypes.SVG_UNIT_TYPE_OBJECTBOUNDINGBOX).toBe(2);
    const a = svg("a") as unknown as Element & { target: { baseVal: string }; rel: string };
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener");
    expect([a.target.baseVal, a.rel]).toEqual(["_blank", "noopener"]);
    const outer = svg("svg");
    const inner = svg("svg");
    outer.append(inner);
    inner.append(rect);
    const viewports = rect as unknown as {
      nearestViewportElement: Element | null;
      farthestViewportElement: Element | null;
    };
    expect([viewports.nearestViewportElement, viewports.farthestViewportElement]).toEqual([
      inner,
      outer
    ]);
    const animate = svg("animate") as unknown as Element & { getSimpleDuration(): number };
    animate.setAttribute("dur", "500ms");
    expect(animate.getSimpleDuration()).toBe(0.5);
  });
});

it("evaluates pattern without running the page's RegExp or Map patches", () => {
  // The evaluator runs inside native style and selector calls; a patched exec that
  // queried or styled the document there re-entered it and aborted the process.
  const window = new Window(
    '<!doctype html><style>input:invalid{color:rgb(255,0,0)}</style><input id=i pattern="a+|(b+)*c" value="x">'
  );
  const { document } = window;
  const input = document.getElementById("i") as HTMLInputElement;
  const patched = [
    [RegExp.prototype, "exec"],
    [RegExp.prototype, "test"],
    [Map.prototype, "get"],
    [Map.prototype, "set"]
  ] as const;
  const originals = patched.map(([target, name]) => target[name as keyof typeof target]);
  let calls = 0;
  patched.forEach(([target, name], index) => {
    const original = originals[index] as (this: unknown, ...args: unknown[]) => unknown;
    Object.defineProperty(target, name, {
      configurable: true,
      writable: true,
      value(this: unknown, ...args: unknown[]) {
        // Only for the pattern: the rest of the runtime may use these builtins.
        const forPattern =
          this instanceof RegExp ? this.source.includes("b+") : String(args[0]).includes("b+");
        if (forPattern) {
          calls++;
          document.querySelectorAll("input:invalid");
          window.getComputedStyle(input).color;
          throw new Error("page patch");
        }
        return Reflect.apply(original, this, args);
      }
    });
  });
  try {
    expect(input.matches(":invalid")).toBe(true);
    expect(window.getComputedStyle(input).color).toBe("rgb(255, 0, 0)");
    input.value = "aa";
    expect(document.querySelectorAll(":invalid").length).toBe(0);
    input.value = "bbc";
    expect(input.validity?.patternMismatch).toBe(false);
    input.value = "bbd";
    expect(document.querySelectorAll(":invalid").length).toBe(1);
  } finally {
    patched.forEach(([target, name], index) => {
      Object.defineProperty(target, name, {
        configurable: true,
        writable: true,
        value: originals[index]
      });
    });
  }
  expect(calls).toBe(0);
});

it("lists the controls a form owns, in tree order", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<button id=before form=f></button><form id=f><input id=own><input id=empty form=''><input id=other form=nope></form><button id=after form=f></button>";
  const form = document.getElementById("f") as HTMLFormElement;
  const ids = () => [...form.elements!].map((element) => element.id);
  // Chromium: a form attribute names the owner (none for an empty value), in tree order.
  expect(ids()).toEqual(["before", "own", "after"]);
  expect([...new window.FormData(form).keys()]).toEqual([]);
  const nested = document.createElement("form");
  const inner = document.createElement("input");
  inner.name = "x";
  nested.append(inner);
  form.append(nested);
  expect(ids()).toEqual(["before", "own", "after"]);
  expect([...(nested as HTMLFormElement).elements!]).toEqual([inner]);
  // Detached, form attributes don't apply.
  const detached = document.createElement("div");
  detached.innerHTML =
    "<form id=g><input name=a><input name=b form=''><input name=c form=nope></form>";
  expect([...new window.FormData(detached.firstChild as HTMLFormElement).keys()]).toEqual([
    "a",
    "b",
    "c"
  ]);
});

it("leaves nested selects, datalists and options out of select.options", () => {
  const window = new Window();
  const { document } = window;
  const select = document.createElement("select");
  const option = (text: string) => {
    const element = document.createElement("option");
    element.text = text;
    return element;
  };
  const wrap = (name: string, child: Element) => {
    const element = document.createElement(name);
    element.append(child);
    return element;
  };
  select.append(
    option("a"),
    wrap("optgroup", option("b")),
    wrap("div", option("c")),
    wrap("optgroup", wrap("optgroup", option("d"))),
    wrap("optgroup", wrap("div", option("e"))),
    wrap("div", wrap("optgroup", option("f"))),
    wrap("select", option("g")),
    wrap("datalist", option("i")),
    wrap("option", option("j"))
  );
  // Chromium 158's option list for customizable selects.
  expect([...(select as HTMLSelectElement).options!].map((element) => element.text)).toEqual([
    "a",
    "b",
    "c",
    "e",
    "f",
    "j"
  ]);
});

it("keeps a clean value clean across a type change", () => {
  const window = new Window();
  const { document } = window;
  const input = (setup: (element: HTMLInputElement) => void) => {
    const element = document.createElement("input") as HTMLInputElement;
    setup(element);
    return element.value;
  };
  // Chromium: the default range or color value isn't dirty, so the value attribute still applies.
  expect(
    input((i) => {
      i.type = "range";
      i.setAttribute("value", "15");
    })
  ).toBe("15");
  expect(
    input((i) => {
      i.setAttribute("type", "range");
      i.setAttribute("max", "10");
      i.setAttribute("value", "3");
    })
  ).toBe("3");
  expect(
    input((i) => {
      i.type = "color";
      i.defaultValue = "#00ff00";
    })
  ).toBe("#00ff00");
  expect(
    input((i) => {
      i.setAttribute("value", "7");
      i.type = "range";
      i.setAttribute("value", "8");
    })
  ).toBe("8");
  // A clean value keeps what sanitizing made of it until the value attribute changes.
  expect(
    input((i) => {
      i.setAttribute("value", "abc");
      i.type = "number";
      i.type = "text";
    })
  ).toBe("");
  expect(
    input((i) => {
      i.type = "range";
      i.min = "200";
      i.max = "300";
    })
  ).toBe("200");
  // A dirty value stays dirty.
  expect(
    input((i) => {
      i.value = "abc";
      i.type = "search";
      i.setAttribute("value", "x");
    })
  ).toBe("abc");
});

it("reflects form, button and submitter attributes as enumerated keywords", () => {
  const window = new Window();
  const { document } = window;
  const form = document.createElement("form") as HTMLFormElement;
  expect([form.enctype, form.encoding, form.method, form.autocomplete]).toEqual([
    "application/x-www-form-urlencoded",
    "application/x-www-form-urlencoded",
    "get",
    "on"
  ]);
  form.setAttribute("enctype", "MULTIPART/form-data");
  form.setAttribute("method", "POST");
  expect([form.enctype, form.encoding, form.method]).toEqual([
    "multipart/form-data",
    "multipart/form-data",
    "post"
  ]);
  form.setAttribute("enctype", "bogus");
  form.setAttribute("method", "bogus");
  form.setAttribute("autocomplete", "bogus");
  expect([form.enctype, form.method, form.autocomplete]).toEqual([
    "application/x-www-form-urlencoded",
    "get",
    "on"
  ]);
  form.encoding = "text/plain";
  expect(form.getAttribute("enctype")).toBe("text/plain");
  form.acceptCharset = "utf-8";
  expect([form.getAttribute("accept-charset"), form.acceptCharset]).toEqual(["utf-8", "utf-8"]);
  const button = document.createElement("button") as HTMLButtonElement;
  expect([button.formMethod, button.formEnctype]).toEqual(["", ""]);
  button.setAttribute("formmethod", "POST");
  button.setAttribute("formenctype", "bogus");
  expect([button.formMethod, button.formEnctype]).toEqual([
    "post",
    "application/x-www-form-urlencoded"
  ]);
  const types = ["BUTTON", "Reset", "menu", "bogus", ""].map((type) => {
    button.setAttribute("type", type);
    return button.type;
  });
  expect(types).toEqual(["button", "reset", "submit", "submit", "submit"]);
  // type=BUTTON doesn't submit.
  document.body.innerHTML = "<form><button type=BUTTON>x</button></form>";
  let submits = 0;
  document.forms.item(0)!.addEventListener("submit", (event: Event) => {
    submits++;
    event.preventDefault();
  });
  (document.querySelector("button") as HTMLButtonElement).click();
  expect(submits).toBe(0);
});

it("reports select.type and reflects numeric text control attributes", () => {
  const window = new Window();
  const { document } = window;
  const select = document.createElement("select") as HTMLSelectElement;
  expect(select.type).toBe("select-one");
  select.multiple = true;
  expect(select.type).toBe("select-multiple");
  select.setAttribute("type", "x");
  expect(select.type).toBe("select-multiple");
  const textarea = document.createElement("textarea") as HTMLTextAreaElement;
  expect([textarea.cols, textarea.rows]).toEqual([20, 2]);
  textarea.setAttribute("rows", "3");
  expect(textarea.rows + 1).toBe(4);
  textarea.setAttribute("cols", "0");
  textarea.setAttribute("rows", "-1");
  expect([textarea.cols, textarea.rows]).toEqual([20, 2]);
  textarea.cols = 0;
  expect(textarea.getAttribute("cols")).toBe("20");
  const input = document.createElement("input") as HTMLInputElement;
  input.setAttribute("size", "0");
  expect(input.size).toBe(20);
  for (const value of [0, "foobar", 2 ** 32]) {
    expect(() => (input.size = value as number)).toThrow(
      expect.objectContaining({ name: "IndexSizeError" })
    );
  }
  expect(input.getAttribute("size")).toBe("0");
  input.size = -1;
  expect(input.getAttribute("size")).toBe("20");
  input.setAttribute("maxlength", "-3");
  expect(input.maxLength).toBe(-1);
  input.setAttribute("maxlength", "5x");
  expect(input.maxLength).toBe(5);
  expect(() => (input.maxLength = -1)).toThrow(window.DOMException);
  expect(() => (textarea.minLength = -2)).toThrow(/IndexSizeError|negative/);
  input.minLength = 4;
  expect(input.getAttribute("minlength")).toBe("4");
});

it("fires checkbox and validation events as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const host = document.createElement("div");
  document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = "<input type=checkbox>";
  const checkbox = shadow.firstChild as HTMLInputElement;
  const log: string[] = [];
  for (const type of ["input", "change"]) {
    host.addEventListener(type, (event) => log.push(`host:${type}:${event.isTrusted}`));
    checkbox.addEventListener(type, (event) =>
      log.push(`${type}:${event.bubbles}:${event.composed}:${event.isTrusted}`)
    );
  }
  checkbox.click();
  // input is composed, so the host sees it; change stays in the shadow tree.
  expect(log).toEqual(["input:true:true:true", "host:input:true", "change:true:false:true"]);
  // Only a primary-button click toggles it.
  checkbox.dispatchEvent(new window.MouseEvent("click", { bubbles: true, button: 1 }));
  expect(checkbox.checked).toBe(true);
  // invalid is trusted and doesn't bubble.
  document.body.innerHTML = "<form><input required id=r></form>";
  const seen: string[] = [];
  document.forms.item(0)!.addEventListener("invalid", () => seen.push("form"));
  document
    .getElementById("r")!
    .addEventListener("invalid", (event) => seen.push(`input:${event.bubbles}:${event.isTrusted}`));
  expect(document.forms.item(0)!.checkValidity()).toBe(false);
  expect(seen).toEqual(["input:false:true"]);
});

it("reports bad input during incomplete number edits, not after script assignment", () => {
  const { document } = new Window();
  document.body.innerHTML = "<form><input type=number required></form>";
  const input = document.querySelector("input") as HTMLInputElement;
  const validity = input.validity!;
  input.value = "e";
  input.dispatchEvent(new Event("input"));
  expect([input.value, validity.badInput, validity.valueMissing]).toEqual(["", false, true]);
  const edits: boolean[] = [];
  input.addEventListener("input", () => edits.push(validity.badInput));
  input.focus();
  const type = (text: string) => document.execCommand("insertText", false, text);
  type("1");
  type("e");
  expect(edits).toEqual([false, true]);
  expect([input.value, validity.badInput, validity.valueMissing]).toEqual(["", true, true]);
  expect(input.validationMessage).toBe("Please enter a number.");
  input.required = false;
  expect(validity.valueMissing).toBe(false);
  expect(input.matches(":invalid")).toBe(true);
  expect(input.form!.checkValidity()).toBe(false);
  type("2");
  expect([input.value, validity.valid, input.matches(":valid")]).toEqual(["1e2", true, true]);
});

it("clears an incomplete number edit on assignment, reset or type change", () => {
  const { document } = new Window();
  document.body.innerHTML = "<form><input type=number></form>";
  const input = document.querySelector("input") as HTMLInputElement;
  input.focus();
  const type = (text: string) => document.execCommand("insertText", false, text);
  type("e");
  input.value = "";
  type("2");
  expect(input.value).toBe("2");
  type("e");
  input.form!.reset();
  expect(input.validity!.valid).toBe(true);
  type("3");
  expect(input.value).toBe("3");
  type(".");
  expect([input.value, input.validity!.badInput]).toEqual(["3", false]);
  type("5");
  expect(input.value).toBe("3.5");
  type("e");
  input.type = "text";
  input.type = "number";
  expect(input.validity!.valid).toBe(true);
});

it("returns one live validity object per control", () => {
  const window = new Window();
  const input = window.document.createElement("input") as HTMLInputElement;
  input.required = true;
  const validity = input.validity!;
  expect(input.validity).toBe(validity);
  expect([validity.valid, validity.valueMissing]).toEqual([false, true]);
  input.value = "x";
  expect([validity.valid, validity.valueMissing]).toEqual([true, false]);
  expect(input.validationMessage).toBe("");
});

it("unchecks a group's checked radio when a checked radio is renamed into it", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<input type=radio name=g id=a checked><input type=radio name=h id=b checked>";
  const [a, b] = ["a", "b"].map((id) => document.getElementById(id) as HTMLInputElement);
  b.name = "g";
  expect([a.checked, b.checked]).toEqual([false, true]);
  a.checked = true;
  a.setAttribute("name", "zz");
  b.checked = true;
  a.setAttribute("name", "g");
  expect([a.checked, b.checked]).toEqual([true, false]);
});

it("submits every file of a file input and empties it on reset", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<form id=f><input type=file name=up id=u multiple required></form>";
  const form = document.getElementById("f") as HTMLFormElement;
  const input = document.getElementById("u") as HTMLInputElement;
  const empty = new window.FormData(form).get("up") as File;
  expect([empty.name, empty.size, empty.type]).toEqual(["", 0, "application/octet-stream"]);
  const transfer = new window.DataTransfer();
  transfer.items.add(new window.File(["abc"], "a.txt", { type: "text/plain" }));
  transfer.items.add(new window.File(["d"], "b.txt"));
  input.files = transfer.files;
  expect(new window.FormData(form).getAll("up").map((file) => (file as File).name)).toEqual([
    "a.txt",
    "b.txt"
  ]);
  expect(input.validity?.valueMissing).toBe(false);
  form.reset();
  expect([input.files?.length, input.value, input.validity?.valueMissing]).toEqual([0, "", true]);
  expect(() => (input.files = undefined as unknown as null)).not.toThrow();
});

it("puts the FormData submitter in tree order and checks it", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<form id=f><input name=a value=1><button id=b name=btn value=bv>b</button>" +
    "<input id=im type=image name=im value=iv><input id=im2 type=image>" +
    "<button id=nb type=button name=nb>x</button><input name=z value=26></form>" +
    "<button id=out form=f name=outb value=ov></button><button id=other name=q></button>";
  const form = document.getElementById("f") as HTMLFormElement;
  const query = (id: string | null) => {
    try {
      const submitter = id === null ? null : document.getElementById(id);
      return [...new window.FormData(form, submitter as HTMLElement | null)]
        .map(([name, value]) => `${name}=${value}`)
        .join("&");
    } catch (error) {
      return (error as Error).name;
    }
  };
  expect(query("b")).toBe("a=1&btn=bv&z=26");
  expect(query("im")).toBe("a=1&im.x=0&im.y=0&z=26");
  expect(query("im2")).toBe("a=1&x=0&y=0&z=26");
  expect(query("out")).toBe("a=1&z=26&outb=ov");
  expect(query(null)).toBe("a=1&z=26");
  expect(query("nb")).toBe("TypeError");
  expect(query("other")).toBe("NotFoundError");
  // form.elements leaves image buttons out.
  expect([...form.elements!].map((element) => element.id || element.getAttribute("name"))).toEqual([
    "a",
    "b",
    "nb",
    "z",
    "out"
  ]);
});

it("matches Chromium on stepping, valueAs setters, color, reset and readonly edge cases", () => {
  const window = new Window();
  const { document } = window;
  const run = (attributes: Record<string, string>, change: (input: HTMLInputElement) => void) => {
    const input = document.createElement("input") as HTMLInputElement;
    for (const [name, value] of Object.entries(attributes)) {
      input.setAttribute(name, value);
    }
    try {
      change(input);
      return input.value;
    } catch (error) {
      return (error as Error).name;
    }
  };
  // A negative count steps the other way.
  expect(run({ type: "number", value: "1" }, (i) => i.stepUp(-2))).toBe("-1");
  expect(run({ type: "number", value: "1" }, (i) => i.stepDown(-2))).toBe("3");
  // A time steps within the day, without wrapping.
  expect(run({ type: "time", value: "23:59" }, (i) => i.stepUp())).toBe("23:59");
  expect(run({ type: "time", value: "00:00" }, (i) => i.stepDown())).toBe("00:00");
  expect(run({ type: "number" }, (i) => (i.valueAsNumber = Infinity))).toBe("TypeError");
  expect(run({ type: "date", value: "2020-01-01" }, (i) => (i.valueAsDate = new Date(NaN)))).toBe(
    ""
  );
  expect(run({ type: "color" }, (i) => (i.value = "#FFF"))).toBe("#ffffff");
  // Reset selects a drop-down's first option that isn't disabled, and nothing in a list box.
  document.body.innerHTML =
    "<form><select id=s><option disabled>a<option>b</select><select id=s2 size=3><option>a<option>b</select></form>";
  const [single, listBox] = ["s", "s2"].map(
    (id) => document.getElementById(id) as HTMLSelectElement
  );
  single.selectedIndex = -1;
  listBox.selectedIndex = 1;
  document.forms.item(0)!.reset();
  expect([single.selectedIndex, listBox.selectedIndex]).toEqual([1, -1]);
  // A readonly checkbox is barred from constraint validation, so it isn't :invalid.
  document.body.innerHTML = "<input id=c type=checkbox required readonly>";
  const checkbox = document.getElementById("c") as HTMLInputElement;
  expect([checkbox.willValidate, checkbox.matches(":invalid")]).toEqual([false, false]);
});

it("reads a select's options once per tree change for option loops", () => {
  // Native calls are counted only for documents made while stats are on.
  resetRuntimeStats(true);
  onTestFinished(() => {
    resetRuntimeStats(false);
  });
  const window = new Window(
    `<select id="s">${Array.from({ length: 50 }, (_, i) => `<option value="v${i}">o${i}</option>`).join("")}</select>`
  );
  const select = window.document.getElementById("s") as HTMLSelectElement;
  const options = [...select.options!] as HTMLOptionElement[];
  resetRuntimeStats(true);
  // React's updateOptions and Testing Library's selected-option checks.
  expect(options.filter((option) => option.selected)).toEqual([options[0]]);
  expect(options.map((option) => option.index)).toEqual(options.map((_, i) => i));
  expect(select.selectedIndex).toBe(0);
  expect(select.value).toBe("v0");
  expect(getRuntimeStats().nativeCalls.optionElementIds ?? 0).toBeLessThanOrEqual(1);

  // Each kind of change is seen by the next read.
  options[3].selected = true;
  expect([select.selectedIndex, select.value, options[3].selected, options[0].selected]).toEqual([
    3,
    "v3",
    true,
    false
  ]);
  select.insertBefore(window.document.createElement("option"), options[0]);
  expect([select.selectedIndex, options[3].index]).toEqual([4, 4]);
  options[3].remove();
  expect([select.selectedIndex, select.value]).toEqual([0, ""]);
  select.firstElementChild!.setAttribute("disabled", "");
  expect(select.value).toBe("v0");
  options[5].setAttribute("selected", "");
  expect(select.value).toBe("v5");
  select.multiple = true;
  expect(select.selectedIndex).toBe(5);
});

it("selects an option whose selected attribute is added while its dirtiness is false", () => {
  const html =
    '<select id="s"><option id="a" value="a">A<option id="b" value="b">B<option id="c" value="c">C<option id="d" value="d">D</select>';
  const setup = () => {
    const { document } = new Window(html);
    const option = (id: string) => document.getElementById(id) as HTMLOptionElement;
    return { select: document.getElementById("s") as HTMLSelectElement, option };
  };
  // Expected values are Chromium 158's.
  {
    const { select, option } = setup();
    option("c").selected = true;
    option("a").setAttribute("selected", "");
    expect(select.value).toBe("a");
    // c lost its selectedness when a's attribute was added: nothing brings it back.
    option("a").removeAttribute("selected");
    expect(select.value).toBe("a");
    option("a").remove();
    expect(select.value).toBe("b");
  }
  {
    const { select, option } = setup();
    option("c").selected = true;
    option("a").setAttribute("selected", "");
    select.multiple = true;
    expect([...select.selectedOptions!].map((selected) => selected.id)).toEqual(["a"]);
  }
  {
    // A later option too, not only one before the selected option.
    const { select, option } = setup();
    option("b").selected = true;
    option("d").setAttribute("selected", "");
    expect(select.value).toBe("d");
    // An option whose selectedness script set ignores the attribute.
    option("b").setAttribute("selected", "");
    expect(select.value).toBe("d");
  }
  {
    // t255's f7-last optionSiblingDirty.
    const { select, option } = setup();
    const out: string[] = [];
    option("b").selected = true;
    out.push(select.value);
    option("c").setAttribute("selected", "");
    out.push(select.value);
    option("c").removeAttribute("selected");
    option("a").setAttribute("selected", "");
    out.push(select.value);
    select.value = "b";
    option("a").removeAttribute("selected");
    option("c").setAttribute("selected", "");
    out.push(select.value);
    select.selectedIndex = 0;
    option("c").removeAttribute("selected");
    (option("b") as HTMLOptionElement & { defaultSelected: boolean }).defaultSelected = true;
    out.push(select.value);
    expect(out).toEqual(["b", "c", "a", "c", "a"]);
  }
});

it("syncs a form's named properties once per mutation for repeated elements reads", () => {
  // Native calls are counted only for documents made while stats are on.
  resetRuntimeStats(true);
  onTestFinished(() => {
    resetRuntimeStats(false);
  });
  const window = new Window(
    `<form id="f">${Array.from({ length: 20 }, (_, i) => `<input name="n${i}">`).join("")}</form>`
  );
  const form = window.document.getElementById("f") as HTMLFormElement;
  expect(form.elements!.length).toBe(20);
  resetRuntimeStats(true);
  for (let i = 0; i < 10; i++) {
    expect(form.length).toBe(20);
  }
  expect(getRuntimeStats().nativeCalls.formControlNames ?? 0).toBe(0);
  const input = form.elements![3] as HTMLInputElement;
  input.name = "renamed";
  expect([form.elements!.length, "renamed" in form, "n3" in form]).toEqual([20, true, false]);
  input.remove();
  expect([form.elements!.length, "renamed" in form]).toEqual([19, false]);
});

it("keeps tree-keyed lists across selectedness changes and updates them on tree changes", () => {
  // Native calls are counted only for documents made while stats are on.
  resetRuntimeStats(true);
  onTestFinished(() => {
    resetRuntimeStats(false);
  });
  const window = new Window(
    '<fieldset id="f"><input id="c" type="checkbox"><select id="s"><option id="a">A<option id="b">B</select></fieldset>'
  );
  const { document } = window;
  const fieldset = document.getElementById("f") as HTMLFieldSetElement;
  const select = document.getElementById("s") as HTMLSelectElement;
  const checkbox = document.getElementById("c") as HTMLInputElement;
  const elements = fieldset.elements;
  const options = select.options!;
  expect([elements.length, options.length, options[0]?.id]).toEqual([2, 2, "a"]);
  resetRuntimeStats(true);
  // checked and selected change :checked, not the tree: the lists aren't read again.
  checkbox.checked = true;
  (options[1] as HTMLOptionElement).selected = true;
  expect([
    elements.length,
    options.length,
    select.selectedIndex,
    document.body.textContent
  ]).toEqual([2, 2, 1, "AB"]);
  expect(getRuntimeStats().nativeCalls.optionElementIds ?? 0).toBe(0);
  const option = document.createElement("option");
  option.textContent = "C";
  select.append(option);
  fieldset.append(document.createElement("textarea"));
  expect([elements.length, options.length, options[2], select.selectedIndex]).toEqual([
    3,
    3,
    option,
    1
  ]);
  option.selected = true;
  checkbox.checked = false;
  expect([
    select.selectedIndex,
    document.body.textContent,
    document.querySelectorAll(":checked").length
  ]).toEqual([2, "ABC", 1]);
});

it("reads an adopted input's type again in its new document", () => {
  const first = new Window('<input id="i">').document;
  const second = new Window("").document;
  const input = first.getElementById("i") as HTMLInputElement;
  // Put the first document's mutation version well ahead, then cache the type there.
  for (let i = 0; i < 50; i++) {
    first.body.setAttribute("data-step", String(i));
  }
  expect(input.type).toBe("text");
  const version = first._mutationVersion();
  second.body.append(second.adoptNode(input));
  input.setAttribute("type", "checkbox");
  // Versions count per document: reach the version the type was cached at.
  while (second._mutationVersion() < version) {
    second.body.setAttribute("data-step", String(second._mutationVersion()));
  }
  expect(second._mutationVersion()).toBe(version);
  expect(input.type).toBe("checkbox");
});

it("leaves script descendants out of an option's text for a required select", () => {
  // Chromium: the option's text skips script subtrees, so its value is "" and the
  // select is missing a value.
  const window = new Window(
    "<!doctype html><style>select:invalid{color:rgb(255,0,0)}</style>" +
      "<select id=s required><option><script type=text/x>x</script></option></select>" +
      "<select id=t required><option><svg><script>/*y*/</script></svg></option></select>"
  );
  const { document } = window;
  for (const id of ["s", "t"]) {
    const select = document.getElementById(id) as HTMLSelectElement;
    expect(select.options?.[0]?.value).toBe("");
    expect(select.validity?.valueMissing).toBe(true);
    expect(select.matches(":invalid")).toBe(true);
    expect(window.getComputedStyle(select).color).toBe("rgb(255, 0, 0)");
  }
});

it("treats same-named elements outside HTML as ordinary elements in forms, options and labels", () => {
  // Chromium 158: IsA<HTMLFormElement>, IsA<HTMLOptionElement> and so on, so an SVG form,
  // option, optgroup, select or label is walked through like a div.
  const window = new Window();
  const { document } = window;
  const svg = (name: string) => document.createElementNS("http://www.w3.org/2000/svg", name);

  const select = document.createElement("select") as HTMLSelectElement;
  const option = document.createElement("option") as HTMLOptionElement;
  select.append(svg("option"), option);
  const svgOptgroup = svg("optgroup");
  const optgroup = svgOptgroup.appendChild(document.createElement("optgroup"));
  const grouped = optgroup.appendChild(document.createElement("option")) as HTMLOptionElement;
  const svgSelect = svg("select");
  const inSvgSelect = svgSelect.appendChild(document.createElement("option")) as HTMLOptionElement;
  select.append(svgOptgroup, svgSelect);
  expect([...select.options!]).toEqual([option, grouped, inSvgSelect]);
  expect([inSvgSelect.index, grouped.index]).toEqual([2, 1]);
  inSvgSelect.selected = true;
  expect(select.selectedIndex).toBe(2);
  const disabledGroup = svg("optgroup");
  disabledGroup.setAttribute("disabled", "");
  const enabled = disabledGroup.appendChild(document.createElement("option"));
  const another = document.createElement("select") as HTMLSelectElement;
  another.append(disabledGroup, document.createElement("option"));
  expect(another.selectedIndex).toBe(0);
  expect(enabled.matches(":disabled")).toBe(false);
  const datalist = document.createElement("datalist");
  datalist.append(svg("option"));
  expect(datalist.options).toHaveLength(0);

  // A control below an SVG form belongs to the HTML form above it, named properties included.
  const form = document.body.appendChild(document.createElement("form")) as HTMLFormElement;
  expect(form.elements).toHaveLength(0);
  const svgForm = form.appendChild(svg("form"));
  const inner = document.createElement("input");
  inner.name = "inner";
  svgForm.append(inner);
  expect((form as unknown as Record<string, unknown>).inner).toBe(inner);
  const other = svg("form");
  const nested = other.appendChild(document.createElement("input"));
  nested.name = "nested";
  form.append(other);
  expect((form as unknown as Record<string, unknown>).nested).toBe(nested);
  expect([...form.elements!]).toEqual([inner, nested]);
  expect(nested.form).toBe(form);

  const control = document.body.appendChild(document.createElement("input"));
  control.id = "labelled";
  document.body.appendChild(svg("label")).setAttribute("for", "labelled");
  const wrapped = document.body
    .appendChild(svg("label"))
    .appendChild(document.createElement("input"));
  expect(control.labels).toHaveLength(0);
  expect(wrapped.labels).toHaveLength(0);

  // An SVG button inside a label isn't interactive content: clicking it activates the label.
  const label = document.body.appendChild(document.createElement("label"));
  const checkbox = label.appendChild(document.createElement("input")) as HTMLInputElement;
  checkbox.type = "checkbox";
  label.appendChild(svg("button")).dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  expect(checkbox.checked).toBe(true);
});

it("iterates FormData live with new pairs, as Chromium does", () => {
  const window = new Window();
  const formData = new window.FormData();
  formData.append("a", "1");
  formData.append("b", "2");

  const [pair] = formData.entries();
  pair[0] = "z";
  pair[1] = "y";
  expect(formData.get("z")).toBeNull();
  expect(formData.get("a")).toBe("1");

  const keys: string[] = [];
  for (const key of formData.keys()) {
    keys.push(key);
    if (keys.length === 1) {
      formData.append("c", "3");
    }
  }
  expect(keys).toEqual(["a", "b", "c"]);
  expect([...formData.values()]).toEqual(["1", "2", "3"]);
});

it("selecting an option updates only its own select, reading the multiple attribute", () => {
  const window = new Window();
  const select = window.document.createElement("select") as HTMLSelectElement;
  select.innerHTML =
    "<option>a</option><option selected>b</option><datalist><option id=d>c</option></datalist>";
  window.document.body.append(select);
  (select.querySelector("#d") as HTMLOptionElement).selected = true;
  expect([select.selectedIndex, select.options![1]!.selected]).toEqual([1, true]);

  const single = window.document.createElement("select") as HTMLSelectElement;
  single.innerHTML = "<option selected>a</option><option>b</option>";
  window.document.body.append(single);
  Object.defineProperty(single, "multiple", { get: () => true });
  single.options![1]!.selected = true;
  expect([single.options![0]!.selected, single.options![1]!.selected]).toEqual([false, true]);
  expect(single.selectedIndex).toBe(1);
});

// Measured in Chromium 158: a, area and URL-reflecting attributes resolve against the
// document's base URL, an empty attribute to that URL; action and formAction fall back to
// the document's URL (with its fragment) when missing or empty.
it("resolves form actions and hyperlinks against the base URL", () => {
  const window = new Window({ url: "https://example.test/dir/page.html#frag" });
  const { document } = window;
  document.head.innerHTML = `<base href="https://base.test/b/">`;
  document.body.innerHTML =
    `<form id=f action="act"><button id=b formaction="fa"></button></form><form id=g action=" "></form>` +
    `<a id=a href="x?q#h"></a><a id=e href=""></a><area id=r href="p"><img id=i src="">` +
    `<input id=n type=image src="i.png"><video id=v src=""></video><video id=w><source src=""></video>` +
    `<iframe id=fr src=""></iframe>`;
  const $ = (id: string) => document.getElementById(id) as unknown as Record<string, unknown>;
  const create = (name: string) =>
    document.createElement(name) as unknown as Record<string, unknown>;
  expect($("f").action).toBe("https://base.test/b/act");
  expect($("b").formAction).toBe("https://base.test/b/fa");
  expect($("g").action).toBe("https://example.test/dir/page.html#frag");
  expect(create("form").action).toBe("https://example.test/dir/page.html#frag");
  expect([$("a").host, $("a").pathname, $("a").origin]).toEqual([
    "base.test",
    "/b/x",
    "https://base.test"
  ]);
  expect([$("e").href, $("e").pathname]).toEqual(["https://base.test/b/", "/b/"]);
  expect([$("r").pathname, $("i").src]).toEqual(["/b/p", "https://base.test/b/"]);
  expect([create("a").href, create("img").src]).toEqual(["", ""]);
  expect($("n").src).toBe("https://base.test/b/i.png");
  // An empty src selects nothing: currentSrc stays "" and the frame is about:blank.
  expect([$("i").currentSrc, $("v").currentSrc, $("w").currentSrc]).toEqual(["", "", ""]);
  const frame = document.getElementById("fr") as unknown as { contentWindow: Window };
  expect(frame.contentWindow.location.href).toBe("about:blank");
  ($("a") as unknown as HTMLElement & { search: string }).search = "?z";
  expect(document.getElementById("a")!.getAttribute("href")).toBe("https://base.test/b/x?z#h");
});

// Mutation versions count per document, so a cache read in one document can't answer in
// another (Chromium has no cache: the moved button is always f1 of its own document).
it("recomputes a control's form owner and button type after it moves to another document", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = `<form id=f1></form><button id=b form=f1></button>`;
  const button = document.getElementById("b") as HTMLButtonElement;
  expect([button.form?.id, button.type]).toEqual(["f1", "submit"]);
  const other = document.implementation.createHTMLDocument("");
  other.body.innerHTML = `<form id=f1 class=other></form>`;
  other.body.appendChild(button);
  // Both caches are read at a version `document` reaches after the move back.
  type AnyDocument = typeof document;
  const version = (doc: AnyDocument) =>
    (doc as unknown as { _mutationVersion(): number })._mutationVersion();
  const bump = (doc: AnyDocument, to: number) => {
    const marker = doc.createComment("");
    while (version(doc) < to) {
      if (marker.parentNode) {
        marker.remove();
      } else {
        doc.body.append(marker);
      }
    }
  };
  bump(other, version(document) + 100);
  button.setAttribute("type", "reset");
  expect([button.form?.className, button.type]).toEqual(["other", "reset"]);
  const cached = version(other);
  button.removeAttribute("type");
  document.body.appendChild(button);
  bump(document, cached);
  expect(version(document)).toBe(cached);
  expect(button.form?.ownerDocument).toBe(document);
  expect(button.type).toBe("submit");
});

it("updates form named properties when a control's name or id changes", () => {
  const window = new Window(
    '<form><input name="a"><input name="shared"><input name="shared" id="b"><input></form>'
  );
  const { document } = window;
  const form = document.querySelector("form") as HTMLFormElement;
  const named = form as unknown as Record<string, unknown>;
  const [first, second, third, unnamed] = Array.from(form.elements) as HTMLInputElement[];
  expect(form.elements.length).toBe(4);

  // A control that had no name gains one.
  unnamed.setAttribute("name", "added");
  expect("added" in form).toBe(true);
  expect(named.added).toBe(unnamed);

  // A unique name moves to the new value.
  first.setAttribute("name", "renamed");
  expect("a" in form).toBe(false);
  expect(named.renamed).toBe(first);

  // A name another control still has stays.
  second.setAttribute("name", "moved");
  expect("shared" in form).toBe(true);
  expect(named.shared).toBe(third);

  // As does one the control keeps through its other attribute.
  third.setAttribute("id", "shared");
  third.setAttribute("name", "other");
  expect("shared" in form).toBe(true);
  expect("b" in form).toBe(false);
  expect(named.shared).toBe(third);

  // An image button isn't one of the form's controls, so its name names nothing.
  const image = document.createElement("input");
  image.type = "image";
  form.appendChild(image);
  form.elements;
  image.setAttribute("name", "image");
  expect("image" in form).toBe(false);

  // A name the form already has as a member is left alone.
  unnamed.setAttribute("name", "submit");
  expect(typeof named.submit).toBe("function");
  expect("added" in form).toBe(false);

  // Several changes between reads end where a full sync would.
  first.setAttribute("name", "x");
  second.setAttribute("id", "y");
  first.setAttribute("name", "z");
  expect("renamed" in form).toBe(false);
  expect("x" in form).toBe(false);
  expect(named.y).toBe(second);
  expect(named.z).toBe(first);
});

it("keeps matches() results apart between documents", () => {
  const window = new Window('<div class="a"></div>');
  const parser = new window.DOMParser();
  const first = parser.parseFromString('<div class="b"></div>', "text/html");
  const second = parser.parseFromString('<div class="a"></div>', "text/html");
  const own = window.document.querySelector("div") as Element;
  const firstDiv = first.querySelector("div") as Element;
  const secondDiv = second.querySelector("div") as Element;
  // The documents' first divs can share a node id; results stay with their document.
  expect(own.matches(".a")).toBe(true);
  expect(firstDiv.matches(".a")).toBe(false);
  expect(secondDiv.matches(".a")).toBe(true);
  expect(own.matches(".a")).toBe(true);
  firstDiv.className = "a";
  expect(firstDiv.matches(".a")).toBe(true);
  expect(secondDiv.matches(".a")).toBe(true);
  secondDiv.className = "b";
  expect(secondDiv.matches(".a")).toBe(false);
  expect(firstDiv.matches(".a")).toBe(true);
});
