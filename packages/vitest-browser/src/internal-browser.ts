// Stands in for `vitest/internal/browser` when @vitest/browser/dist imports it
// (see the plugin in index.ts). Everything is Vitest's own except
// `stringify`, which returns what Vitest's returns, faster for DOM nodes.
//
// Vitest's stringify (@vitest/utils display.js) formats the value again with
// maxDepth halved while the result is at least maxLength long. prettyDOM starts
// it at Infinity, so a body that prints past 7,000 characters is serialized in
// full about 50 times (maxDepth 2^52, 2^51, ... down to the tree's height)
// before maxDepth starts cutting the tree. Each of those prints the same thing:
// pretty-format prints a DOM element as a leaf only when its nesting level
// passes maxDepth. Inside Chromium that is cheap; in Node it runs through the
// DOM wrappers, and chai's toThrow() reads the message of every
// "Cannot find element" error. Here the full tree is printed once and reused
// for every maxDepth at or above its height.
export * from "vitest/internal/browser";
import { stringify as vitestStringify } from "vitest/internal/browser";

type StringifyOptions = { maxLength?: number; [key: string]: unknown };

// The deepest element nesting level under `node` (the node itself is level 1),
// counting shadow roots' children at their host's children's level, as
// pretty-format's DOMElement plugin does. null when `node` is not a DOM node.
function elementHeight(node: any): number | null {
  if (node === null || typeof node !== "object" || typeof node.nodeType !== "number") return null;
  if (node.nodeType !== 1 && node.nodeType !== 11) return 1;
  let height = 1;
  const stack: Array<[any, number]> = [[node, 1]];
  while (stack.length) {
    const [parent, level] = stack.pop()!;
    if (level > height) height = level;
    for (let child = parent.firstElementChild; child; child = child.nextElementSibling) {
      stack.push([child, level + 1]);
    }
    const shadow = parent.nodeType === 1 ? parent.shadowRoot : null;
    if (shadow) {
      for (let child = shadow.firstElementChild; child; child = child.nextElementSibling) {
        stack.push([child, level + 1]);
      }
    }
  }
  return height;
}

function fastStringify(object: unknown, maxDepth = 10, options: StringifyOptions = {}): string {
  const height = elementHeight(object);
  if (height === null) return vitestStringify(object, maxDepth, options);
  const limit = options.maxLength ?? 1e4;
  // maxLength: Infinity formats once, without Vitest's halving loop, which the
  // loop below repeats.
  const once = (depth: number) =>
    vitestStringify(object, depth, { ...options, maxLength: Infinity });
  let full: string | undefined;
  let depth = maxDepth;
  for (;;) {
    const result = depth >= height ? (full ??= once(depth)) : once(depth);
    if (!(result.length >= limit && depth > 1)) return result;
    depth = Math.floor(Math.min(depth, Number.MAX_SAFE_INTEGER) / 2);
  }
}

export const stringify: typeof vitestStringify = fastStringify as typeof vitestStringify;
