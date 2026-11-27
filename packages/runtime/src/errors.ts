// The platform's DOMException, so errors native-dom throws carry the
// standard name, legacy code and constants, and are instances of the same
// DOMException class that window.DOMException and test harnesses check.
export const DOMException = globalThis.DOMException;
export type DOMException = globalThis.DOMException;
