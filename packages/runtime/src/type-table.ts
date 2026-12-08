/**
 * Values by string key (event type, property name): a flat `[key, value, key, value, ...]`
 * array while there are few keys, a Map past that. Most tables hold one or two keys (a
 * target's event types, a declaration's cached reads), and an array of two costs about a
 * third of a Map (64 against 190 B on 64-bit Node).
 */
export type TypeTable<V> = (string | V)[] | Map<string, V>;
const FLAT_TABLE_KEYS = 8;

export function typeTableGet<V>(
  table: TypeTable<V> | null | undefined,
  type: string
): V | undefined {
  if (table == null) {
    return undefined;
  }
  if (Array.isArray(table)) {
    for (let index = 0; index < table.length; index += 2) {
      if (table[index] === type) {
        return table[index + 1] as V;
      }
    }
    return undefined;
  }
  return table.get(type);
}

/**
 * Sets `type`'s value in `table`, and returns the table: a new one when `type` was added to
 * a flat table (or none), so the caller stores it back.
 */
export function typeTableWith<V>(
  table: TypeTable<V> | null | undefined,
  type: string,
  value: V
): TypeTable<V> {
  if (table == null) {
    return [type, value];
  }
  if (!Array.isArray(table)) {
    return table.set(type, value);
  }
  for (let index = 0; index < table.length; index += 2) {
    if (table[index] === type) {
      table[index + 1] = value;
      return table;
    }
  }
  const length = table.length;
  if (length < FLAT_TABLE_KEYS * 2) {
    // A copy of the exact length, where push() would make room for 17 more.
    const grown = new Array<string | V>(length + 2);
    for (let index = 0; index < length; index++) {
      grown[index] = table[index];
    }
    grown[length] = type;
    grown[length + 1] = value;
    return grown;
  }
  return typeTableAsMap(table).set(type, value);
}

export function typeTableDelete<V>(table: TypeTable<V>, type: string): void {
  if (!Array.isArray(table)) {
    table.delete(type);
    return;
  }
  for (let index = 0; index < table.length; index += 2) {
    if (table[index] === type) {
      table.splice(index, 2);
      return;
    }
  }
}

export function typeTableAsMap<V>(table: TypeTable<V>): Map<string, V> {
  if (!Array.isArray(table)) {
    return table;
  }
  const map = new Map<string, V>();
  for (let index = 0; index < table.length; index += 2) {
    map.set(table[index] as string, table[index + 1] as V);
  }
  return map;
}
