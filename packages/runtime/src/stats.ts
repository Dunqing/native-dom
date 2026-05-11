import type { NativeDocument as NativeDocumentBinding } from "@native-dom/native-core";

export interface RuntimeStatsSnapshot {
  enabled: boolean;
  nativeCalls: Record<string, number>;
  operations: Record<string, number>;
  wrappers: {
    created: number;
    cacheHits: number;
    documentHits: number;
    byKind: Record<string, number>;
  };
}

interface MutableRuntimeStats {
  enabled: boolean;
  nativeCalls: Record<string, number>;
  operations: Record<string, number>;
  wrappers: {
    created: number;
    cacheHits: number;
    documentHits: number;
    byKind: Record<string, number>;
  };
}

export const runtimeStats: MutableRuntimeStats = createRuntimeStats(false);

const nativeDocumentProxyCache = new WeakMap<object, NativeDocumentBinding>();

export function resetRuntimeStats(enabled = true): RuntimeStatsSnapshot {
  runtimeStats.enabled = enabled;
  runtimeStats.nativeCalls = emptyCounterMap();
  runtimeStats.operations = emptyCounterMap();
  runtimeStats.wrappers = {
    created: 0,
    cacheHits: 0,
    documentHits: 0,
    byKind: emptyCounterMap()
  };
  return getRuntimeStats();
}

export function setRuntimeStatsEnabled(enabled: boolean): RuntimeStatsSnapshot {
  runtimeStats.enabled = enabled;
  return getRuntimeStats();
}

export function getRuntimeStats(): RuntimeStatsSnapshot {
  return {
    enabled: runtimeStats.enabled,
    nativeCalls: snapshotCounterMap(runtimeStats.nativeCalls),
    operations: snapshotCounterMap(runtimeStats.operations),
    wrappers: {
      created: runtimeStats.wrappers.created,
      cacheHits: runtimeStats.wrappers.cacheHits,
      documentHits: runtimeStats.wrappers.documentHits,
      byKind: snapshotCounterMap(runtimeStats.wrappers.byKind)
    }
  };
}

export function recordNativeCall(name: string): void {
  if (!runtimeStats.enabled) {
    return;
  }
  incrementCounter(runtimeStats.nativeCalls, name);
}

export function recordOperation(name: string): void {
  if (!runtimeStats.enabled) {
    return;
  }
  incrementCounter(runtimeStats.operations, name);
}

export function recordWrapperCreated(kind: string): void {
  if (!runtimeStats.enabled) {
    return;
  }
  runtimeStats.wrappers.created++;
  incrementCounter(runtimeStats.wrappers.byKind, kind);
}

export function prepareNativeDocument(native: NativeDocumentBinding): NativeDocumentBinding {
  return runtimeStats.enabled ? instrumentNativeDocument(native) : native;
}

function createRuntimeStats(enabled: boolean): MutableRuntimeStats {
  return {
    enabled,
    nativeCalls: emptyCounterMap(),
    operations: emptyCounterMap(),
    wrappers: {
      created: 0,
      cacheHits: 0,
      documentHits: 0,
      byKind: emptyCounterMap()
    }
  };
}

function emptyCounterMap(): Record<string, number> {
  return Object.create(null) as Record<string, number>;
}

function snapshotCounterMap(counts: Record<string, number>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(counts).sort(([left], [right]) => left.localeCompare(right))
  );
}

function incrementCounter(counts: Record<string, number>, name: string): void {
  counts[name] = (counts[name] ?? 0) + 1;
}

function instrumentNativeDocument(native: NativeDocumentBinding): NativeDocumentBinding {
  if (!runtimeStats.enabled || typeof native !== "object" || native === null) {
    return native;
  }
  const cached = nativeDocumentProxyCache.get(native as object);
  if (cached) {
    return cached;
  }

  const functionCache = new Map<PropertyKey, unknown>();
  const proxy = new Proxy(native as object, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof value !== "function") {
        return value;
      }
      if (functionCache.has(property)) {
        return functionCache.get(property);
      }
      const wrapped = (...args: unknown[]) => {
        recordNativeCall(String(property));
        return Reflect.apply(value, target, args);
      };
      functionCache.set(property, wrapped);
      return wrapped;
    }
  }) as NativeDocumentBinding;
  nativeDocumentProxyCache.set(native as object, proxy);
  return proxy;
}
