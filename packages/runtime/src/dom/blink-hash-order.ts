// The iteration order of a Blink HashMap<String, String>. Chromium 158 builds a processing
// instruction's attribute list from one (ProcessingInstruction::ProcessAttributesIfNeeded), so
// getAttributeNames() lists parsed attributes in this order rather than in data order:
// `a="1" c="2"` and `c="1" a="2"` both give ["c", "a"]. Ported from Chromium 158.0.8127.88:
// third_party/rapidhash/rapidhash.h, wtf/text/string_hasher.h (HashString24,
// HashWideString24) and wtf/hash_table.h (insert, Expand, Rehash). 400 random sets of 1 to 40
// names, with non-Latin-1 names and names over 48 bytes, gave Chromium's order in all 400.

const MASK_64 = (1n << 64n) - 1n;
const SEED = 0xbdd89aa982704029n;
const SECRET_0 = 0x2d358dccaa6c78a5n;
const SECRET_1 = 0x8bb84b93962eacc9n;
const SECRET_2 = 0x4b33a62ed433d4a3n;

function mix(a: bigint, b: bigint): bigint {
  const product = a * b;
  return (product & MASK_64) ^ (product >> 64n);
}

function read32(bytes: Uint8Array, offset: number): bigint {
  return BigInt(
    (bytes[offset]! |
      (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) |
      (bytes[offset + 3]! << 24)) >>>
      0
  );
}

function read64(bytes: Uint8Array, offset: number): bigint {
  return read32(bytes, offset) | (read32(bytes, offset + 4) << 32n);
}

/** rapidhash with Chromium's seed and secrets. */
function rapidhash(bytes: Uint8Array): bigint {
  const length = bytes.length;
  let seed = SEED ^ mix(SEED ^ SECRET_0, SECRET_1) ^ BigInt(length);
  let a: bigint;
  let b: bigint;
  if (length <= 16) {
    if (length >= 4) {
      const last = length - 4;
      const delta = (length & 24) >> (length >> 3);
      a = (read32(bytes, 0) << 32n) | read32(bytes, last);
      b = (read32(bytes, delta) << 32n) | read32(bytes, last - delta);
    } else if (length > 0) {
      a =
        (BigInt(bytes[0]!) << 56n) |
        (BigInt(bytes[length >> 1]!) << 32n) |
        BigInt(bytes[length - 1]!);
      b = 0n;
    } else {
      a = 0n;
      b = 0n;
    }
  } else {
    let remaining = length;
    let offset = 0;
    if (remaining > 48) {
      let see1 = seed;
      let see2 = seed;
      do {
        seed = mix(read64(bytes, offset) ^ SECRET_0, read64(bytes, offset + 8) ^ seed);
        see1 = mix(read64(bytes, offset + 16) ^ SECRET_1, read64(bytes, offset + 24) ^ see1);
        see2 = mix(read64(bytes, offset + 32) ^ SECRET_2, read64(bytes, offset + 40) ^ see2);
        offset += 48;
        remaining -= 48;
      } while (remaining >= 48);
      seed ^= see1 ^ see2;
    }
    if (remaining > 16) {
      seed = mix(read64(bytes, offset) ^ SECRET_2, read64(bytes, offset + 8) ^ seed ^ SECRET_1);
      if (remaining > 32) {
        seed = mix(read64(bytes, offset + 16) ^ SECRET_2, read64(bytes, offset + 24) ^ seed);
      }
    }
    a = read64(bytes, offset + remaining - 16);
    b = read64(bytes, offset + remaining - 8);
  }
  a ^= SECRET_1;
  b ^= seed;
  const product = a * b;
  return mix((product & MASK_64) ^ SECRET_0 ^ BigInt(length), (product >> 64n) ^ SECRET_1);
}

/** StringImpl's 24-bit hash: of the Latin-1 bytes when every unit fits, else of UTF-16LE. */
function stringHash(value: string): number {
  let latin1 = true;
  for (let index = 0; index < value.length; index++) {
    if (value.charCodeAt(index) > 0xff) {
      latin1 = false;
      break;
    }
  }
  const bytes = new Uint8Array(latin1 ? value.length : value.length * 2);
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    if (latin1) {
      bytes[index] = unit;
    } else {
      bytes[index * 2] = unit & 0xff;
      bytes[index * 2 + 1] = unit >> 8;
    }
  }
  // MaskTop8Bits: StringImpl keeps the top 8 bits for flags, and 0 means "not computed".
  return Number(rapidhash(bytes) & 0xffffffn) || 0x800000;
}

/** Inserts into an open-addressing table with quadratic probing; false for a duplicate. */
function insert(table: Array<string | undefined>, key: string, hash: number): boolean {
  const mask = table.length - 1;
  let index = hash & mask;
  for (let probes = 1; table[index] !== undefined; probes++) {
    if (table[index] === key) {
      return false;
    }
    index = (index + probes) & mask;
  }
  table[index] = key;
  return true;
}

/**
 * The order a Blink HashMap iterates `keys` in after they are inserted in this order. Tables
 * start at 8 buckets and double when half full, re-inserting in bucket order.
 */
export function blinkHashMapOrder(keys: readonly string[]): string[] {
  const hashes = new Map<string, number>();
  let table: Array<string | undefined> = new Array<string | undefined>(8);
  let count = 0;
  for (const key of keys) {
    const hash = stringHash(key);
    hashes.set(key, hash);
    if (insert(table, key, hash) && ++count * 2 >= table.length) {
      const grown = new Array<string | undefined>(table.length * 2);
      for (const existing of table) {
        if (existing !== undefined) {
          insert(grown, existing, hashes.get(existing)!);
        }
      }
      table = grown;
    }
  }
  return table.filter((key): key is string => key !== undefined);
}
