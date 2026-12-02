const blobBufferSymbol = Symbol.for("buffer");

export class Blob extends globalThis.Blob {
  readonly [blobBufferSymbol]: Buffer;

  constructor(blobParts: BlobPart[] = [], options: BlobPropertyBag = {}) {
    super(blobParts, options);
    this[blobBufferSymbol] = Buffer.concat(blobParts.map(blobPartToBuffer));
  }

  slice(start?: number, end?: number, contentType?: string): Blob {
    const size = this[blobBufferSymbol].length;
    const normalizedStart = normalizeSliceIndex(start, size, 0);
    const normalizedEnd = normalizeSliceIndex(end, size, size);
    const bytes = new Uint8Array(this[blobBufferSymbol].subarray(normalizedStart, normalizedEnd));
    return new Blob([bytes], {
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

function blobPartToBuffer(part: BlobPart): Buffer {
  if (typeof part === "string") {
    return Buffer.from(part);
  }
  if (part instanceof ArrayBuffer) {
    return Buffer.from(part);
  }
  if (ArrayBuffer.isView(part)) {
    return Buffer.from(part.buffer, part.byteOffset, part.byteLength);
  }
  const buffer = (part as unknown as { [blobBufferSymbol]?: Buffer })[blobBufferSymbol];
  if (buffer) {
    return buffer;
  }
  return Buffer.alloc(0);
}

function normalizeSliceIndex(value: number | undefined, size: number, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  const integer = Math.trunc(Number(value));
  if (!Number.isFinite(integer)) {
    return 0;
  }
  if (integer < 0) {
    return Math.max(size + integer, 0);
  }
  return Math.min(integer, size);
}
