// window.location on Vitest's global, which is Node's global object and not the window.
// See docs/design/vitest-integration.md, "Unforgeable location".

/** The window members the global gets as non-configurable accessors, as Chromium has them. */
export const unforgeableGlobalKeys: ReadonlySet<string> = new Set(["location"]);

interface UnforgeableState {
  window: { location: { href: string } } | null;
}

const stateKey = Symbol.for("@native-dom/vitest:unforgeable");

/**
 * Defines `location` on `global` as an own, non-configurable accessor that reads the
 * window's Location, as Chromium's [LegacyUnforgeable] window.location: redefining or
 * deleting it throws in strict code, and assigning it navigates ([PutForwards=href]).
 * A non-configurable property can't be redefined, so a later setup on the same global
 * points the existing accessor at its window instead.
 */
export function installUnforgeableGlobals(
  global: object,
  window: { location: { href: string } }
): void {
  const existing = ownState(global);
  if (existing) {
    existing.window = window;
    return;
  }
  const state: UnforgeableState = { window };
  Object.defineProperty(global, stateKey, { configurable: true, value: state });
  Object.defineProperty(global, "location", {
    enumerable: true,
    configurable: false,
    get: () => state.window?.location,
    set(value: unknown) {
      if (state.window) {
        state.window.location.href = value as string;
      }
    }
  });
}

/** Detaches the accessors from the window at teardown; the global keeps them, unset. */
export function releaseUnforgeableGlobals(global: object): void {
  const state = ownState(global);
  if (state) {
    state.window = null;
  }
}

// Own only: a global made with Object.create(globalThis) inherits the realm global's state.
function ownState(global: object): UnforgeableState | undefined {
  return Object.getOwnPropertyDescriptor(global, stateKey)?.value as UnforgeableState | undefined;
}
