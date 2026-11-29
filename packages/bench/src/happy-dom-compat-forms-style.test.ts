import { describe, expect, it } from "vite-plus/test";
import {
  compareWithHappyDom,
  compareWithHappyDomAsync,
  createHappyWindow,
  createNativeWindow,
  type WindowLike
} from "./happy-dom-compat-helpers.js";

describe("happy-dom selected forms and style compatibility", () => {
  it("matches attributes, classList, dataset, and form basics", () => {
    compareWithHappyDom((window) => {
      const element = window.document.createElement("div");
      const input = window.document.createElement("input");
      const button = window.document.createElement("button");

      element.className = "panel selected";
      element.classList.add("active", "panel");
      element.classList.remove("selected");
      element.classList.toggle("active");
      element.classList.toggle("forced", true);
      element.dataset.userId = "42";
      element.setAttribute("data-mode", "test");
      input.value = "Ada";
      input.checked = true;
      button.disabled = true;

      return {
        className: element.className,
        classList: [...element.classList],
        datasetUserId: element.dataset.userId,
        datasetMode: element.dataset.mode,
        datasetKeys: Object.keys(element.dataset).sort(),
        hasDataUserId: element.hasAttribute("data-user-id"),
        value: input.value,
        checked: input.checked,
        disabled: button.disabled
      };
    });
  });

  it("matches label associations, form properties, and focus events", () => {
    compareWithHappyDom((window) => {
      window.document.body.innerHTML =
        '<label for="name">Name</label><input id="name" value="Ada"><input id="agree" checked>';
      const name = window.document.getElementById("name");
      const label = window.document.querySelector("label");
      const calls: string[] = [];

      name.addEventListener("focus", (event: any) => {
        calls.push(`${event.type}:${event.bubbles}:${window.document.activeElement === name}`);
      });
      name.addEventListener("focusin", (event: any) => {
        calls.push(`${event.type}:${event.bubbles}:${window.document.activeElement === name}`);
      });
      name.addEventListener("blur", (event: any) => {
        calls.push(`${event.type}:${event.bubbles}:${window.document.activeElement === name}`);
      });
      name.addEventListener("focusout", (event: any) => {
        calls.push(`${event.type}:${event.bubbles}:${window.document.activeElement === name}`);
      });

      name.type = "email";
      name.name = "contact";
      name.placeholder = "name@example.com";
      name.required = true;
      name.readOnly = true;
      name.focus();
      name.blur();

      return {
        type: name.type,
        name: name.name,
        placeholder: name.placeholder,
        value: name.value,
        required: name.required,
        readOnly: name.readOnly,
        htmlFor: label.htmlFor,
        control: label.control?.id,
        labels: [...(name.labels ?? [])].map((currentLabel: any) => currentLabel.textContent),
        activeElement: window.document.activeElement?.nodeName,
        calls
      };
    });
  });

  it("matches form ownership, select options, and submit/reset events", () => {
    compareWithHappyDom((window) => {
      window.document.body.innerHTML =
        '<form id="profile"><input id="name" name="name" value="Ada"><input id="agree" type="checkbox" checked><textarea id="bio">Hello</textarea><select id="role"><option value="dev">Developer</option><option selected>Manager</option></select><button type="submit">Save</button></form>';
      const form = window.document.getElementById("profile");
      const name = window.document.getElementById("name");
      const agree = window.document.getElementById("agree");
      const bio = window.document.getElementById("bio");
      const role = window.document.getElementById("role");
      const calls: string[] = [];

      form.addEventListener("submit", (event: any) => {
        calls.push(`${event.type}:${event.bubbles}:${event.cancelable}`);
        event.preventDefault();
      });
      form.addEventListener("reset", (event: any) => {
        calls.push(`${event.type}:${event.bubbles}:${event.cancelable}`);
      });

      name.value = "Grace";
      agree.checked = false;
      bio.value = "Updated";
      role.value = "dev";
      form.requestSubmit();
      form.reset();

      return {
        form: name.form === form,
        elements: [...form.elements].map((element: any) => element.id),
        defaultValue: name.defaultValue,
        value: name.value,
        defaultChecked: agree.defaultChecked,
        checked: agree.checked,
        textAreaValue: bio.value,
        selectValue: role.value,
        selectedIndex: role.selectedIndex,
        options: [...role.options].map((option: any) => [
          option.value,
          option.text,
          option.selected
        ]),
        calls
      };
    });
  });

  it("matches FormData and basic constraint validation", () => {
    compareWithHappyDom((window) => {
      window.document.body.innerHTML =
        '<form id="profile"><input id="name" name="name" value="Ada" required><input name="skip" value="x" disabled><input name="agree" type="checkbox" checked><input name="off" type="checkbox"><textarea name="bio">Hello</textarea><select name="role"><option value="dev">Developer</option><option selected>Manager</option></select><button type="submit" name="button" value="save">Save</button></form><input id="external" form="profile" name="external" value="42">';
      const form = window.document.getElementById("profile");
      const name = window.document.getElementById("name");
      const calls: string[] = [];
      const formData = new window.FormData(form);

      form.addEventListener("submit", (event: any) => {
        calls.push(
          `${event.type}:${event instanceof window.SubmitEvent}:${event.defaultPrevented}`
        );
      });

      formData.append("name", "Grace");
      formData.set("bio", "Updated");
      formData.delete("role");

      name.value = "";
      const invalid = {
        willValidate: name.willValidate,
        valid: name.validity.valid,
        valueMissing: name.validity.valueMissing,
        // happy-dom's message is empty; native-dom gives Chromium's, checked below.
        controlCheck: name.checkValidity(),
        formCheck: form.checkValidity(),
        report: form.reportValidity()
      };
      form.requestSubmit();
      name.value = "Ada";
      name.setCustomValidity("bad");
      const custom = {
        customError: name.validity.customError,
        valid: name.validity.valid,
        message: name.validationMessage,
        formCheck: form.checkValidity()
      };
      name.setCustomValidity("");
      form.requestSubmit();

      return {
        elements: [...form.elements].map((element: any) => element.id || element.name),
        entries: [...formData.entries()],
        getName: formData.get("name"),
        getAllName: formData.getAll("name"),
        hasRole: formData.has("role"),
        invalid,
        custom,
        calls
      };
    });
  });

  it("gives Chromium's validation message where happy-dom gives none", () => {
    const window = createNativeWindow();
    window.document.body.innerHTML = "<input required>";
    const input = window.document.querySelector("input");
    expect(input.validationMessage).toBe("Please fill out this field.");
  });

  it("matches inline style, attributes collections, and character data accessors", () => {
    compareWithHappyDom((window) => {
      const element = window.document.createElement("button");
      const text = window.document.createTextNode("Save");
      const comment = window.document.createComment("marker");
      const parent = window.document.createElement("section");
      const child = window.document.createElement("span");
      const div = window.document.createElement("div");
      const input = window.document.createElement("input");

      element.hidden = true;
      element.style.display = "none";
      element.style.setProperty("background-color", "red");
      element.appendChild(text);
      parent.style.visibility = "hidden";
      parent.appendChild(child);
      window.document.body.appendChild(parent);
      window.document.body.appendChild(div);
      window.document.body.appendChild(input);

      return {
        hidden: element.hidden,
        styleAttribute: element.getAttribute("style"),
        cssText: element.style.cssText,
        backgroundColor: element.style.getPropertyValue("background-color"),
        attrNodeValue: element.getAttributeNode("style")?.value,
        attributes: [...element.attributes].map((attribute: any) => [
          attribute.name,
          attribute.value
        ]),
        childNodeZeroData: element.childNodes[0].data,
        childNodesForEach: (() => {
          const values: string[] = [];
          element.childNodes.forEach((node: any) => values.push(node.data));
          return values;
        })(),
        defaultDisplay: window.getComputedStyle(div).display,
        inputDisplay: window.getComputedStyle(input).display,
        inheritedVisibility: window.getComputedStyle(child).visibility,
        textData: text.data,
        commentData: comment.data
      };
    });
  });

  it("clears a deleted rule's parentStyleSheet, as Chromium does", () => {
    const window = createNativeWindow();
    const sheet = new window.CSSStyleSheet();
    sheet.insertRule("body { color: red; }");
    const rule = sheet.cssRules[0];
    sheet.deleteRule(0);
    expect(rule.parentStyleSheet).toBeNull();
  });

  it("matches basic CSSStyleSheet and style element behavior", () => {
    compareWithHappyDom((window) => {
      const sheet = new window.CSSStyleSheet();
      const firstIndex = sheet.insertRule("body { color: red; margin: 1px; }");
      const firstRule = sheet.cssRules[0];
      const secondIndex = sheet.insertRule("main { display: block; }", 1);

      sheet.deleteRule(0);

      // With an index: without one, Chromium (and native-dom) insert at the start and
      // happy-dom appends.
      const mediaIndex = sheet.insertRule("@media screen { p { display: none; } }", 1);
      const mediaRule = sheet.cssRules[mediaIndex];
      const style = window.document.createElement("style");
      const detachedSheet = style.sheet;

      style.textContent = "h1 { color: blue; }\np { display: none; }";
      window.document.head.appendChild(style);

      const attachedSheet = style.sheet;
      const documentSheet = window.document.styleSheets[0];
      const initialStyleRules = [...attachedSheet.cssRules].map((rule: any) => rule.cssText);

      style.textContent = "section { visibility: hidden; }";
      const updatedStyleRules = [...style.sheet.cssRules].map((rule: any) => rule.cssText);
      style.remove();

      return {
        firstIndex,
        firstInstance: firstRule instanceof window.CSSStyleRule,
        firstType: firstRule.type,
        styleRuleType: window.CSSRule.STYLE_RULE,
        // Deleting a rule clears its parentStyleSheet in Chromium (and native-dom), as the
        // CSSOM requires; happy-dom keeps it. The rule left its sheet either way.
        firstParentSheet:
          firstRule.parentStyleSheet === sheet || firstRule.parentStyleSheet === null,
        firstParentRule: firstRule.parentRule,
        firstSelector: firstRule.selectorText,
        firstCssText: firstRule.cssText,
        firstStyleText: firstRule.style.cssText,
        firstColor: firstRule.style.color,
        firstMargin: firstRule.style.margin,
        firstStyleParentRule: firstRule.style.parentRule === firstRule,
        secondIndex,
        afterDeleteRules: [...sheet.cssRules].map((rule: any) => rule.cssText),
        mediaInstance: mediaRule instanceof window.CSSMediaRule,
        mediaType: mediaRule.type,
        mediaRuleType: window.CSSRule.MEDIA_RULE,
        mediaCondition: mediaRule.conditionText,
        mediaChildParent: mediaRule.cssRules[0].parentRule === mediaRule,
        mediaChildParentSheet: mediaRule.cssRules[0].parentStyleSheet === sheet,
        styleInstance: style instanceof window.HTMLStyleElement,
        detachedSheet,
        documentStyleSheetsLength: window.document.styleSheets.length,
        styleSheetIdentity: attachedSheet === documentSheet,
        initialStyleRules,
        updatedStyleRules,
        styleSheetsAfterRemove: window.document.styleSheets.length,
        detachedAfterRemove: style.sheet
      };
    });
  });

  it("matches URL constructors and blob object URL basics", () => {
    compareWithHappyDom((window) => {
      const url = new window.URL("/items?filter=all", "https://example.test/base");
      const params = new window.URLSearchParams("a=1&a=2");
      const blob = new window.Blob(["hello"], { type: "text/plain" });
      const firstObjectUrl = window.URL.createObjectURL(blob);
      const secondObjectUrl = window.URL.createObjectURL(blob);
      const firstRevoke = window.URL.revokeObjectURL(firstObjectUrl);
      const secondRevoke = window.URL.revokeObjectURL(firstObjectUrl);
      const file = new window.File(["abc"], "a.txt", {
        lastModified: 123,
        type: "text/plain"
      });

      return {
        href: url.href,
        origin: url.origin,
        pathname: url.pathname,
        search: url.search,
        searchParam: url.searchParams.get("filter"),
        allParams: params.getAll("a"),
        blobSize: blob.size,
        blobType: blob.type,
        firstObjectUrlPrefix: firstObjectUrl.startsWith("blob:"),
        secondObjectUrlPrefix: secondObjectUrl.startsWith("blob:"),
        objectUrlsDiffer: firstObjectUrl !== secondObjectUrl,
        firstRevoke,
        secondRevoke,
        fileInstance: file instanceof window.File,
        fileBlobInstance: file instanceof window.Blob,
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        fileLastModified: file.lastModified
      };
    });
  });
});
