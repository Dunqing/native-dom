import { describe, expect, it } from "vite-plus/test";
import {
  compareWithHappyDom,
  compareWithHappyDomAsync,
  createHappyWindow,
  createNativeWindow
} from "./happy-dom-compat-helpers.js";

describe("happy-dom selected platform compatibility", () => {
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

      return {
        beforeAppend,
        connected: element.connected,
        afterAttribute,
        afterRemoveAttribute,
        disconnected: element.disconnected
      };
    });
  });

  it("matches basic shadow root behavior", () => {
    compareWithHappyDom((window) => {
      const host = window.document.createElement("div");
      const initialShadowRoot = host.shadowRoot;
      const root = host.attachShadow({ mode: "open", delegatesFocus: true });

      root.innerHTML = '<span id="x">Shadow</span>';
      const closedHost = window.document.createElement("div");
      const closedRoot = closedHost.attachShadow({ mode: "closed" });

      return {
        initialShadowRoot,
        rootInstance: root instanceof window.ShadowRoot,
        host: root.host === host,
        mode: root.mode,
        openShadowRoot: host.shadowRoot === root,
        nodeType: root.nodeType,
        isConnected: root.isConnected,
        innerHTML: root.innerHTML,
        textContent: root.textContent,
        queriedText: root.querySelector("#x")?.textContent,
        hostOuterHTML: host.outerHTML,
        closedMode: closedRoot.mode,
        closedHost: closedRoot.host === closedHost,
        closedShadowRoot: closedHost.shadowRoot
      };
    });
  });

  // A deliberate difference: Chromium throws NotSupportedError for a second
  // shadow root or a second definition; happy-dom names the error "DOMException".
  it("throws NotSupportedError for duplicate shadow roots and definitions, as Chromium does", () => {
    const window = createNativeWindow();
    const host = window.document.createElement("div");
    host.attachShadow({ mode: "open" });
    expect(() => host.attachShadow({ mode: "open" })).toThrow(
      expect.objectContaining({ name: "NotSupportedError" })
    );
    class CustomElement extends window.HTMLElement {}
    window.customElements.define("x-el", CustomElement);
    expect(() => window.customElements.define("x-el", CustomElement)).toThrow(
      expect.objectContaining({ name: "NotSupportedError" })
    );
  });

  it("reports delegatesFocus as passed to attachShadow, as browsers do", () => {
    // happy-dom ignores the option and reports false.
    const window = createNativeWindow();
    const root = window.document.createElement("div").attachShadow({
      mode: "open",
      delegatesFocus: true
    });
    expect(root.delegatesFocus).toBe(true);
  });

  it("checks image completion without a source in plain windows and happy-dom", () => {
    // happy-dom 21 agrees with Chromium and native-dom browser mode for an image without src.
    expect(createHappyWindow().document.createElement("img").complete).toBe(true);
    expect(createNativeWindow().document.createElement("img").complete).toBe(false);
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
      table.createTBody();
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
        // disabled is left out: it reflects the attribute as in Chromium, which happy-dom
        // doesn't implement (runtime html/resource-loading.test.ts covers it).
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
          outerHTML: link.outerHTML
        }
      };
    });
  });
});
