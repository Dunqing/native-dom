import { expect, it } from "vite-plus/test";
import { HTMLElement, Window } from "./index.js";

it("matches :state() and :dir() from runtime state, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  class Toggle extends window.HTMLElement {
    internals = this.attachInternals();
  }
  window.customElements.define("x-toggle", Toggle);
  const toggle = new Toggle();
  document.body.append(toggle);
  expect(document.querySelector(":state(on)")).toBeNull();
  toggle.internals.states.add("on");
  // Chromium accepts any string as a state.
  toggle.internals.states.add("two words");
  expect(document.querySelector(":state(on)")).toBe(toggle);
  expect(toggle.matches(":state(two\\ words)")).toBe(true);
  expect(toggle.matches(":state(ON)")).toBe(false);
  toggle.internals.states.delete("on");
  expect(toggle.matches(":state(on)")).toBe(false);
  toggle.internals.states.clear();
  expect(toggle.matches(":state(two\\ words)")).toBe(false);

  // dir=auto reads an input's current value, in or out of the document.
  const input = document.createElement("input");
  input.setAttribute("dir", "auto");
  expect(input.matches(":dir(ltr)")).toBe(true);
  input.value = "\u05EA";
  expect(input.matches(":dir(rtl)")).toBe(true);
  document.body.append(input);
  input.value = "abc";
  expect(document.querySelector("input:dir(rtl)")).toBeNull();
  input.value = "\u05EA";
  expect(document.querySelector("input:dir(rtl)")).toBe(input);
});

it("supports form-associated custom element internals", () => {
  const window = new Window();

  class FieldElement extends window.HTMLElement {
    static formAssociated = true;
    internals: InstanceType<typeof window.ElementInternals>;

    constructor() {
      super();
      this.internals = this.attachInternals();
    }
  }

  window.customElements.define("x-field", FieldElement);
  const form = window.document.createElement("form");
  form.innerHTML = '<input name="before" value="1"><x-field name="custom"></x-field>';
  window.document.body.appendChild(form);
  const field = form.querySelector("x-field") as FieldElement;

  expect(field.internals).toBeInstanceOf(window.ElementInternals);
  // The element itself has no form members; its internals report them.
  expect("form" in field).toBe(false);
  expect(field.internals.form).toBe(form);
  expect(form.elements?.namedItem("custom")).toBe(field);
  expect(field.internals.states).toBeInstanceOf(window.CustomStateSet);
  field.internals.states.add("ready");
  expect(field.internals.states.has("ready")).toBe(true);
  // Chromium accepts any string as a custom state.
  field.internals.states.add("bad state");
  expect(field.internals.states.has("bad state")).toBe(true);
  (field.internals as unknown as { ariaLabel: string | null; role: string | null }).ariaLabel =
    "Custom field";
  (field.internals as unknown as { ariaLabel: string | null; role: string | null }).role =
    "textbox";
  expect(
    (field.internals as unknown as { ariaLabel: string | null; role: string | null }).ariaLabel
  ).toBe("Custom field");
  expect(
    (field.internals as unknown as { ariaLabel: string | null; role: string | null }).role
  ).toBe("textbox");
  const label = window.document.createElement("span");
  const description = window.document.createElement("span");
  // Explicitly set elements count while they share the field's tree.
  form.append(label, description);
  const references = field.internals as unknown as {
    ariaActiveDescendantElement: HTMLElement | null;
    ariaDescribedByElements: HTMLElement[] | null;
  };
  references.ariaActiveDescendantElement = label;
  references.ariaDescribedByElements = [label, description];
  expect(references.ariaActiveDescendantElement).toBe(label);
  expect(references.ariaDescribedByElements).toEqual([label, description]);
  // The same frozen array while its contents stay the same.
  expect(references.ariaDescribedByElements).toBe(references.ariaDescribedByElements);
  references.ariaDescribedByElements = null;
  expect(references.ariaDescribedByElements).toBeNull();
  expect(field.getAttribute("aria-label")).toBeNull();

  field.internals.setFormValue("value");
  expect([...new window.FormData(form).entries()]).toEqual([
    ["before", "1"],
    ["custom", "value"]
  ]);

  field.internals.setValidity({ valueMissing: true }, "Required");
  expect(field.internals.validity.valueMissing).toBe(true);
  expect(field.internals.validationMessage).toBe("Required");
  expect(field.internals.checkValidity()).toBe(false);
  expect(form.checkValidity()).toBe(false);
  field.internals.setValidity();
  expect(form.checkValidity()).toBe(true);
});

