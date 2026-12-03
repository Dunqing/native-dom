// `native-dom/no-constant-mirror` reports assertions that restate an
// imported constant, such as `expect(DEFAULT_TIMEOUT).toBe(5000)`.

import {
  definitionsOf,
  isFunction,
  unwrap,
  type Identifier,
  type Node,
  type Rule
} from "../shared.ts";

const MATCHERS = new Set(["toBe", "toEqual", "toStrictEqual"]);
/** Members that read runtime state, not a constant's value. */
const STATE_MEMBERS = new Set(["values", "state", "current"]);
/**
 * Members that read a collection's contents. A collection exported as a
 * constant can still be filled at run time, as in `emit("x")` followed by
 * `expect(EVENTS.length).toBe(1)`, so these reads count as runtime state
 * after a call (see `followsCall`).
 */
const COLLECTION_MEMBERS = new Set(["length", "size"]);
const UPPER_CASE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

const MESSAGES = {
  constantMirror:
    "This assertion restates the imported constant `{{name}}` as a literal. It fails only when " +
    "someone edits the constant, and then the fix is to copy the new value here, so it checks " +
    "nothing. Test the behavior that depends on `{{name}}` instead, or remove the assertion."
};

export const noConstantMirror: Rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow assertions that compare an imported constant with a literal copy.",
      recommended: true
    },
    messages: MESSAGES,
    schema: []
  },

  create(context) {
    const sourceCode = context.sourceCode;
    // Start offsets of the calls visited so far that are not part of an
    // `expect(...)` chain, in increasing order (calls are visited in source
    // order of their start).
    const callStarts: number[] = [];

    /**
     * Whether a call outside `expect(...)` chains starts before `node` in
     * the body of the function that contains it.
     */
    const followsCall = (node: Node) => {
      let fn = node.parent;
      while (fn && !isFunction(fn)) fn = fn.parent;
      if (!fn) return false;
      const last = callStarts[callStarts.length - 1];
      return last !== undefined && last >= (fn.body as Node).range[0] && last < node.range[0];
    };

    return {
      CallExpression(node) {
        if (!isExpectChain(node)) callStarts.push(node.range[0]);
        const callee = node.callee as Node;
        if (callee.type !== "MemberExpression" || callee.computed === true) return;
        const property = callee.property as Node;
        if (property.type !== "Identifier" || !MATCHERS.has(property.name as string)) return;
        const expectCall = callee.object as Node;
        if (expectCall.type !== "CallExpression" || !isExpect(expectCall.callee as Node)) return;
        const expected = (node.arguments as Node[])[0];
        if (!expected || (node.arguments as Node[]).length !== 1 || !isConstant(expected)) return;
        const subject = (expectCall.arguments as Node[])[0];
        if (!subject) return;

        const read = constantRoot(unwrap(subject));
        if (!read || !UPPER_CASE.test(read.root.name) || read.root.name.length < 2) return;
        if (read.collection && followsCall(node)) return;
        const root = read.root;
        const imported = definitionsOf(sourceCode, root)?.some(
          (definition) => definition.type === "ImportBinding"
        );
        if (!imported) return;
        context.report({
          messageId: "constantMirror",
          node,
          data: { name: sourceCode.getText(subject) }
        });
      }
    };
  }
};

/** `expect` or `expect.soft`. */
function isExpect(callee: Node): boolean {
  const node = unwrap(callee);
  if (node.type === "Identifier") return node.name === "expect";
  return (
    node.type === "MemberExpression" &&
    node.computed !== true &&
    (node.object as Node).type === "Identifier" &&
    (node.object as Identifier).name === "expect" &&
    (node.property as Identifier).name === "soft"
  );
}

/**
 * The root identifier of `X`, `X.a.b`, or `X["a"]`, and whether the chain
 * reads a collection's contents (`.length`, `.size`, or an index such as
 * `X[0]`); undefined for other shapes and for chains that read `.values`,
 * `.state`, or `.current`.
 */
function constantRoot(node: Node): { root: Identifier; collection: boolean } | undefined {
  let current = node;
  let collection = false;
  while (current.type === "MemberExpression") {
    const property = current.property as Node;
    let name: unknown;
    if (current.computed !== true && property.type === "Identifier") name = property.name;
    else if (current.computed === true && property.type === "Literal") name = property.value;
    else return undefined;
    if (typeof name === "string" && STATE_MEMBERS.has(name)) return undefined;
    if (typeof name === "number" || (typeof name === "string" && COLLECTION_MEMBERS.has(name))) {
      collection = true;
    }
    current = unwrap(current.object as Node);
  }
  return current.type === "Identifier" ? { root: current as Identifier, collection } : undefined;
}

/** Whether a call is `expect(...)` or a call on its chain, such as `expect(x).toBe(1)`. */
function isExpectChain(call: Node): boolean {
  let current = unwrap(call.callee as Node);
  for (;;) {
    if (current.type === "MemberExpression") current = unwrap(current.object as Node);
    else if (current.type === "CallExpression") current = unwrap(current.callee as Node);
    else return current.type === "Identifier" && current.name === "expect";
  }
}

/**
 * A literal, a template without expressions, `undefined`, a signed
 * number, or an object or array literal built only from those.
 */
function isConstant(node: Node): boolean {
  const value = unwrap(node);
  switch (value.type) {
    case "Literal":
      return true;
    case "TemplateLiteral":
      return (value.expressions as Node[]).length === 0;
    case "Identifier":
      return value.name === "undefined";
    case "UnaryExpression":
      return (
        (value.operator === "-" || value.operator === "+" || value.operator === "!") &&
        isConstant(value.argument as Node)
      );
    case "ArrayExpression":
      return (value.elements as (Node | null)[]).every(
        (element) => element !== null && element.type !== "SpreadElement" && isConstant(element)
      );
    case "ObjectExpression":
      return (value.properties as Node[]).every((property) => {
        if (property.type !== "Property" || property.kind !== "init") return false;
        if (property.method === true || property.shorthand === true) return false;
        const key = property.key as Node;
        if (property.computed === true && key.type !== "Literal") return false;
        return isConstant(property.value as Node);
      });
    default:
      return false;
  }
}
