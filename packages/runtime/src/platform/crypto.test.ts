import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { Window } from "../index.js";

const nodeCrypto = process.getBuiltinModule("node:crypto");

function windowCrypto(): Crypto {
  return (new Window() as unknown as { crypto: Crypto }).crypto;
}

function thrown(run: () => unknown): { name: string; type: string } | undefined {
  try {
    run();
  } catch (error) {
    return { name: (error as Error).name, type: (error as object).constructor.name };
  }
  return undefined;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("window crypto", () => {
  it("fills every integer typed array in place and returns it", () => {
    const crypto = windowCrypto();
    for (const Type of [
      Int8Array,
      Uint8Array,
      Uint8ClampedArray,
      Int16Array,
      Uint16Array,
      Int32Array,
      Uint32Array,
      BigInt64Array,
      BigUint64Array
    ]) {
      const array = new Type(64);
      expect(crypto.getRandomValues(array)).toBe(array);
      // 64 zero elements stay all zero with probability 2^-512.
      expect(array.some((value: number | bigint) => value !== 0 && value !== 0n)).toBe(true);
    }
    // Node's Buffer is a Uint8Array.
    const buffer = Buffer.alloc(16);
    expect(crypto.getRandomValues(buffer)).toBe(buffer);
  });

  it("fills only a view's own bytes", () => {
    const crypto = windowCrypto();
    const bytes = new Uint8Array(64);
    const view = new Uint32Array(bytes.buffer, 16, 4);
    expect(crypto.getRandomValues(view)).toBe(view);
    expect(bytes.subarray(0, 16).every((byte) => byte === 0)).toBe(true);
    expect(bytes.subarray(32).every((byte) => byte === 0)).toBe(true);
    expect(bytes.subarray(16, 32).some((byte) => byte !== 0)).toBe(true);
  });

  it("rejects what Node's getRandomValues rejects, with the same errors", () => {
    const crypto = windowCrypto();
    const host = globalThis.crypto;
    const cases: [string, (crypto: Crypto) => unknown][] = [
      ["Float32Array", (c) => c.getRandomValues(new Float32Array(4) as never)],
      ["Float64Array", (c) => c.getRandomValues(new Float64Array(4) as never)],
      ["DataView", (c) => c.getRandomValues(new DataView(new ArrayBuffer(4)) as never)],
      ["array", (c) => c.getRandomValues([1, 2] as never)],
      ["over 65,536 bytes", (c) => c.getRandomValues(new Uint8Array(65_537))],
      ["no argument", (c) => (c.getRandomValues as () => unknown)()]
    ];
    for (const [label, run] of cases) {
      const error = thrown(() => run(crypto));
      expect(error).toBeDefined();
      expect([label, error]).toEqual([label, thrown(() => run(host))]);
    }
    const typeMismatch = { name: "TypeMismatchError", type: "DOMException" };
    expect(thrown(() => cases[0]![1](crypto))).toEqual(typeMismatch);
    expect(thrown(() => cases[1]![1](crypto))).toEqual(typeMismatch);
    expect(thrown(() => cases[2]![1](crypto))).toEqual(typeMismatch);
    // Node 26 throws its QuotaExceededError class, a DOMException subclass.
    expect(thrown(() => cases[4]![1](crypto))?.name).toBe("QuotaExceededError");
    expect(crypto.getRandomValues(new Uint8Array(65_536)).length).toBe(65_536);
    const detached = new ArrayBuffer(8);
    structuredClone(detached, { transfer: [detached] });
    expect(thrown(() => crypto.getRandomValues(new Uint8Array(detached)))).toEqual(
      thrown(() => host.getRandomValues(new Uint8Array(detached)))
    );
  });

  it("rejects calls on another this, as Node's methods do", () => {
    const crypto = windowCrypto();
    const { getRandomValues, randomUUID } = crypto;
    const subtle = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(crypto), "subtle")!.get!;
    for (const run of [
      () => getRandomValues.call({}, new Uint8Array(4)),
      () => getRandomValues(new Uint8Array(4)),
      () => randomUUID.call({}),
      () => subtle.call({})
    ]) {
      expect(thrown(run)).toEqual({ name: "TypeError", type: "TypeError" });
    }
    expect(getRandomValues.call(crypto, new Uint8Array(4))).toHaveLength(4);
  });

  it("looks like Node's Crypto object", () => {
    const window = new Window() as unknown as { crypto: Crypto; Crypto: typeof Crypto };
    const crypto = window.crypto;
    expect(crypto).toBeInstanceOf(window.Crypto);
    expect(window.Crypto).toBe(globalThis.Crypto);
    expect(Object.prototype.toString.call(crypto)).toBe("[object Crypto]");
    expect(Reflect.ownKeys(crypto)).toEqual([]);
    expect(crypto.subtle).toBe(globalThis.crypto.subtle);
    expect(crypto.randomUUID()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
    for (const name of ["getRandomValues", "randomUUID"] as const) {
      const ours = crypto[name];
      const node = globalThis.crypto[name];
      expect([ours.name, ours.length]).toEqual([node.name, node.length]);
      const { value: _ours, ...attributes } = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(crypto),
        name
      )!;
      const { value: _node, ...nodeAttributes } = Object.getOwnPropertyDescriptor(
        Crypto.prototype,
        name
      )!;
      expect(attributes).toEqual(nodeAttributes);
    }
    // window.crypto is a [Replaceable]-style own accessor until read, then the same object.
    expect(window.crypto).toBe(crypto);
  });

  it("gives each window its own object and leaves Node's alone when a test patches it", () => {
    const first = windowCrypto();
    const second = windowCrypto();
    expect(first).not.toBe(second);
    const spy = vi.spyOn(first, "getRandomValues");
    const array = new Uint8Array(8);
    expect(first.getRandomValues(array)).toBe(array);
    expect(spy).toHaveBeenCalledOnce();
    expect(Object.hasOwn(globalThis.crypto, "getRandomValues")).toBe(false);
    expect(second.getRandomValues).not.toBe(first.getRandomValues);
    first.randomUUID = () => "00000000-0000-4000-8000-000000000000";
    expect(globalThis.crypto.randomUUID()).not.toBe("00000000-0000-4000-8000-000000000000");
  });

  it("hands out each CSPRNG byte once, in order", () => {
    const crypto = windowCrypto();
    const fills: Uint8Array[] = [];
    const randomFillSync = nodeCrypto.randomFillSync;
    vi.spyOn(nodeCrypto, "randomFillSync").mockImplementation(((buffer: Uint8Array) => {
      const result = randomFillSync(buffer);
      fills.push(Uint8Array.from(buffer));
      return result;
    }) as typeof randomFillSync);
    const handed: { bytes: Uint8Array; fills: number }[] = [];
    // 16-byte ids, nanoid's 21 bytes and an odd size, across several refills.
    for (let i = 0; i < 1200; i++) {
      const size = [16, 21, 7, 256][i % 4]!;
      const bytes = Uint8Array.from(crypto.getRandomValues(new Uint8Array(size)));
      handed.push({ bytes, fills: fills.length });
    }
    expect(fills.length).toBeGreaterThan(2);
    // After a refill, every returned byte is the next unused byte of the latest fill. A
    // refill happens only when the pool's tail is too short for the request.
    let offset = 0;
    let previous = 0;
    for (const { bytes, fills: count } of handed) {
      if (count === 0) continue;
      if (count !== previous) {
        expect(count).toBe(previous + 1);
        if (previous > 0) expect(offset + bytes.length).toBeGreaterThan(4096);
        previous = count;
        offset = 0;
      }
      expect(bytes).toEqual(fills[count - 1]!.subarray(offset, offset + bytes.length));
      offset += bytes.length;
    }
    // Larger requests go straight to Node.
    const large = new Uint8Array(257);
    const fillCount = fills.length;
    crypto.getRandomValues(large);
    expect(fills.length).toBe(fillCount);
  });
});
