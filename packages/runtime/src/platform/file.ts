// The window's Blob is Node's, subclassed so that slice() returns the
// window's Blob. Node converts the parts as Chromium does (a part that isn't a
// buffer or a Blob becomes its string, so new Blob([undefined]) holds
// "undefined"), and keeps the bytes, which slice() reads from.
export class Blob extends globalThis.Blob {
  slice(start?: number, end?: number, contentType?: string): Blob {
    const size = this.size;
    const normalizedStart = normalizeSliceIndex(start, size, 0);
    const normalizedEnd = normalizeSliceIndex(end, size, size);
    return new Blob([super.slice(normalizedStart, Math.max(normalizedStart, normalizedEnd))], {
      type: contentType
    });
  }

  toString(): string {
    return "[object Blob]";
  }
}

export class File extends Blob {
  readonly lastModified: number;
  readonly name: string;
  readonly webkitRelativePath = "";

  constructor(fileBits: BlobPart[] = [], fileName = "", options: FilePropertyBag = {}) {
    super(fileBits, options);
    this.name = String(fileName);
    this.lastModified = options.lastModified ?? Date.now();
  }

  get [Symbol.toStringTag](): string {
    return "File";
  }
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
