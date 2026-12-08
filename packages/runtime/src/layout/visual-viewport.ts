import { defineEventHandlerAttributes, Event, EventTarget, trustedEvent } from "../events/event.js";

interface ViewportWindow {
  readonly document: {
    readonly documentElement: {
      clientWidth: number;
      clientHeight: number;
      scrollLeft: number;
      scrollTop: number;
    } | null;
  };
  addEventListener(type: string, listener: (event: Event) => void): void;
}

const viewportWindows = new WeakMap<VisualViewport, ViewportWindow>();

/**
 * The visual viewport of a window. Nothing is pinch-zoomed, so it covers the
 * whole layout viewport: its size is the root element's client size, which
 * excludes scrollbars, as in browsers; its offsets are 0; and its page
 * offsets are the window's scroll position. Its offsets within the layout
 * viewport never move, so it fires no `scroll` or `scrollend` when the window
 * scrolls, as in Chromium; it fires `resize` when the window's viewport does
 * (the window's trusted resize event, not one a page dispatches).
 */
export class VisualViewport extends EventTarget {
  constructor(window?: ViewportWindow) {
    super();
    if (!window) {
      throw new TypeError("Illegal constructor");
    }
    viewportWindows.set(this, window);
    window.addEventListener("resize", (event) => {
      if (event.isTrusted && (event._internalTarget as unknown) === window) {
        this.dispatchEvent(trustedEvent(new Event("resize")));
      }
    });
  }

  get offsetLeft(): number {
    return 0;
  }

  get offsetTop(): number {
    return 0;
  }

  // The root's scroll offsets, not the window's scrollX and scrollY: those are
  // [Replaceable], and a page assigning them doesn't scroll (Chromium).
  get pageLeft(): number {
    return viewportWindowOf(this).document.documentElement?.scrollLeft ?? 0;
  }

  get pageTop(): number {
    return viewportWindowOf(this).document.documentElement?.scrollTop ?? 0;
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

// Event handler attributes are prototype accessors, as WebIDL defines them.
export interface VisualViewport {
  onresize: ((this: VisualViewport, event: Event) => unknown) | null;
  onscroll: ((this: VisualViewport, event: Event) => unknown) | null;
  onscrollend: ((this: VisualViewport, event: Event) => unknown) | null;
}
defineEventHandlerAttributes(VisualViewport.prototype, ["resize", "scroll", "scrollend"]);
