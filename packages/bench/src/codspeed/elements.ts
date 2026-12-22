// Custom elements and form controls.
import type { HTMLFormElement as NativeHTMLFormElement } from "@native-dom/runtime";
import { benchEach, byId, closeWindow, consume, NativeWindow } from "./shared.js";

let parsedRows = "";
for (let index = 0; index < 50; index++) {
  parsedRows += `<x-row value="${index}"></x-row>`;
}
const customElementsHtml = `<main id="app">${parsedRows}</main>`;
const rowValues = Array.from({ length: 50 }, (_, index) => `${index}`);

function signupForm(index: number): string {
  return `<form id="form${index}">
    <label for="name${index}">Name</label><input id="name${index}" name="name" required minlength="3">
    <label for="email${index}">Email</label><input id="email${index}" name="email" type="email" required>
    <label><input id="terms${index}" name="terms" type="checkbox" value="yes" required> Accept</label>
    <select id="plan${index}" name="plan" required>
      <option value="">Choose a plan</option><option value="free">Free</option><option value="pro">Pro</option>
    </select>
    <textarea name="notes">Notes</textarea>
    <button id="submit${index}">Sign up</button>
  </form>`;
}
const formCount = 10;
const formsHtml = Array.from({ length: formCount }, (_, index) => signupForm(index)).join("");

export function elementBenchmarks(): void {
  // A registry takes a name once, so each call gets a fresh window.
  benchEach(
    "custom elements define, upgrade, create and lifecycle callbacks",
    { setup: () => ({ window: new NativeWindow(customElementsHtml) }), teardown: closeWindow },
    ({ window }) => {
      class Row extends window.HTMLElement {
        static observedAttributes = ["value"];
        connectedCallback() {
          consume(1);
        }
        disconnectedCallback() {
          consume(1);
        }
        attributeChangedCallback(_name: string, _old: string | null, value: string | null) {
          consume(value?.length ?? 0);
        }
      }
      const document = window.document;
      const app = document.getElementById("app")!;
      // Upgrades the 50 parsed rows: attributeChanged for value, then connected.
      window.customElements.define("x-row", Row);
      const created = [];
      for (const value of rowValues) {
        const row = document.createElement("x-row");
        row.setAttribute("value", value);
        app.appendChild(row);
        created.push(row);
      }
      for (const row of created) {
        row.setAttribute("value", "changed");
        row.remove();
      }
    }
  );

  // The steps a Testing Library test takes on a sign-up form, ten times: an empty submit that
  // fails validation, then filling each control, submitting and reading the entries.
  benchEach(
    "form flow focus, checkbox, select, validated submit and FormData",
    {
      setup: () => {
        const window = new NativeWindow(formsHtml);
        const document = window.document;
        const forms = Array.from({ length: formCount }, (_, index) => ({
          form: document.getElementById(`form${index}`) as NativeHTMLFormElement,
          name: byId(window, `name${index}`) as HTMLInputElement,
          email: byId(window, `email${index}`) as HTMLInputElement,
          terms: byId(window, `terms${index}`) as HTMLInputElement,
          plan: byId(window, `plan${index}`) as HTMLSelectElement,
          submit: byId(window, `submit${index}`) as HTMLButtonElement
        }));
        // Listeners on the document, as React's root listeners are; invalid doesn't bubble.
        for (const type of ["input", "change", "focusin", "focusout", "click"]) {
          document.addEventListener(type, () => {
            consume(1);
          });
        }
        document.addEventListener("invalid", () => consume(1), { capture: true });
        document.addEventListener("submit", (event) => {
          event.preventDefault();
        });
        return { window, forms };
      },
      teardown: closeWindow
    },
    ({ window, forms }) => {
      for (const { form, name, email, terms, plan, submit } of forms) {
        submit.click();
        name.focus();
        name.value = "Ada Lovelace";
        name.dispatchEvent(new window.InputEvent("input", { bubbles: true }));
        email.focus();
        email.value = "ada@example.com";
        email.dispatchEvent(new window.InputEvent("input", { bubbles: true }));
        terms.click();
        plan.focus();
        plan.value = "pro";
        plan.dispatchEvent(new window.Event("input", { bubbles: true }));
        plan.dispatchEvent(new window.Event("change", { bubbles: true }));
        submit.click();
        let entries = 0;
        for (const [, value] of new window.FormData(form)) {
          entries += typeof value === "string" ? value.length : 1;
        }
        consume(entries);
      }
    }
  );
}
