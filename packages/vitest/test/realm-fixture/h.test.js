import { expect, it, vi } from "vitest";

// First in the file: the realm's prototypes are found on the first clone, here while fake
// timers have replaced Date.
it("keeps the realm's own prototypes when a global is replaced", () => {
  vi.useFakeTimers();
  try {
    structuredClone({});
  } finally {
    vi.useRealTimers();
  }
  expect(Object.getPrototypeOf(structuredClone(new Date(0)))).toBe(Date.prototype);
});

it("gives structuredClone's copies the realm's prototypes", () => {
  const view = new Uint8Array([1, 2]);
  const cause = new RangeError("inner");
  const copy = structuredClone({
    array: [{ nested: [1] }],
    map: new Map([[{ key: 1 }, [2]]]),
    set: new Set([{ member: 1 }]),
    date: new Date(0),
    regexp: /a/g,
    error: new TypeError("outer", { cause }),
    view,
    data: new DataView(new ArrayBuffer(4)),
    number: Object(1),
    bare: Object.create(null)
  });
  expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
  expect(copy.array).toBeInstanceOf(Array);
  expect(Object.getPrototypeOf(copy.array[0])).toBe(Object.prototype);
  expect(copy.array[0].nested).toBeInstanceOf(Array);
  expect(copy.map).toBeInstanceOf(Map);
  const [[key, value]] = copy.map;
  expect(Object.getPrototypeOf(key)).toBe(Object.prototype);
  expect(value).toBeInstanceOf(Array);
  expect(copy.set).toBeInstanceOf(Set);
  expect(Object.getPrototypeOf([...copy.set][0])).toBe(Object.prototype);
  expect(copy.date).toBeInstanceOf(Date);
  expect(copy.regexp).toBeInstanceOf(RegExp);
  expect(copy.error).toBeInstanceOf(TypeError);
  expect(copy.error.cause).toBeInstanceOf(RangeError);
  expect(copy.view).toBeInstanceOf(Uint8Array);
  expect(copy.view.buffer).toBeInstanceOf(ArrayBuffer);
  expect([...copy.view]).toEqual([1, 2]);
  expect(copy.data).toBeInstanceOf(DataView);
  expect(copy.data.buffer).toBeInstanceOf(ArrayBuffer);
  expect(copy.number).toBeInstanceOf(Number);
  expect(Object.getPrototypeOf(copy.bare)).toBe(Object.prototype);
  expect(structuredClone([1])).toBeInstanceOf(Array);
  const sparse = structuredClone([new Map(), , new Set()]);
  expect(sparse[0]).toBeInstanceOf(Map);
  expect(1 in sparse).toBe(false);
  expect(sparse[2]).toBeInstanceOf(Set);
  const shared = structuredClone(new Int32Array(new SharedArrayBuffer(8)));
  expect(shared).toBeInstanceOf(Int32Array);
  expect(shared.buffer).toBeInstanceOf(SharedArrayBuffer);
  expect(structuredClone(new DOMRect(1, 2, 3, 4))).toBeInstanceOf(DOMRect);
});

it("returns canvas values with this realm's prototypes", async () => {
  const canvas = new OffscreenCanvas(2, 2);
  const context = canvas.getContext("2d");
  expect(context.getLineDash()).toBeInstanceOf(Array);
  expect(context.getImageData(0, 0, 1, 1).data).toBeInstanceOf(Uint8ClampedArray);
  expect(() => context.fill("invalid")).toThrow(TypeError);
  const encoding = canvas.convertToBlob();
  expect(encoding).toBeInstanceOf(Promise);
  expect(await encoding).toBeInstanceOf(Blob);
});
