import { expect, it } from "vite-plus/test";
import { Window, XMLHttpRequestEventTarget } from "../index.js";

it("supports basic XMLHttpRequest requests", async () => {
  const window = new Window();
  const xhr = new window.XMLHttpRequest();
  const events: string[] = [];

  expect(window.XMLHttpRequestEventTarget).toBe(XMLHttpRequestEventTarget);
  expect(xhr).toBeInstanceOf(window.XMLHttpRequestEventTarget);
  expect(xhr.upload).toBeInstanceOf(window.XMLHttpRequestEventTarget);

  xhr.onreadystatechange = () => {
    events.push(`state:${xhr.readyState}`);
  };
  xhr.addEventListener("load", (event) => {
    expect(event).toBeInstanceOf(window.ProgressEvent);
    events.push("load");
  });
  xhr.addEventListener("progress", (event) => {
    expect(event).toBeInstanceOf(window.ProgressEvent);
    events.push(`progress:${(event as unknown as ProgressEvent).loaded}`);
  });
  xhr.open("GET", "data:application/json,%7B%22ok%22%3Atrue%7D");
  xhr.responseType = "json";
  const done = new Promise<void>((resolve) => {
    xhr.onloadend = (event) => {
      expect(event).toBeInstanceOf(window.ProgressEvent);
      resolve();
    };
  });
  xhr.send();
  await done;

  expect(xhr.status).toBe(200);
  expect(xhr.readyState).toBe(window.XMLHttpRequest.DONE);
  expect(xhr.response).toEqual({ ok: true });
  expect(() => xhr.responseText).toThrow(/responseText/);
  expect(() => xhr.responseXML).toThrow(/responseXML/);
  expect(xhr.getResponseHeader("content-type")).toBe("application/json");
  expect(xhr.getAllResponseHeaders()).toContain("content-type: application/json");
  expect(events).toContain("state:1");
  expect(events).toContain("state:4");
  expect(events).toContain("progress:11");
  expect(events).toContain("load");
});

it("dispatches basic XMLHttpRequest upload progress events", async () => {
  const window = new Window("", "https://example.test/base/page.html");
  const xhr = new window.XMLHttpRequest();
  const uploadEvents: string[] = [];

  Object.defineProperty(window, "fetch", {
    configurable: true,
    value: (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.body).toBe("payload");
      return Promise.resolve(new Response("ok"));
    }
  });

  expect(xhr.upload).toBeInstanceOf(window.XMLHttpRequestUpload);
  xhr.upload.addEventListener("loadstart", (event) => {
    expect(event).toBeInstanceOf(window.ProgressEvent);
    uploadEvents.push(`loadstart:${(event as unknown as ProgressEvent).loaded}`);
  });
  xhr.upload.addEventListener("progress", (event) => {
    expect(event).toBeInstanceOf(window.ProgressEvent);
    uploadEvents.push(`progress:${(event as unknown as ProgressEvent).loaded}`);
  });
  xhr.upload.addEventListener("load", (event) => {
    expect(event).toBeInstanceOf(window.ProgressEvent);
    uploadEvents.push(`load:${(event as unknown as ProgressEvent).loaded}`);
  });
  xhr.upload.addEventListener("loadend", (event) => {
    expect(event).toBeInstanceOf(window.ProgressEvent);
    uploadEvents.push(`loadend:${(event as unknown as ProgressEvent).loaded}`);
  });
  const done = new Promise<void>((resolve) => {
    xhr.onloadend = () => resolve();
  });

  xhr.open("POST", "submit");
  xhr.send("payload");
  await done;

  expect(uploadEvents).toEqual(["loadstart:0", "progress:7", "load:7", "loadend:7"]);
});

it("supports XMLHttpRequest document responses and JSON parse failures", async () => {
  const window = new Window();
  const documentXhr = new window.XMLHttpRequest();
  const documentDone = new Promise<void>((resolve) => {
    documentXhr.onloadend = () => resolve();
  });

  documentXhr.open("GET", "data:text/xml,%3Cmain%3Eok%3C%2Fmain%3E");
  documentXhr.responseType = "document";
  documentXhr.send();
  await documentDone;

  expect(documentXhr.response).toBe(documentXhr.responseXML);
  expect(documentXhr.responseXML?.documentElement.localName).toBe("main");
  expect(() => documentXhr.responseText).toThrow(/responseText/);

  const jsonXhr = new window.XMLHttpRequest();
  const events: string[] = [];
  const jsonDone = new Promise<void>((resolve) => {
    jsonXhr.onload = () => events.push("load");
    jsonXhr.onerror = () => events.push("error");
    jsonXhr.onloadend = () => resolve();
  });
  jsonXhr.open("GET", "data:application/json,not-json");
  jsonXhr.responseType = "json";
  jsonXhr.send();
  await jsonDone;

  expect(jsonXhr.response).toBeNull();
  expect(events).toEqual(["load"]);
});

it("supports aborting XMLHttpRequest", async () => {
  const window = new Window("", "https://example.test/");
  let rejectFetch!: (error: Error) => void;
  Object.defineProperty(window, "fetch", {
    configurable: true,
    value: () =>
      new Promise<Response>((_resolve, reject) => {
        rejectFetch = reject;
      })
  });
  const xhr = new window.XMLHttpRequest();
  const events: string[] = [];
  xhr.onabort = () => {
    events.push("abort");
  };
  const done = new Promise<void>((resolve) => {
    xhr.onloadend = () => resolve();
  });

  xhr.open("GET", "/slow");
  xhr.send();
  xhr.abort();
  rejectFetch(new Error("aborted"));
  await done;

  expect(xhr.readyState).toBe(window.XMLHttpRequest.DONE);
  expect(events).toEqual(["abort"]);
});

it("ignores an XMLHttpRequest responseType outside the enumeration, as Chromium does", () => {
  const window = new Window();
  const xhr = new window.XMLHttpRequest();
  xhr.responseType = "json";
  xhr.responseType = "bogus";
  expect(xhr.responseType).toBe("json");
  xhr.responseType = "Text";
  expect(xhr.responseType).toBe("json");
});
