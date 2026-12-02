// A pre-bundled dependency with module state, like Solid's sharedConfig: every file that imports
// it should get a fresh instance, as in Chromium.
let visits = 0;
export function visit() {
  return ++visits;
}
