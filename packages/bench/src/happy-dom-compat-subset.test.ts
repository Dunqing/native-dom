import { Window as HappyWindow } from "happy-dom";
import { describe, expect, it } from "vitest";
import { Window as NativeWindow } from "@native-dom/runtime";

// Selected compatibility checks derived from happy-dom's MIT-licensed suite.
// Upstream: https://github.com/capricorn86/happy-dom
// Pinned commit: cd6f87ff6bcf9636294272e49c8265d12d8439ec

type WindowLike = {
  AbortController: any;
  Blob: any;
  CustomEvent: any;
  document: any;
  ClipboardEvent: any;
  CSSMediaRule: any;
  CSSRule: any;
  CSSStyleRule: any;
  CSSStyleSheet: any;
  CustomElementRegistry: any;
  customElements: any;
  DataTransfer: any;
  DOMParser: any;
  Event: any;
  fetch: any;
  File: any;
  FocusEvent: any;
  FormData: any;
  Headers: any;
  getComputedStyle: any;
  HTMLElement: any;
  HTMLImageElement: any;
  HTMLLinkElement: any;
  HTMLScriptElement: any;
  HTMLStyleElement: any;
  HTMLTableCellElement: any;
  HTMLTableElement: any;
  HTMLTableRowElement: any;
  HTMLTableSectionElement: any;
  Image: any;
  InputEvent: any;
  KeyboardEvent: any;
  MouseEvent: any;
  MutationObserver: any;
  navigator: any;
  Node: any;
  NodeFilter: any;
  PointerEvent: any;
  Request: any;
  Response: any;
  ShadowRoot: any;
  SubmitEvent: any;
  Touch: any;
  TouchEvent: any;
  UIEvent: any;
  URL: any;
  URLSearchParams: any;
  XMLSerializer: any;
};

function createNativeWindow(html = ""): WindowLike {
  return new NativeWindow(html) as WindowLike;
}

function createHappyWindow(html = ""): WindowLike {
  const window = new HappyWindow() as unknown as WindowLike;
  window.document.body.innerHTML = html;
  return window;
}

function compareWithHappyDom<T>(scenario: (window: WindowLike) => T): void {
  expect(scenario(createNativeWindow())).toEqual(scenario(createHappyWindow()));
}

async function compareWithHappyDomAsync<T>(
  scenario: (window: WindowLike) => T | Promise<T>
): Promise<void> {
  expect(await scenario(createNativeWindow())).toEqual(await scenario(createHappyWindow()));
}

