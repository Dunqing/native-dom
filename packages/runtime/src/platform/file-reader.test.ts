import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";

it("supports FileReader data URL, binary string, and Blob validation", async () => {
  const window = new Window();
  const dataReader = new window.FileReader();
  const binaryReader = new window.FileReader();
  const blob = new window.Blob(["TEST"], { type: "text/plain;charset=utf-8" });

  dataReader.readAsDataURL(blob);
  binaryReader.readAsBinaryString(blob);
  await window[HAPPY_DOM_API].waitUntilComplete();

  expect(dataReader.result).toBe("data:text/plain;charset=utf-8;base64,VEVTVA==");
  expect(binaryReader.result).toBe("TEST");
  dataReader.readAsDataURL(new window.File(["hi"], "untyped"));
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(dataReader.result).toBe("data:application/octet-stream;base64,aGk=");
  expect(() => dataReader.readAsText("invalid" as unknown as Blob)).toThrow(
    "Failed to execute 'readAsText' on 'FileReader': parameter 1 is not of type 'Blob'."
  );
  expect(() => dataReader.readAsArrayBuffer("invalid" as unknown as Blob)).toThrow(
    "Failed to execute 'readAsArrayBuffer' on 'FileReader': parameter 1 is not of type 'Blob'."
  );
});

it("reads the bytes of a File without invoking its public read methods", async () => {
  const window = new Window();
  const file = new window.File(["café"], "a.txt", { type: "text/plain" });
  const unexpected = () => {
    throw new Error("FileReader called a public read method");
  };
  file.arrayBuffer = file.text = unexpected;
  const reader = new window.FileReader();
  for (const [method, expected] of [
    ["readAsArrayBuffer", new TextEncoder().encode("café").buffer],
    ["readAsBinaryString", "caf\xc3\xa9"],
    ["readAsDataURL", "data:text/plain;base64,Y2Fmw6k="],
    ["readAsText", "café"]
  ] as const) {
    reader[method](file);
    await window[HAPPY_DOM_API].waitUntilComplete();
    expect(reader.error).toBeNull();
    expect(reader.result).toEqual(expected);
  }
  window.close();
});

it("runs each FileReader on* handler once, with ProgressEvents, as Chromium does", async () => {
  const window = new Window();
  const reader = new window.FileReader();
  const events: string[] = [];
  reader.onload = () => events.push("onload");
  reader.addEventListener("load", () => events.push("listener"));
  for (const type of ["loadstart", "progress", "loadend"]) {
    reader.addEventListener(type, (event) => {
      expect(event).toBeInstanceOf(window.ProgressEvent);
      const { loaded, total } = event as unknown as ProgressEvent;
      events.push(`${type}:${loaded}/${total}`);
    });
  }

  reader.readAsText(new window.Blob(["abc"]));
  // loadstart waits for a later task.
  expect(events).toEqual([]);
  await window[HAPPY_DOM_API].waitUntilComplete();

  // Chromium runs onload before a listener added after it: the handler-order gap all
  // non-node targets share.
  expect(events).toEqual(["loadstart:0/3", "progress:3/3", "listener", "onload", "loadend:3/3"]);
});

it("aborts only a FileReader read in progress, and refuses a second read, as Chromium does", async () => {
  const window = new Window();
  const reader = new window.FileReader();
  const events: string[] = [];
  let abortLength: unknown;
  for (const type of ["loadstart", "load", "abort", "loadend"]) {
    reader.addEventListener(type, () => events.push(`${type}@${reader.readyState}`));
  }
  reader.addEventListener("abort", (event) => {
    const { lengthComputable, loaded, total } = event as unknown as ProgressEvent;
    abortLength = { lengthComputable, loaded, total };
  });

  reader.abort();
  expect(reader.readyState).toBe(window.FileReader.EMPTY);
  expect(events).toEqual([]);

  reader.readAsText(new window.Blob(["abc"]));
  expect(() => reader.readAsText(new window.Blob(["def"]))).toThrow(
    expect.objectContaining({
      name: "InvalidStateError",
      message:
        "Failed to execute 'readAsText' on 'FileReader': The object is already busy reading Blobs."
    })
  );
  reader.abort();
  expect(events).toEqual(["abort@2", "loadend@2"]);
  expect(abortLength).toEqual({ lengthComputable: false, loaded: 0, total: 0 });
  await window[HAPPY_DOM_API].waitUntilComplete();
  // The aborted read loads nothing.
  expect(events).toEqual(["abort@2", "loadend@2"]);
  expect(reader.result).toBeNull();

  events.length = 0;
  reader.readAsText(new window.Blob(["xyz"]));
  await window[HAPPY_DOM_API].waitUntilComplete();
  reader.abort();
  // A finished read keeps its result.
  expect(events).toEqual(["loadstart@1", "load@2", "loadend@2"]);
  expect(reader.result).toBe("xyz");
});
