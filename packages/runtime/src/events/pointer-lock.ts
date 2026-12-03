// The Pointer Lock API as headless Chromium 158 runs it: a request needs no user
// activation and is granted on a later task, without a real pointer to lock, and
// unadjustedMovement is refused as on a platform without raw input. The lock itself is
// the document's pointer-lock element (Document#_pointerLockElementRaw); moving the
// mouse while locked is up to the input source (@native-dom/vitest's pointer moves).
import { DOMException } from "../errors.js";
import type { Document, Element } from "../index.js";
import { hostScheduleTask } from "../window/host-timers.js";
import { Event, trustedEvent } from "./event.js";

/**
 * A document's lock requests: `issued` numbers them, those numbered up to `cancelled`
 * were cancelled by exitPointerLock, and `pending` are waiting for their grant.
 */
interface LockRequests {
  issued: number;
  cancelled: number;
  pending: number;
}
const lockRequests = new WeakMap<Document, LockRequests>();

export function requestPointerLock(element: Element, options: unknown): Promise<void> {
  if (options !== undefined && options !== null && typeof options !== "object") {
    return Promise.reject(
      new TypeError(
        "Failed to execute 'requestPointerLock' on 'Element': The provided value is not of type 'PointerLockOptions'."
      )
    );
  }
  // Chromium: headless has no raw mouse input to give.
  if ((options as { unadjustedMovement?: unknown } | null | undefined)?.unadjustedMovement) {
    return Promise.reject(
      new DOMException(
        "The options asked for in this request are not supported on this platform.",
        "NotSupportedError"
      )
    );
  }
  // An element always has a node document.
  const document = element.ownerDocument as Document;
  if (!element.isConnected) {
    queuePointerLockEvent(document, "pointerlockerror");
    return Promise.reject(removedFromDOM());
  }
  let requests = lockRequests.get(document);
  if (requests === undefined) {
    requests = { issued: 0, cancelled: 0, pending: 0 };
    lockRequests.set(document, requests);
  }
  // Chromium: a document that holds the lock moves it at once; the grant still comes later.
  if (document._pointerLockElementRaw() !== null) {
    document._setPointerLockElement(element);
  }
  const id = ++requests.issued;
  requests.pending++;
  const state = requests;
  return new Promise((resolve, reject) => {
    hostScheduleTask(() => {
      state.pending--;
      if (document._associatedWindow.closed) {
        return;
      }
      // exitPointerLock before the grant resolves the request without a lock, as in Chromium.
      if (id <= state.cancelled) {
        resolve();
        return;
      }
      if (!element.isConnected || element.ownerDocument !== document) {
        reject(removedFromDOM());
        queuePointerLockEvent(document, "pointerlockerror");
        return;
      }
      document._setPointerLockElement(element);
      resolve();
      // The promise settles before pointerlockchange fires, as in Chromium.
      queuePointerLockEvent(document, "pointerlockchange");
    });
  });
}

export function exitPointerLock(document: Document): void {
  const requests = lockRequests.get(document);
  const pending = requests !== undefined && requests.pending > 0;
  if (document._pointerLockElementRaw() === null && !pending) {
    return;
  }
  if (pending) {
    requests.cancelled = requests.issued;
  }
  document._setPointerLockElement(null);
  queuePointerLockEvent(document, "pointerlockchange");
}

/** Fires pointerlockchange or pointerlockerror at the document on a later task. */
export function queuePointerLockEvent(
  document: Document,
  type: "pointerlockchange" | "pointerlockerror"
): void {
  hostScheduleTask(() => {
    if (!document._associatedWindow.closed) {
      document.dispatchEvent(trustedEvent(new Event(type)));
    }
  });
}

function removedFromDOM(): DOMException {
  return new DOMException(
    "Failed to execute 'requestPointerLock' on 'Element': Target Element removed from DOM",
    "WrongDocumentError"
  );
}
