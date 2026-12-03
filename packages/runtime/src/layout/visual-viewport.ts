import { Event, EventTarget } from "../events/event.js";

interface ViewportWindow {
  readonly document: {
    readonly documentElement: { clientWidth: number; clientHeight: number } | null;
  };
  readonly scrollX: number;
  readonly scrollY: number;
  addEventListener(type: string, listener: (event: Event) => void): void;
}

type ViewportEventHandler = ((this: VisualViewport, event: Event) => unknown) | null;

const viewportWindows = new WeakMap<VisualViewport, ViewportWindow>();

/**
 * The visual viewport of a window. Nothing is pinch-zoomed, so it covers the
 * whole layout viewport: its size is the root element's client size, which
 * excludes scrollbars, as in browsers; its offsets are 0; and its page
 * offsets are the window's scroll position. It fires `resize` and `scroll`
 * when the window does.
 */
export class VisualViewport extends EventTarget {
  onresize: ViewportEventHandler = null;
  onscroll: ViewportEventHandler = null;
  onscrollend: ViewportEventHandler = null;

  constructor(window?: ViewportWindow) {
    super();
    if (!window) {
      throw new TypeError("Illegal constructor");
    }
    viewportWindows.set(this, window);
    for (const type of ["resize", "scroll", "scrollend"]) {
      window.addEventListener(type, (event) => {
        // Only the window's and its document's own events concern the
        // viewport, not ones that bubble up from elements.
        const target = event._internalTarget as { defaultView?: unknown } | null;
        if (target === window || target?.defaultView === window) {
          this.dispatchEvent(new Event(type));
        }
      });
    }
  }

  get offsetLeft(): number {
    return 0;
  }

  get offsetTop(): number {
    return 0;
  }

  get pageLeft(): number {
    return viewportWindowOf(this).scrollX;
  }

  get pageTop(): number {
    return viewportWindowOf(this).scrollY;
  }

  get width(): number {
    return viewportWindowOf(this).document.documentElement?.clientWidth ?? 0;
  }

  get height(): number {
    return viewportWindowOf(this).document.documentElement?.clientHeight ?? 0;
  }

  get scale(): number {
    return 1;
  }

  get [Symbol.toStringTag](): string {
    return "VisualViewport";
  }
}

function viewportWindowOf(viewport: VisualViewport): ViewportWindow {
  const window = viewportWindows.get(viewport);
  if (!window) {
    throw new TypeError("Illegal invocation");
  }
  return window;
}
