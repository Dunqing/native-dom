import { describe, expect, it } from "vite-plus/test";
import {
  compareWithHappyDom,
  compareWithHappyDomAsync,
  createHappyWindow,
  createNativeWindow,
  type WindowLike
} from "./happy-dom-compat-helpers.js";

describe("happy-dom selected core compatibility", () => {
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
      const created = window.document.implementation.createHTMLDocument("Created");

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
        createdWindow: created.defaultView === window
      };
    });
  });

  // Chromium adds a <title> holding the given title; happy-dom adds none.
  it("adds a title to createHTMLDocument as Chromium does", () => {
    const created = createNativeWindow().document.implementation.createHTMLDocument("Created");
    expect(created.documentElement.outerHTML).toBe(
      "<html><head><title>Created</title></head><body></body></html>"
    );
    expect(created.title).toBe("Created");
    expect(createNativeWindow().document.implementation.createHTMLDocument().head.innerHTML).toBe(
      ""
    );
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
      const parsed = new window.DOMParser().parseFromString("<main><p>A</p></main>", "text/html");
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
        child: [...window.document.querySelectorAll("main > aside")].map((node: any) => node.id),
        adjacent: window.document.querySelector("span + p")?.id,
        generalSibling: window.document.querySelector("p ~ em")?.id,
        group: [...window.document.querySelectorAll("#side, #first")].map((node: any) => node.id),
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
});