it("converts setValidity flags as a WebIDL dictionary and checks the anchor", () => {
  const window = new Window();

  class CustomField extends window.HTMLElement {
    static formAssociated = true;
    internals = this.attachInternals();
  }

  window.customElements.define("custom-field", CustomField);
  const field = window.document.createElement("custom-field") as CustomField;
  window.document.body.append(field);

  // Members that aren't ValidityStateFlags flags are ignored (Chromium), so
  // {valid: true} sets no flag and needs no message.
  field.internals.setValidity({ valid: true } as ValidityStateFlags);
  expect(field.internals.validity.valid).toBe(true);
  expect(field.internals.validationMessage).toBe("");
  field.internals.setValidity(
    { valid: false, valueMissing: 1 } as unknown as ValidityStateFlags,
    "Required"
  );
  expect(field.internals.validity.valueMissing).toBe(true);
  expect(field.internals.validationMessage).toBe("Required");
  field.internals.setValidity(null as unknown as ValidityStateFlags);
  expect(field.internals.validity.valid).toBe(true);
  expect(() => field.internals.setValidity(1 as unknown as ValidityStateFlags)).toThrow(TypeError);

  const child = window.document.createElement("span");
  field.attachShadow({ mode: "open" }).append(child);
  field.internals.setValidity({ customError: true }, "Bad", child);
  field.internals.setValidity({ customError: true }, "Bad", field);
  expect(() =>
    field.internals.setValidity({ customError: true }, "Other", window.document.body)
  ).toThrow(expect.objectContaining({ name: "NotFoundError" }));
  // The failed call left the earlier state unchanged.
  expect(field.internals.validationMessage).toBe("Bad");
  const foreign = window.document.createElementNS("urn:x", "foo");
  field.append(foreign);
  expect(() =>
    field.internals.setValidity({ customError: true }, "Bad", foreign as unknown as HTMLElement)
  ).toThrow(TypeError);
});

it("returns one live ElementInternals.validity", () => {
  const window = new Window();

  class CustomField extends window.HTMLElement {
    static formAssociated = true;
    internals = this.attachInternals();
  }

  window.customElements.define("custom-field", CustomField);
  const field = window.document.createElement("custom-field") as CustomField;
  const validity = field.internals.validity;
  expect(field.internals.validity).toBe(validity);
  expect(validity.valid).toBe(true);
  field.internals.setValidity({ tooLong: true }, "Too long");
  expect(validity.tooLong).toBe(true);
  expect(validity.valid).toBe(false);
  field.internals.setValidity({});
  expect(validity.tooLong).toBe(false);
  expect(validity.valid).toBe(true);
  // Attributes are prototype getters, as WebIDL defines them.
  expect(Object.keys(validity)).toEqual([]);
});

it("throws NotSupportedError from form members of non-form-associated internals", () => {
  const window = new Window();

  class PlainElement extends window.HTMLElement {
    internals = this.attachInternals();
  }

  window.customElements.define("plain-element", PlainElement);
  const { internals } = window.document.createElement("plain-element") as PlainElement;
  const notSupported = expect.objectContaining({ name: "NotSupportedError" });
  expect(() => internals.form).toThrow(notSupported);
  expect(() => internals.labels).toThrow(notSupported);
  expect(() => internals.validity).toThrow(notSupported);
  expect(() => internals.validationMessage).toThrow(notSupported);
  expect(() => internals.willValidate).toThrow(notSupported);
  expect(() => internals.checkValidity()).toThrow(notSupported);
  expect(() => internals.reportValidity()).toThrow(notSupported);
  expect(() => internals.setFormValue("")).toThrow(notSupported);
  expect(() => internals.setValidity({})).toThrow(notSupported);
  // Argument conversion comes first, so a bad anchor is still a TypeError.
  expect(() =>
    internals.setValidity({}, "", window.document.createElementNS("urn:x", "foo") as never)
  ).toThrow(TypeError);
  // Members that don't need form association keep working.
  internals.states.add("on");
  expect(internals.states.has("on")).toBe(true);
});

it("keeps form named properties live for form-associated custom elements", () => {
  const window = new Window();

  class CustomField extends window.HTMLElement {
    static formAssociated = true;

    constructor() {
      super();
      this.attachInternals();
    }
  }

  window.customElements.define("custom-field", CustomField);
  const form = window.document.createElement("form");
  const first = window.document.createElement("custom-field") as CustomField;
  const second = window.document.createElement("custom-field") as CustomField;

  first.setAttribute("name", "field");
  second.setAttribute("name", "field");
  form.append(first, second);
  window.document.body.appendChild(form);

  const fields = (form as unknown as Record<string, CustomField[]>).field;
  expect(fields).toBeInstanceOf(window.RadioNodeList);
  expect([...fields]).toEqual([first, second]);
  expect(form.elements?.namedItem("field")).toBeInstanceOf(window.RadioNodeList);

  first.setAttribute("name", "primary");
  expect((form as unknown as Record<string, CustomField>).primary).toBe(first);
  expect((form as unknown as Record<string, CustomField>).field).toBe(second);

  second.setAttribute("id", "secondary");
  expect((form as unknown as Record<string, CustomField>).secondary).toBe(second);
  second.remove();
  expect((form as unknown as Record<string, unknown>).field).toBeUndefined();
  expect((form as unknown as Record<string, unknown>).secondary).toBeUndefined();
});