describe("happy-dom selected compatibility subset", () => {
  it("matches body parsing, serialization, and query selectors", () => {
    const html = "<main id='app'><p class='item'>A</p><p class='item'>B</p></main>";

    expect(
      ((window: WindowLike) => {
        window.document.body.innerHTML = html;
        const app = window.document.getElementById("app");
        return {
          bodyHTML: window.document.body.innerHTML,
          firstItemText: window.document.querySelector(".item")?.textContent,
          itemTexts: [...window.document.querySelectorAll(".item")].map(
            (item: any) => item.textContent
          ),
          appText: app?.textContent
        };
      })(createNativeWindow())
    ).toEqual(
      ((window: WindowLike) => {
        window.document.body.innerHTML = html;
        const app = window.document.getElementById("app");
        return {
          bodyHTML: window.document.body.innerHTML,
          firstItemText: window.document.querySelector(".item")?.textContent,
          itemTexts: [...window.document.querySelectorAll(".item")].map(
            (item: any) => item.textContent
          ),
          appText: app?.textContent
        };
      })(createHappyWindow())
    );
  });

  it("matches parser-created template content", () => {
    compareWithHappyDom((window) => {
      window.document.body.innerHTML =
        '<template id="tpl"><button id="save">Save</button><span>Next</span></template>';
      const template = window.document.getElementById("tpl");
      const deepClone = template.cloneNode(true);
      const shallowClone = template.cloneNode(false);

      return {
        childCount: template.childNodes.length,
        innerHTML: template.innerHTML,
        outerHTML: template.outerHTML,
        textContent: template.textContent,
        contentText: template.content.textContent,
        contentChildren: [...template.content.childNodes].map(
          (node: any) => node.outerHTML ?? node.textContent
        ),
        docFindsSave: window.document.getElementById("save") !== null,
        docQueriesSave: window.document.querySelector("#save") !== null,
        deepCloneHTML: deepClone.innerHTML,
        shallowCloneHTML: shallowClone.innerHTML
      };
    });
  });

  it("matches template content mutation routing", () => {
    compareWithHappyDom((window) => {
      const template = window.document.createElement("template");
      const div = window.document.createElement("div");
      const span = window.document.createElement("span");
      const em = window.document.createElement("em");
      const strong = window.document.createElement("strong");

      div.textContent = "A";
      span.textContent = "B";
      em.textContent = "C";
      strong.textContent = "D";

      template.appendChild(div);
      template.appendChild(span);
      template.insertBefore(em, span);
      const removed = template.replaceChild(strong, em);
      template.removeChild(div);
      const afterRemove = {
        childCount: template.childNodes.length,
        contentCount: template.content.childNodes.length,
        first: template.firstChild?.nodeName,
        last: template.lastChild?.nodeName,
        removedParent: removed.parentNode === null,
        html: template.innerHTML
      };

      template.append("Start ", window.document.createElement("button"));

      return {
        afterRemove,
        afterAppend: {
          childCount: template.childNodes.length,
          contentCount: template.content.childNodes.length,
          first: template.firstChild?.nodeName,
          html: template.innerHTML
        }
      };
    });
  });

  it("matches DocumentFragment parent-node helpers", () => {
    compareWithHappyDom((window) => {
      const fragment = window.document.createDocumentFragment();
      const div = window.document.createElement("div");
      const span = window.document.createElement("span");

      div.id = "root";
      span.className = "item";
      span.textContent = "Item";
      div.appendChild(span);
      fragment.append("text", div, window.document.createComment("marker"));

      return {
        children: [...fragment.children].map((node: any) => node.outerHTML),
        childElementCount: fragment.childElementCount,
        firstElementChild: fragment.firstElementChild?.nodeName,
        lastElementChild: fragment.lastElementChild?.nodeName,
        querySelector: fragment.querySelector(".item")?.textContent,
        querySelectorAll: [...fragment.querySelectorAll("span")].map((node: any) => node.className),
        getElementById: fragment.getElementById("root")?.nodeName,
        missingId: fragment.getElementById("missing")
      };
    });
  });

  it("matches core child mutation and traversal APIs", () => {
    compareWithHappyDom((window) => {
      const list = window.document.createElement("ul");
      const first = window.document.createElement("li");
      const second = window.document.createElement("li");
      const inserted = window.document.createElement("li");
      const replacement = window.document.createElement("li");
      const text = window.document.createTextNode("text");

      first.id = "first";
      second.id = "second";
      inserted.id = "inserted";
      replacement.id = "replacement";

      list.appendChild(first);
      list.appendChild(second);
      list.insertBefore(inserted, second);
      list.appendChild(text);
      const removed = list.replaceChild(replacement, inserted);
      list.removeChild(first);

      return {
        childNodes: [...list.childNodes].map((node: any) => node.nodeName),
        children: [...list.children].map((node: any) => node.id),
        firstChild: list.firstChild?.id,
        lastChild: list.lastChild?.nodeName,
        previousSibling: replacement.previousSibling?.nodeName ?? null,
        nextSibling: replacement.nextSibling?.id,
        removedParent: removed.parentNode === null,
        firstParent: first.parentNode === null
      };
    });
  });

  it("matches element traversal and collection helpers", () => {
    compareWithHappyDom((window) => {
      window.document.body.innerHTML =
        '<main><section class="item selected" name="panel"></section><section class="item"></section><aside class="item selected" name="panel"></aside></main>';
      const main = window.document.querySelector("main");

      return {
        documentClass: [...window.document.getElementsByClassName("item selected")].map(
          (node: any) => node.nodeName
        ),
        scopedClass: [...main.getElementsByClassName("item")].map((node: any) => node.nodeName),
        named: [...window.document.getElementsByName("panel")].map((node: any) => node.nodeName),
        childElementCount: main.childElementCount,
        firstElementChild: main.firstElementChild?.nodeName,
        lastElementChild: main.lastElementChild?.nodeName,
        nextElementSibling: main.firstElementChild?.nextElementSibling?.nodeName,
        previousElementSibling: main.lastElementChild?.previousElementSibling?.nodeName,
        closest: main.firstElementChild?.closest("main") === main
      };
    });
  });

  it("matches cloneNode, replaceChildren, fragments, comments, and node constants", () => {
    compareWithHappyDom((window) => {
      const parent = window.document.createElement("div");
      parent.innerHTML = '<span id="a">A</span><!--x--><span id="b">B</span>';

      const clone = parent.cloneNode(true);
      parent.replaceChildren("Start ", clone.firstChild.cloneNode(true));

      const fragment = window.document.createDocumentFragment();
      fragment.appendChild(window.document.createElement("strong"));
      parent.appendChild(fragment);

      return {
        html: parent.innerHTML,
        cloneHTML: clone.innerHTML,
        childTypes: [...parent.childNodes].map((node: any) => node.nodeType),
        constants: [parent.ELEMENT_NODE, parent.firstChild.TEXT_NODE],
        commentData: clone.childNodes[1].data,
        fragmentEmpty: fragment.childNodes.length === 0
      };
    });
  });

  it("matches node comparison, normalization, and importNode helpers", () => {
    compareWithHappyDom((window) => {
      const root = window.document.createElement("main");
      const first = window.document.createElement("p");
      const second = window.document.createElement("p");
      const host = window.document.createElement("div");

      first.setAttribute("data-x", "1");
      first.textContent = "A";
      second.textContent = "B";
      root.append(first, second);
      host.append(
        window.document.createTextNode("a"),
        window.document.createTextNode(""),
        window.document.createTextNode("b"),
        window.document.createElement("span")
      );
      host.normalize();

      const equalClone = root.cloneNode(true);
      const changedClone = root.cloneNode(true);
      changedClone.firstChild.setAttribute("data-x", "2");
      const imported = window.document.importNode(root, true);

      return {
        documentOwner: window.document.ownerDocument,
        elementOwner: root.ownerDocument === window.document,
        hasChildren: root.hasChildNodes(),
        rootNode: root.getRootNode().nodeName,
        sameNode: root.isSameNode(root),
        equalClone: root.isEqualNode(equalClone),
        changedClone: root.isEqualNode(changedClone),
        containsPosition: root.compareDocumentPosition(first),
        containedByPosition: first.compareDocumentPosition(root),
        followingPosition: first.compareDocumentPosition(second),
        precedingPosition: second.compareDocumentPosition(first),
        normalized: [...host.childNodes].map(
          (node: any) => `${node.nodeName}:${node.nodeValue ?? ""}`
        ),
        importedOwner: imported.ownerDocument === window.document,
        importedEqual: imported.isEqualNode(root)
      };
    });
  });

  it("matches basic adoptNode and template import behavior", () => {
    compareWithHappyDom((window) => {
      const otherWindow = new ((window as any).constructor as new () => WindowLike)();
      const external = otherWindow.document.createElement("section");
      const template = otherWindow.document.createElement("template");

      external.innerHTML = "<span>Moved</span>";
      otherWindow.document.body.appendChild(external);
      template.innerHTML = "<button>Save</button>";

      const adopted = window.document.adoptNode(external);
      const importedTemplate = window.document.importNode(template, true);
      window.document.body.appendChild(adopted);

      return {
        adoptedOwner: adopted.ownerDocument === window.document,
        adoptedHTML: adopted.outerHTML,
        removedFromOriginal: otherWindow.document.querySelector("section") === null,
        bodyHTML: window.document.body.innerHTML,
        templateOwner: importedTemplate.ownerDocument === window.document,
        templateChildCount: importedTemplate.childNodes.length,
        templateHTML: importedTemplate.innerHTML
      };
    });
  });

  it("matches adjacent insertion, outerHTML, toggleAttribute, and innerText basics", () => {
    compareWithHappyDom((window) => {
      const wrapper = window.document.createElement("section");
      wrapper.innerHTML = "<div id='target'><span>A</span></div>";
      const target = wrapper.firstChild;
      const after = window.document.createElement("b");

      target.insertAdjacentHTML("beforebegin", "<i></i>");
      target.insertAdjacentText("afterbegin", "Start ");
      target.insertAdjacentHTML("beforeend", "<em>B</em>");
      target.insertAdjacentElement("afterend", after);
      const toggleOn = target.toggleAttribute("hidden");
      const toggleOff = target.toggleAttribute("hidden", false);
      target.innerText = "Plain";
      target.outerHTML = "<article id='next'>Next</article>";

      return {
        html: wrapper.innerHTML,
        toggleOn,
        toggleOff,
        text: wrapper.querySelector("article").innerText
      };
    });
  });

  it("matches basic window and document metadata", () => {
    compareWithHappyDom((window) => {
      window.document.title = "Native DOM";
      const created = window.document.implementation.createHTMLDocument("Ignored");

      return {
        href: window.document.URL,
        documentURI: window.document.documentURI,
        locationString: String((window as any).location),
        origin: (window as any).location.origin,
        hasUserAgent: typeof (window as any).navigator.userAgent === "string",
        characterSet: window.document.characterSet,
        contentType: window.document.contentType,
        readyState: window.document.readyState,
        title: window.document.title,
        head: window.document.head.innerHTML,
        windowSelf: (window as any).window === window,
        self: (window as any).self === window,
        top: (window as any).top === window,
        parent: (window as any).parent === window,
        createdDocument: created.documentElement.outerHTML,
        createdTitle: created.title,
        createdWindow: created.defaultView === window
      };
    });
  });

  it("matches basic Range behavior", () => {
    compareWithHappyDom((window) => {
      window.document.body.innerHTML = "<section><p>A</p><p>B</p></section>";
      const section = window.document.querySelector("section");
      const range = window.document.createRange();

      range.selectNodeContents(section);
      const fragment = range.createContextualFragment("<em>C</em>text");
      const clone = range.cloneContents();
      const cloneRange = range.cloneRange();
      range.collapse(true);

      return {
        start: cloneRange.startContainer.nodeName,
        startOffset: cloneRange.startOffset,
        end: cloneRange.endContainer.nodeName,
        endOffset: cloneRange.endOffset,
        collapsedBefore: cloneRange.collapsed,
        collapsedAfter: range.collapsed,
        common: cloneRange.commonAncestorContainer.nodeName,
        text: String(cloneRange),
        fragment: [...fragment.childNodes].map(
          (node: any) => `${node.nodeName}:${node.textContent}`
        ),
        clone: [...clone.childNodes].map((node: any) => node.outerHTML ?? node.textContent)
      };
    });
  });

  it("matches basic NodeIterator behavior", () => {
    compareWithHappyDom((window) => {
      window.document.body.innerHTML = "<main><p>A</p><p>B</p><!--note--></main>";
      const main = window.document.querySelector("main");
      const iterator = window.document.createNodeIterator(main, window.NodeFilter.SHOW_ELEMENT);
      const first = iterator.nextNode();
      const second = iterator.nextNode();
      const third = iterator.nextNode();
      const filtered = window.document.createNodeIterator(main, window.NodeFilter.SHOW_ALL, {
        acceptNode: (node: any) =>
          node.nodeType === window.Node.TEXT_NODE
            ? window.NodeFilter.FILTER_ACCEPT
            : window.NodeFilter.FILTER_SKIP
      });

      return {
        hasConstructor: typeof (window as any).NodeIterator === "function",
        root: iterator.root === main,
        sequence: [first, second, third].map((node: any) => node?.nodeName),
        filteredText: [filtered.nextNode()?.textContent, filtered.nextNode()?.textContent],
        done: filtered.nextNode()
      };
    });
  });

  it("matches DOMParser and XMLSerializer basics", () => {
    compareWithHappyDom((window) => {
      const parsed = new window.DOMParser().parseFromString(
        "<main><p>A</p></main>",
        "text/html"
      );
      const element = window.document.createElement("div");
      const serializer = new window.XMLSerializer();

      element.innerHTML = "<span>B</span>";

      return {
        body: parsed.body.innerHTML,
        documentElement: parsed.documentElement.outerHTML,
        element: serializer.serializeToString(element),
        text: serializer.serializeToString(window.document.createTextNode("x<y")),
        comment: serializer.serializeToString(window.document.createComment("ok"))
      };
    });
  });

  it("matches document type parsing and creation basics", () => {
    compareWithHappyDom((window) => {
      const parsed = new window.DOMParser().parseFromString(
        '<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd"><html><body><p>A</p></body></html>',
        "text/html"
      );
      const created = window.document.implementation.createDocumentType("html", "pub", "sys");

      return {
        hasDoctype: parsed.doctype !== null,
        nodeType: parsed.doctype?.nodeType,
        nodeName: parsed.doctype?.nodeName,
        name: parsed.doctype?.name,
        publicId: parsed.doctype?.publicId,
        systemId: parsed.doctype?.systemId,
        nodeValue: parsed.doctype?.nodeValue,
        textContent: parsed.doctype?.textContent,
        childNodes: [...parsed.childNodes].map((node: any) => node.nodeName),
        body: parsed.body.innerHTML,
        createdNodeType: created.nodeType,
        createdName: created.name,
        createdPublicId: created.publicId,
        createdSystemId: created.systemId
      };
    });
  });

  it("matches selector groups, combinators, and attribute selectors", () => {
    compareWithHappyDom((window) => {
      window.document.body.innerHTML =
        '<main id="app"><section><p id="first" class="item primary" data-kind="submit" data-id="row-42" title="Open details">A</p><span></span><p id="second" class="item">B</p><em id="third"></em></section><aside id="side" href="/local"></aside><a id="link" class="item primary" href="https://example.test/page"></a></main>';

      return {
        descendant: [...window.document.querySelectorAll("section .item")].map(
          (node: any) => node.id
        ),
        child: [...window.document.querySelectorAll("main > aside")].map(
          (node: any) => node.id
        ),
        adjacent: window.document.querySelector("span + p")?.id,
        generalSibling: window.document.querySelector("p ~ em")?.id,
        group: [...window.document.querySelectorAll("#side, #first")].map(
          (node: any) => node.id
        ),
        attrIncludes: window.document.querySelector("*[class~=primary]")?.id,
        tagAttr: window.document.querySelector("p[data-kind=submit]")?.id,
        tagId: window.document.querySelector("p#first")?.id,
        multiClass: window.document.querySelector("a.item.primary")?.id,
        tagClassAttr: window.document.querySelector("p.item[data-id^=row]")?.id,
        attrPrefix: window.document.querySelector("[href^='https://']")?.id,
        attrSuffix: window.document.querySelector("a[href$='/page']")?.id,
        attrSubstring: window.document.querySelector("p[title*=details]")?.id
      };
    });
  });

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
        calls.push(`${event.type}:${event instanceof window.SubmitEvent}:${event.defaultPrevented}`);
      });

      formData.append("name", "Grace");
      formData.set("bio", "Updated");
      formData.delete("role");

      name.value = "";
      const invalid = {
        willValidate: name.willValidate,
        valid: name.validity.valid,
        valueMissing: name.validity.valueMissing,
        message: name.validationMessage,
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

  it("matches basic CSSStyleSheet and style element behavior", () => {
    compareWithHappyDom((window) => {
      const sheet = new window.CSSStyleSheet();
      const firstIndex = sheet.insertRule("body { color: red; margin: 1px; }");
      const firstRule = sheet.cssRules[0];
      const secondIndex = sheet.insertRule("main { display: block; }", 1);

      sheet.deleteRule(0);

      const mediaIndex = sheet.insertRule("@media screen { p { display: none; } }");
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
        firstParentSheet: firstRule.parentStyleSheet === sheet,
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

  it("matches basic Fetch API globals", async () => {
    await compareWithHappyDomAsync(async (window) => {
      const headers = new window.Headers({ "x-test": "1" });
      const request = new window.Request("data:text/plain,hello", { headers });
      const response = new window.Response("ok", {
        headers: { "content-type": "text/plain" },
        status: 201
      });
      const responseText = await response.text();
      const fetched = await window.fetch("data:text/plain,hello");
      const fetchedText = await fetched.text();

      return {
        headers: headers.get("x-test"),
        requestUrl: request.url,
        requestHeader: request.headers.get("x-test"),
        responseStatus: response.status,
        responseHeader: response.headers.get("content-type"),
        responseText,
        fetchStatus: fetched.status,
        fetchOk: fetched.ok,
        fetchHeader: fetched.headers.get("content-type"),
        fetchedText,
        abortSignal: new window.AbortController().signal.aborted
      };
    });
  });

  it("matches basic document cookie behavior", () => {
    compareWithHappyDom((window) => {
      const initial = window.document.cookie;

      window.document.cookie = "a=1";
      window.document.cookie = "b = two words";
      window.document.cookie = "a=2";
      window.document.cookie = "bad";
      window.document.cookie = "empty=";

      return {
        cookieEnabled: window.navigator.cookieEnabled,
        initial,
        cookie: window.document.cookie
      };
    });
  });

  it("matches basic customElements registry behavior", async () => {
    await compareWithHappyDomAsync(async (window) => {
      const whenDefined = window.customElements.whenDefined("x-el");
      class CustomElement extends window.HTMLElement {
        static observedAttributes = ["data-x"];

        constructor() {
          super();
          (this as any).constructed = true;
        }

        connectedCallback(): void {
          (this as any).connected = true;
        }

        disconnectedCallback(): void {
          (this as any).disconnected = true;
        }

        attributeChangedCallback(
          name: string,
          oldValue: string | null,
          newValue: string | null
        ): void {
          (this as any).attributeChange = [name, oldValue, newValue];
        }
      }

      const beforeGet = window.customElements.get("x-el");
      const defineResult = window.customElements.define("x-el", CustomElement);
      await whenDefined;
      const element = window.document.createElement("x-el") as any;
      const beforeAppend = {
        registryInstance: window.customElements instanceof window.CustomElementRegistry,
        beforeGet,
        defineResult,
        getMatches: window.customElements.get("x-el") === CustomElement,
        getName: window.customElements.getName?.(CustomElement),
        elementInstance: element instanceof CustomElement,
        htmlInstance: element instanceof window.HTMLElement,
        constructed: element.constructed,
        connected: element.connected
      };

      window.document.body.appendChild(element);
      element.setAttribute("data-x", "1");
      const afterAttribute = element.attributeChange;
      element.removeAttribute("data-x");
      const afterRemoveAttribute = element.attributeChange;
      element.remove();

      const duplicateName = (() => {
        try {
          window.customElements.define("x-el", CustomElement);
          return "";
        } catch (error) {
          return (error as Error).name;
        }
      })();

      return {
        beforeAppend,
        connected: element.connected,
        afterAttribute,
        afterRemoveAttribute,
        disconnected: element.disconnected,
        duplicateName
      };
    });
  });

  it("matches basic shadow root behavior", () => {
    compareWithHappyDom((window) => {
      const host = window.document.createElement("div");
      const initialShadowRoot = host.shadowRoot;
      const root = host.attachShadow({ mode: "open", delegatesFocus: true });

      root.innerHTML = '<span id="x">Shadow</span>';

      const duplicateName = (() => {
        try {
          host.attachShadow({ mode: "open" });
          return "";
        } catch (error) {
          return (error as Error).name;
        }
      })();
      const closedHost = window.document.createElement("div");
      const closedRoot = closedHost.attachShadow({ mode: "closed" });

      return {
        initialShadowRoot,
        rootInstance: root instanceof window.ShadowRoot,
        host: root.host === host,
        mode: root.mode,
        delegatesFocus: root.delegatesFocus,
        openShadowRoot: host.shadowRoot === root,
        nodeType: root.nodeType,
        isConnected: root.isConnected,
        innerHTML: root.innerHTML,
        textContent: root.textContent,
        queriedText: root.querySelector("#x")?.textContent,
        hostOuterHTML: host.outerHTML,
        duplicateName,
        closedMode: closedRoot.mode,
        closedHost: closedRoot.host === closedHost,
        closedShadowRoot: closedHost.shadowRoot
      };
    });
  });

  it("matches basic image element behavior", () => {
    compareWithHappyDom((window) => {
      const image = window.document.createElement("img");
      const defaults = {
        imageInstance: image instanceof window.HTMLImageElement,
        htmlInstance: image instanceof window.HTMLElement,
        alt: image.alt,
        src: image.src,
        currentSrc: image.currentSrc,
        complete: image.complete,
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
        width: image.width,
        height: image.height,
        loading: image.loading,
        decoding: image.decoding,
        crossOrigin: image.crossOrigin,
        referrerPolicy: image.referrerPolicy,
        sizes: image.sizes,
        srcset: image.srcset
      };

      image.alt = "Alt";
      image.src = "image.png";
      image.width = 320;
      image.height = 240;
      image.loading = "lazy";
      image.decoding = "async";
      image.crossOrigin = "anonymous";
      image.referrerPolicy = "no-referrer";
      image.sizes = "100vw";
      image.srcset = "small.png 1x, large.png 2x";

      const constructed = new window.Image(10, 20);

      return {
        defaults,
        afterProps: {
          alt: image.alt,
          src: image.src,
          currentSrc: image.currentSrc,
          attrSrc: image.getAttribute("src"),
          width: image.width,
          height: image.height,
          loading: image.loading,
          decoding: image.decoding,
          crossOrigin: image.crossOrigin,
          referrerPolicy: image.referrerPolicy,
          sizes: image.sizes,
          srcset: image.srcset,
          outerHTML: image.outerHTML
        },
        constructed: {
          imageInstance: constructed instanceof window.Image,
          htmlImageInstance: constructed instanceof window.HTMLImageElement,
          width: constructed.width,
          height: constructed.height,
          outerHTML: constructed.outerHTML
        }
      };
    });
  });

  it("matches basic table element behavior", () => {
    compareWithHappyDom((window) => {
      const table = window.document.createElement("table");
      const defaults = {
        tableInstance: table instanceof window.HTMLTableElement,
        rows: table.rows.length,
        bodies: table.tBodies.length,
        head: table.tHead,
        caption: table.caption
      };

      const head = table.createTHead();
      const headRow = head.insertRow();
      const headCell = headRow.insertCell();
      const body = table.createTBody();
      const row = table.insertRow();
      const secondCell = row.insertCell();
      const firstCell = row.insertCell(0);

      headCell.textContent = "H";
      firstCell.textContent = "A";
      secondCell.textContent = "B";

      const badRowName = (() => {
        try {
          table.insertRow(99);
          return "";
        } catch (error) {
          return (error as Error).name;
        }
      })();
      const badCellName = (() => {
        try {
          row.insertCell(99);
          return "";
        } catch (error) {
          return (error as Error).name;
        }
      })();

      const beforeDelete = {
        headInstance: head instanceof window.HTMLTableSectionElement,
        rowInstance: row instanceof window.HTMLTableRowElement,
        cellInstance: firstCell instanceof window.HTMLTableCellElement,
        rows: table.rows.length,
        bodies: table.tBodies.length,
        rowIndex: row.rowIndex,
        sectionRowIndex: row.sectionRowIndex,
        cells: row.cells.length,
        firstCellIndex: firstCell.cellIndex,
        secondCellIndex: secondCell.cellIndex,
        rowTexts: [...table.rows].map((entry: any) => entry.textContent),
        cellTexts: [...row.cells].map((entry: any) => entry.textContent),
        outerHTML: table.outerHTML
      };

      table.deleteRow(0);
      row.deleteCell(-1);

      return {
        defaults,
        beforeDelete,
        badRowName,
        badCellName,
        afterDelete: {
          rows: table.rows.length,
          cells: row.cells.length,
          outerHTML: table.outerHTML
        }
      };
    });
  });

  it("matches basic script and link element behavior", () => {
    compareWithHappyDom((window) => {
      const script = window.document.createElement("script");
      const link = window.document.createElement("link");
      const scriptDefaults = {
        instance: script instanceof window.HTMLScriptElement,
        src: script.src,
        type: script.type,
        async: script.async,
        defer: script.defer,
        crossOrigin: script.crossOrigin,
        integrity: script.integrity,
        noModule: script.noModule,
        referrerPolicy: script.referrerPolicy,
        text: script.text
      };
      const linkDefaults = {
        instance: link instanceof window.HTMLLinkElement,
        href: link.href,
        rel: link.rel,
        as: link.as,
        type: link.type,
        media: link.media,
        crossOrigin: link.crossOrigin,
        referrerPolicy: link.referrerPolicy,
        disabled: link.disabled,
        sheet: link.sheet
      };

      script.src = "app.js";
      script.type = "module";
      script.charset = "utf-8";
      script.lang = "ts";
      script.async = true;
      script.defer = true;
      script.crossOrigin = "anonymous";
      script.integrity = "sha";
      script.noModule = true;
      script.referrerPolicy = "no-referrer";
      script.text = "console.log(1)";

      link.href = "style.css";
      link.rel = "stylesheet";
      link.as = "style";
      link.type = "text/css";
      link.media = "screen";
      link.crossOrigin = "use-credentials";
      link.referrerPolicy = "origin";
      link.disabled = true;

      return {
        scriptDefaults,
        linkDefaults,
        scriptAfter: {
          src: script.src,
          attrSrc: script.getAttribute("src"),
          type: script.type,
          charset: script.charset,
          lang: script.lang,
          async: script.async,
          defer: script.defer,
          crossOrigin: script.crossOrigin,
          integrity: script.integrity,
          noModule: script.noModule,
          referrerPolicy: script.referrerPolicy,
          text: script.text,
          textContent: script.textContent,
          outerHTML: script.outerHTML
        },
        linkAfter: {
          href: link.href,
          attrHref: link.getAttribute("href"),
          rel: link.rel,
          as: link.as,
          type: link.type,
          media: link.media,
          crossOrigin: link.crossOrigin,
          referrerPolicy: link.referrerPolicy,
          disabled: link.disabled,
          outerHTML: link.outerHTML
        }
      };
    });
  });

  it("matches basic click bubbling", () => {
    compareWithHappyDom((window) => {
      const parent = window.document.createElement("section");
      const button = window.document.createElement("button");
      const calls: string[] = [];

      button.addEventListener("click", (event: any) => {
        calls.push(`button:${event.target === button}:${event.currentTarget === button}`);
      });
      parent.addEventListener("click", (event: any) => {
        calls.push(`parent:${event.target === button}:${event.currentTarget === parent}`);
      });

      parent.appendChild(button);
      window.document.body.appendChild(parent);
      button.click();

      return calls;
    });
  });

  it("matches event phases, listener options, and composed paths", () => {
    compareWithHappyDom((window) => {
      const parent = window.document.createElement("section");
      const button = window.document.createElement("button");
      const calls: string[] = [];

      window.document.body.appendChild(parent);
      parent.appendChild(button);

      parent.addEventListener(
        "activate",
        (event: any) => {
          calls.push(`parent-capture:${event.eventPhase}:${event.currentTarget === parent}`);
        },
        true
      );
      parent.addEventListener("activate", (event: any) => {
        calls.push(`parent-bubble:${event.eventPhase}:${event.currentTarget === parent}`);
      });
      button.addEventListener(
        "activate",
        (event: any) => {
          calls.push(`button-capture:${event.eventPhase}:${event.currentTarget === button}`);
        },
        { capture: true }
      );
      button.addEventListener("activate", {
        handleEvent(event: any) {
          calls.push(`button-object:${event.eventPhase}:${event.currentTarget === button}`);
        }
      });
      button.addEventListener(
        "activate",
        (event: any) => {
          calls.push(`button-once:${event.eventPhase}`);
          event.preventDefault();
        },
        { once: true }
      );

      const event = new window.CustomEvent("activate", {
        bubbles: true,
        cancelable: true,
        composed: true,
        detail: { id: "save" }
      });

      const firstDispatch = button.dispatchEvent(event);
      const secondDispatch = button.dispatchEvent(
        new window.CustomEvent("activate", { bubbles: true })
      );

      return {
        firstDispatch,
        secondDispatch,
        defaultPrevented: event.defaultPrevented,
        detail: event.detail,
        eventPhase: event.eventPhase,
        currentTarget: event.currentTarget,
        path: event.composedPath().map((target: any) => (target === window ? "window" : target.nodeName)),
        calls
      };
    });
  });

  it("matches legacy document.createEvent basics", () => {
    compareWithHappyDom((window) => {
      const event = window.document.createEvent("Event");
      const customEvent = window.document.createEvent("CustomEvent");
      const detail = { id: "save" };

      event.initEvent("click", true, true);
      customEvent.initCustomEvent("activate", true, true, detail);

      return {
        eventInstance: event instanceof window.Event,
        eventType: event.type,
        eventBubbles: event.bubbles,
        eventCancelable: event.cancelable,
        customInstance: customEvent instanceof window.CustomEvent,
        customType: customEvent.type,
        customBubbles: customEvent.bubbles,
        customCancelable: customEvent.cancelable,
        customDetail: customEvent.detail === detail
      };
    });
  });

  it("matches stopImmediatePropagation and MouseEvent coordinates", () => {
    compareWithHappyDom((window) => {
      const button = window.document.createElement("button");
      const calls: string[] = [];

      button.addEventListener("click", (event: any) => {
        calls.push(`${event.eventPhase}:${event.clientX}:${event.clientY}:${event.button}`);
        event.stopImmediatePropagation();
      });
      button.addEventListener("click", () => {
        calls.push("skipped");
      });

      const event = new window.MouseEvent("click", {
        bubbles: true,
        button: 1,
        clientX: 12,
        clientY: 34
      });

      return {
        result: button.dispatchEvent(event),
        button: event.button,
        clientX: event.clientX,
        clientY: event.clientY,
        calls
      };
    });
  });

  it("matches pointer and clipboard event constructors", () => {
    compareWithHappyDom((window) => {
      const dataTransfer = new window.DataTransfer();
      const pointer = new window.PointerEvent("pointerdown", {
        button: 1,
        buttons: 2,
        clientX: 11,
        clientY: 12,
        height: 3,
        isPrimary: true,
        pointerId: 7,
        pointerType: "pen",
        pressure: 0.5,
        tangentialPressure: 0.25,
        tiltX: 10,
        tiltY: -10,
        twist: 45,
        width: 2
      });

      dataTransfer.setData("text/plain", "hello");
      const clipboard = new window.ClipboardEvent("copy", {
        bubbles: true,
        clipboardData: dataTransfer
      });

      return {
        pointerInstance: pointer instanceof window.PointerEvent,
        mouseInstance: pointer instanceof window.MouseEvent,
        pointerId: pointer.pointerId,
        pointerType: pointer.pointerType,
        pressure: pointer.pressure,
        tangentialPressure: pointer.tangentialPressure,
        width: pointer.width,
        height: pointer.height,
        tiltX: pointer.tiltX,
        tiltY: pointer.tiltY,
        twist: pointer.twist,
        isPrimary: pointer.isPrimary,
        clientX: pointer.clientX,
        clipboardInstance: clipboard instanceof window.ClipboardEvent,
        clipboardBubbles: clipboard.bubbles,
        clipboardText: clipboard.clipboardData?.getData("text/plain"),
        emptyClipboard: new window.ClipboardEvent("copy").clipboardData
      };
    });
  });

  it("matches touch event constructors", () => {
    compareWithHappyDom((window) => {
      const target = window.document.createElement("button");
      const touch = new window.Touch({
        clientX: 11,
        clientY: 12,
        force: 0.5,
        identifier: 7,
        pageX: 13,
        pageY: 14,
        radiusX: 2,
        radiusY: 3,
        rotationAngle: 45,
        screenX: 15,
        screenY: 16,
        target
      });
      const event = new window.TouchEvent("touchstart", {
        altKey: true,
        bubbles: true,
        changedTouches: [touch],
        ctrlKey: true,
        metaKey: true,
        shiftKey: true,
        targetTouches: [touch],
        touches: [touch]
      });
      const legacy = window.document.createEvent("TouchEvent");
      const empty = new window.TouchEvent("touchstart");

      return {
        touchConstructor: touch.constructor === window.Touch,
        touchIdentifier: touch.identifier,
        touchTargetName: (touch.target as Element).tagName,
        touchClientX: touch.clientX,
        touchClientY: touch.clientY,
        touchScreenX: touch.screenX,
        touchScreenY: touch.screenY,
        touchPageX: touch.pageX,
        touchPageY: touch.pageY,
        touchRadiusX: touch.radiusX,
        touchRadiusY: touch.radiusY,
        touchRotationAngle: touch.rotationAngle,
        touchForce: touch.force,
        touchInstance: event instanceof window.TouchEvent,
        uiInstance: event instanceof window.UIEvent,
        bubbles: event.bubbles,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        touchesLength: event.touches.length,
        targetTouchesLength: event.targetTouches.length,
        changedTouchesLength: event.changedTouches.length,
        legacyInstance: legacy instanceof window.TouchEvent,
        emptyAltKey: empty.altKey,
        emptyTouchesLength: empty.touches.length,
        emptyTargetTouchesLength: empty.targetTouches.length,
        emptyChangedTouchesLength: empty.changedTouches.length
      };
    });
  });

  it("matches common event constructors", () => {
    compareWithHappyDom((window) => {
      const button = window.document.createElement("button");
      const keyboard = new window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "A",
        code: "KeyA",
        location: 1,
        repeat: true,
        isComposing: true,
        ctrlKey: true,
        shiftKey: true
      });
      const input = new window.InputEvent("input", {
        bubbles: true,
        data: "x",
        inputType: "insertText",
        isComposing: true
      });
      const focus = new window.FocusEvent("focusin", {
        bubbles: true,
        relatedTarget: button
      });
      const submit = new window.SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: button
      });
      const ui = new window.UIEvent("scroll", { bubbles: true, detail: 7, view: window });

      return {
        ui: {
          bubbles: ui.bubbles,
          detail: ui.detail,
          view: ui.view === window
        },
        keyboard: {
          bubbles: keyboard.bubbles,
          cancelable: keyboard.cancelable,
          key: keyboard.key,
          code: keyboard.code,
          location: keyboard.location,
          repeat: keyboard.repeat,
          isComposing: keyboard.isComposing,
          ctrl: keyboard.getModifierState("Control"),
          shift: keyboard.getModifierState("Shift"),
          alt: keyboard.getModifierState("Alt"),
          keyCode: keyboard.keyCode,
          which: keyboard.which
        },
        input: {
          bubbles: input.bubbles,
          data: input.data,
          inputType: input.inputType,
          dataTransfer: input.dataTransfer,
          isComposing: input.isComposing
        },
        focus: {
          bubbles: focus.bubbles,
          relatedTarget: focus.relatedTarget === button
        },
        submit: {
          bubbles: submit.bubbles,
          cancelable: submit.cancelable,
          submitter: submit.submitter === button
        }
      };
    });
  });

  it("matches basic MutationObserver child, attribute, and character data records", async () => {
    await compareWithHappyDomAsync(async (window) => {
      const target = window.document.createElement("section");
      const records: any[] = [];

      window.document.body.appendChild(target);
      new window.MutationObserver((batch: any[]) => records.push(...batch)).observe(target, {
        childList: true,
        attributes: true,
        attributeOldValue: true,
        subtree: true,
        characterData: true,
        characterDataOldValue: true
      });

      const child = window.document.createElement("button");
      target.appendChild(child);
      child.setAttribute("data-kind", "save");
      child.textContent = "Save";
      child.firstChild.data = "Saved";
      await Promise.resolve();

      return records.map((record) => ({
        type: record.type,
        target: record.target.nodeName,
        attributeName: record.attributeName,
        oldValue: record.oldValue,
        addedNodes: [...record.addedNodes].map((node: any) => node.nodeName),
        removedNodes: [...record.removedNodes].map((node: any) => node.nodeName)
      }));
    });
  });

  it("matches MutationObserver option normalization and child removal metadata", async () => {
    await compareWithHappyDomAsync(async (window) => {
      const host = window.document.createElement("div");
      host.innerHTML = "<span id='a'></span><span id='b'></span>";
      const text = window.document.createTextNode("old");
      const records: any[] = [];
      const errors: string[] = [];

      host.firstChild.appendChild(text);
      new window.MutationObserver((batch: any[]) => records.push(...batch)).observe(host, {
        attributeFilter: ["DATA-STATE"],
        attributeOldValue: true,
        subtree: true,
        characterDataOldValue: true,
        childList: true
      });

      for (const options of [
        {},
        { attributes: false, attributeOldValue: true },
        { attributes: false, attributeFilter: ["data-state"] },
        { characterData: false, characterDataOldValue: true }
      ]) {
        try {
          new window.MutationObserver(() => {}).observe(host, options);
        } catch (error: any) {
          errors.push(error.message);
        }
      }

      host.setAttribute("data-state", "ready");
      host.setAttribute("data-other", "ignored");
      text.data = "new";
      host.replaceChildren("x", window.document.createElement("em"));
      await Promise.resolve();

      return {
        errors: errors.map((message) => message.replace(/^Failed to execute.*?: /, "")),
        records: records.map((record) => ({
          type: record.type,
          target: record.target.nodeName,
          attributeName: record.attributeName,
          oldValue: record.oldValue,
          addedNodes: [...record.addedNodes].map((node: any) => node.nodeName),
          removedNodes: [...record.removedNodes].map((node: any) => node.nodeName),
          previousSibling: record.previousSibling?.nodeName ?? null,
          nextSibling: record.nextSibling?.nodeName ?? null
        }))
      };
    });
  });
});
