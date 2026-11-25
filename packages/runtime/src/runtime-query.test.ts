import { compileSelector, parseHtmlDocumentNative, releaseSelector } from "@native-dom/native-core";
import { describe, expect, it } from "vite-plus/test";

describe("compiled selector binding", () => {
  const html = "<ul><li class=a>1</li><li>2</li><li class=a>3</li></ul><p>x</p>";

  it("writes ordered results into a caller range and reports overflow", () => {
    const native = parseHtmlDocumentNative(html);
    const root = native.documentNode();
    const handle = compileSelector("li");
    const expected = native.querySelectorAll(root, "li");
    expect(expected).toHaveLength(3);
    const out = new Float64Array(8).fill(-1);

    expect(native.querySelectorAllInto(root, handle, out, 2, 3)).toBe(3);
    expect([...out]).toEqual([-1, -1, ...expected, -1, -1, -1]);

    // Too little room: the full count comes back and nothing outside the range is written.
    out.fill(-1);
    expect(native.querySelectorAllInto(root, handle, out, 1, 2)).toBe(3);
    expect([out[0], ...out.subarray(3)]).toEqual([-1, -1, -1, -1, -1, -1]);
    expect(native.querySelectorAllInto(root, handle, out, 8, 0)).toBe(3);

    expect(native.querySelectorCompiled(root, handle)).toBe(expected[0]);
    expect(native.matchesSelectorCompiled(expected[1], handle)).toBe(true);
    expect(native.matchesSelectorCompiled(root, handle)).toBe(false);
    expect(native.closestCompiled(expected[1], handle)).toBe(expected[1]);
    releaseSelector(handle);
  });

  it("shares compiled selectors across documents", () => {
    const handle = compileSelector("li.a");
    const out = new Float64Array(4);
    for (const native of [
      parseHtmlDocumentNative(html),
      parseHtmlDocumentNative(`<b>${html}</b>`)
    ]) {
      const root = native.documentNode();
      const count = native.querySelectorAllInto(root, handle, out, 0, out.length);
      expect([...out.subarray(0, count)]).toEqual(native.querySelectorAll(root, "li.a"));
    }
    releaseSelector(handle);
  });

  it("rejects shared, detached, out-of-range, and non-Float64Array buffers", () => {
    const native = parseHtmlDocumentNative(html);
    const root = native.documentNode();
    const handle = compileSelector("li");
    const query = (out: unknown, offset = 0, capacity = 2) =>
      native.querySelectorAllInto(root, handle, out as Float64Array, offset, capacity);

    expect(() => query(new Float64Array(new SharedArrayBuffer(32)))).toThrow(
      "result arrays must use a non-shared ArrayBuffer"
    );
    const buffer = new ArrayBuffer(32);
    const detached = new Float64Array(buffer);
    structuredClone(buffer, { transfer: [buffer] });
    expect(() => query(detached)).toThrow("result array buffer is detached");
    expect(() => query(new Float64Array(4), 3, 2)).toThrow(
      "result range is outside the Float64Array"
    );
    expect(() => query(new Float64Array(4), 0xffff_ffff, 2)).toThrow(
      "result range is outside the Float64Array"
    );
    expect(() => query(new Uint32Array(4))).toThrow("expected a Float64Array");
    expect(() => query([0, 0, 0])).toThrow("expected a Float64Array");
    expect(() => query(new Float64Array(4).buffer)).toThrow("expected a Float64Array");
    // A resizable buffer is read at its length on entry; it cannot change during the call.
    const ResizableArrayBuffer = ArrayBuffer as unknown as new (
      byteLength: number,
      options: { maxByteLength: number }
    ) => ArrayBuffer;
    const resizable = new Float64Array(new ResizableArrayBuffer(32, { maxByteLength: 64 }));
    expect(query(resizable, 0, 4)).toBe(3);
    expect([...resizable.subarray(0, 3)]).toEqual(native.querySelectorAll(root, "li"));
    releaseSelector(handle);
  });

  it("rejects released and unknown selector handles", () => {
    const native = parseHtmlDocumentNative(html);
    const root = native.documentNode();
    const out = new Float64Array(4);
    const handle = compileSelector("li");
    expect(releaseSelector(handle)).toBe(true);
    expect(releaseSelector(handle)).toBe(false);
    expect(() => native.querySelectorCompiled(root, handle)).toThrow("unknown selector handle");
    expect(() => native.querySelectorAllInto(root, handle, out, 0, 4)).toThrow(
      "unknown selector handle"
    );
    expect(() => native.matchesSelectorCompiled(root, 0)).toThrow("unknown selector handle");
    expect(() => native.closestCompiled(root, -1)).toThrow("unknown selector handle");

    // A new selector may reuse the slot, but never the released handle.
    const reused = compileSelector("p");
    expect(reused).not.toBe(handle);
    expect(() => native.querySelectorCompiled(root, handle)).toThrow("unknown selector handle");
    expect(native.querySelectorCompiled(root, reused)).toBe(native.querySelector(root, "p"));
    releaseSelector(reused);
  });

  it("reports invalid selectors like the string API", () => {
    const native = parseHtmlDocumentNative(html);
    const root = native.documentNode();
    // The string API accepts this, so compiling it must succeed too.
    const lenient = compileSelector("a >");
    expect(native.querySelectorCompiled(root, lenient)).toBe(native.querySelector(root, "a >"));
    releaseSelector(lenient);
    for (const selector of ["", "[1", "1", "a,,b", ":hover"]) {
      let expected: unknown;
      try {
        native.querySelectorAll(root, selector);
      } catch (error) {
        expected = error;
      }
      expect(expected).toBeInstanceOf(Error);
      expect(() => compileSelector(selector)).toThrow((expected as Error).message);
    }
  });
});
