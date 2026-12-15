// Chromium has one Blob and one File. A window here has its own, which extend
// Node's, while Node hands out its own Blob from Response and Request blob()
// and fetch() results, and its own File from formData() and its File
// constructor. So Node's count as the window's (Symbol.hasInstance below), and
// instanceof, expect.any(Blob), FormData and FileReader take either, while
// Node APIs that take Blobs and Files take the window's (docs/design/environments.md,
// "One Blob").
const HostBlob = globalThis.Blob;
const HostFile = globalThis.File;
const hostSlice = HostBlob.prototype.slice;

// The window's Blob is Node's, subclassed so that slice() returns the
// window's Blob. Node converts the parts as Chromium does (a part that isn't a
// buffer or a Blob becomes its string, so new Blob([undefined]) holds
// "undefined"), and keeps the bytes, which slice() reads from.
export class Blob extends HostBlob {
  static [Symbol.hasInstance](value: unknown): boolean {
    // A subclass of the window's Blob keeps the ordinary check.
    return this === Blob ? value instanceof HostBlob : ordinaryHasInstance(this, value);
  }

  constructor(...args: ConstructorParameters<typeof HostBlob>) {
    super(...args);
    hideHostState(this);
  }

  slice(start?: number, end?: number, contentType?: string): Blob {
    return sliceBlob(this, start, end, contentType);
  }

  toString(): string {
    return "[object Blob]";
  }
}

// Node's File, so name and lastModified are its prototype getters and Node's
// structured clone and inspect keep them. It isn't a subclass of the window's
// Blob (Object.getPrototypeOf(File) is Node's File), but is an instance of it
// through Blob's Symbol.hasInstance.
export class File extends HostFile {
  static [Symbol.hasInstance](value: unknown): boolean {
    return this === File ? value instanceof HostFile : ordinaryHasInstance(this, value);
  }

  constructor(fileBits: BlobPart[], fileName: string, options?: FilePropertyBag | null) {
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to construct 'File': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    // The dictionary's members once each, in Chromium's (alphabetical) order.
    const endings = options?.endings;
    const lastModified = options?.lastModified;
    const type = options?.type;
    super(fileBits, fileName, {
      endings,
      // A WebIDL long long, as in Chromium: NaN and infinities are 0, fractions truncate.
      lastModified: lastModified === undefined ? undefined : toLongLong(lastModified),
      type
    });
    hideHostState(this);
  }

  get webkitRelativePath(): string {
    return "";
  }

  slice(start?: number, end?: number, contentType?: string): Blob {
    return sliceBlob(this, start, end, contentType);
  }
}

// Node stores internal slots on enumerable symbols, including File's
// lastModified on newer versions. Keep them for Node's getters and cloning,
// but leave them out of object spreads and deep comparisons as in Chromium.
function hideHostState(blob: globalThis.Blob): void {
  for (const key of Object.getOwnPropertySymbols(blob)) {
    Object.defineProperty(blob, key, { enumerable: false });
  }
}

/** Whether `value` is the window's own File, not Node's. */
export function isWindowFile(value: unknown): value is File {
  return ordinaryHasInstance(File, value);
}

function ordinaryHasInstance(constructor: Function, value: unknown): boolean {
  return Function.prototype[Symbol.hasInstance].call(constructor, value);
}

function toLongLong(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) + 0 : 0;
}

function sliceBlob(
  blob: globalThis.Blob,
  start: number | undefined,
  end: number | undefined,
  contentType: string | undefined
): Blob {
  const size = blob.size;
  const normalizedStart = normalizeSliceIndex(start, size, 0);
  const normalizedEnd = normalizeSliceIndex(end, size, size);
  return new Blob(
    [hostSlice.call(blob, normalizedStart, Math.max(normalizedStart, normalizedEnd))],
    { type: contentType }
  );
}

// Converts a slice() index as WebIDL's [Clamp] long long does, as Chromium
// does: NaN is 0, infinities clamp, and fractions round half to even.
function normalizeSliceIndex(value: number | undefined, size: number, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  let index = Number(value);
  if (Number.isNaN(index)) {
    return 0;
  }
  if (Number.isFinite(index)) {
    const floor = Math.floor(index);
    const fraction = index - floor;
    index = fraction > 0.5 || (fraction === 0.5 && floor % 2 !== 0) ? floor + 1 : floor;
  }
  if (index < 0) {
    return Math.max(size + index, 0);
  }
  return Math.min(index, size);
}