it("validates form-associated custom elements as Chromium does", () => {
  const window = new Window();
  const { document } = window;

  class CustomField extends window.HTMLElement {
    static formAssociated = true;
    internals = this.attachInternals();
  }

  window.customElements.define("custom-field", CustomField);
  document.body.innerHTML =
    '<form><fieldset><custom-field></custom-field></fieldset><input type="submit"></form>';
  const form = document.querySelector("form") as HTMLElement & {
    checkValidity(): boolean;
    reportValidity(): boolean;
  };
  const fieldset = document.querySelector("fieldset") as HTMLElement;
  const field = document.querySelector("custom-field") as CustomField;

  // willValidate follows the barring rules: disabled, readonly, inside a datalist.
  expect(field.internals.willValidate).toBe(true);
  field.setAttribute("readonly", "");
  expect(field.internals.willValidate).toBe(false);
  field.removeAttribute("readonly");
  fieldset.setAttribute("disabled", "");
  expect(field.internals.willValidate).toBe(false);
  fieldset.removeAttribute("disabled");

  // setValidity() normalizes newlines in the message.
  field.internals.setValidity({ customError: true }, "a\rb\r\nc");
  expect(field.internals.validationMessage).toBe("a\nb\nc");

  // :valid and :invalid on the control, its form and its fieldset.
  expect(field.matches(":invalid")).toBe(true);
  expect(form.matches(":invalid")).toBe(true);
  expect(fieldset.matches(":invalid")).toBe(true);
  field.setAttribute("readonly", "");
  expect(field.matches(":invalid, :valid")).toBe(false);
  expect(form.matches(":valid")).toBe(true);
  field.removeAttribute("readonly");
  field.internals.setValidity({});
  expect(field.matches(":valid")).toBe(true);
  expect(form.matches(":valid")).toBe(true);

  // invalid doesn't bubble; reportValidity() focuses the anchor when not canceled.
  const anchor = document.createElement("input");
  field.attachShadow({ mode: "open" }).append(anchor);
  field.internals.setValidity({ valueMissing: true }, "Required", anchor);
  const invalid: Array<[EventTarget | null, boolean]> = [];
  field.addEventListener("invalid", (event) => invalid.push([event.target, event.bubbles]));
  form.addEventListener("invalid", () => invalid.push([form, true]));
  expect(form.checkValidity()).toBe(false);
  expect(document.activeElement).toBe(document.body);
  expect(field.internals.reportValidity()).toBe(false);
  expect(field.shadowRoot?.activeElement).toBe(anchor);
  anchor.blur();
  let submitted = 0;
  form.addEventListener("submit", (event) => {
    submitted++;
    event.preventDefault();
  });
  (document.querySelector("input[type=submit]") as HTMLElement).click();
  expect(submitted).toBe(0);
  expect(field.shadowRoot?.activeElement).toBe(anchor);
  expect(invalid).toEqual([
    [field, false],
    [field, false],
    [field, false]
  ]);

  // A canceled invalid event leaves focus alone.
  anchor.blur();
  field.addEventListener("invalid", (event) => event.preventDefault());
  expect(form.reportValidity()).toBe(false);
  expect(field.shadowRoot?.activeElement).toBeNull();
});

it("runs formDisabledCallback and formResetCallback as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const calls: unknown[] = [];

  class CustomField extends window.HTMLElement {
    static formAssociated = true;
    internals = this.attachInternals();
    formDisabledCallback(disabled: boolean) {
      calls.push(disabled);
    }
    formResetCallback() {
      calls.push("reset");
    }
  }

  // An upgrade of a disabled element reports it.
  document.body.innerHTML =
    "<form><fieldset><custom-field disabled></custom-field></fieldset></form>";
  window.customElements.define("custom-field", CustomField);
  const form = document.querySelector("form") as HTMLElement & { reset(): void };
  const fieldset = document.querySelector("fieldset") as HTMLElement;
  const field = document.querySelector("custom-field") as CustomField;
  expect(calls).toEqual([true]);

  field.removeAttribute("disabled");
  // No change while a fieldset disables it.
  fieldset.setAttribute("disabled", "");
  field.setAttribute("disabled", "");
  field.removeAttribute("disabled");
  fieldset.removeAttribute("disabled");
  // Insertion into and removal from a disabled fieldset.
  field.remove();
  fieldset.setAttribute("disabled", "");
  fieldset.append(field);
  document.body.append(field);
  expect(calls).toEqual([true, false, true, false, true, false]);

  form.append(field);
  form.reset();
  expect(calls.at(-1)).toBe("reset");
});

it("enumerates ValidityState flags in IDL order", () => {
  const window = new Window();
  const input = window.document.createElement("input");
  const keys: string[] = [];
  for (const key in input.validity) {
    keys.push(key);
  }
  expect(keys).toEqual([
    "valueMissing",
    "typeMismatch",
    "patternMismatch",
    "tooLong",
    "tooShort",
    "rangeUnderflow",
    "rangeOverflow",
    "stepMismatch",
    "badInput",
    "customError",
    "valid"
  ]);
});
