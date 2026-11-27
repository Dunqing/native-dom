// `native-dom/weak-assertions-only` reports tests whose every assertion
// only checks that a value exists or has a type, such as
// `expect(result).toBeDefined()`.

import {
  definitionsOf,
  isFunction,
  isTestCall,
  memberChain,
  unwrap,
  type Identifier,
  type Node,
  type Rule
} from "../shared.ts";

export interface WeakAssertionsOnlyOptions {
  /**
   * Glob patterns for assertion helpers. A test that calls one is not
   * reported. Matched against the callee's dotted name; `*` matches any
   * characters except `.`, and `**` matches any characters.
   */
  assertFunctionNames?: string[];
}

/** Default `assertFunctionNames`. `expect` itself is never a helper. */
export const DEFAULT_ASSERT_FUNCTION_NAMES: readonly string[] = [
  "assert*",
  "assert*.**",
  "expect*",
  "**.assert*",
  "**.expect*"
];

const MESSAGES = {
  weakOnly:
    "Every assertion in this test only checks that a value exists or has a type ({{matchers}}), " +
    "so it passes for almost any result. Assert the expected value instead, for example with " +
    "`toBe`, `toEqual`, `toMatchObject`, `toHaveLength`, or `toThrow(<expected error>)`. If the " +
    "real check is in a helper, add the helper's name to `assertFunctionNames`."
};

/** Matchers that only check existence or type, keyed by their member path. */
const WEAK_MATCHERS = new Set([
  "toBeDefined",
  "toBeTruthy",
  "not.toBeNull",
  "not.toBeUndefined",
  "not.toThrow",
  "toBeInstanceOf"
]);
/** Weak matchers that only check that something exists. */
const EXISTENCE_MATCHERS = new Set([
  "toBeDefined",
  "toBeTruthy",
  "not.toBeNull",
  "not.toBeUndefined"
]);
const QUERY_PATTERN = /^(?:get|getAll|find|findAll|query|queryAll)By[A-Z]/;
const DOM_LOOKUPS = new Set([
  "querySelector",
  "querySelectorAll",
  "getElementById",
  "getElementsByClassName",
  "getElementsByTagName",
  "getElementsByName",
  "closest"
]);
const KEYED_LOOKUPS = new Set(["find", "findLast", "get"]);
const EQUALITY_MATCHERS = new Set(["toBe", "toEqual", "toStrictEqual"]);
const PROMISE_MODIFIERS = new Set(["resolves", "rejects"]);
const EXPECT_FACTORIES = new Set(["soft", "poll"]);
const COMPARISONS = new Set(["===", "!==", "==", "!=", "<", "<=", ">", ">=", "in", "instanceof"]);
/** Methods whose boolean result is itself a real check, as in `expect(list.includes(x)).toBeTruthy()`. */
const PREDICATE_METHODS = new Set([
  "includes",
  "has",
  "startsWith",
  "endsWith",
  "test",
  "contains",
  "some",
  "every",
  "matches",
  "isEqual",
  "equals"
]);

interface Owner {
  weak: string[];
  strong: number;
  helperCall: boolean;
}

export const weakAssertionsOnly: Rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow tests whose only assertions check that a value exists or has a type.",
      recommended: true
    },
    messages: MESSAGES,
    schema: [
      {
        type: "object",
        properties: {
          assertFunctionNames: { type: "array", items: { type: "string" }, uniqueItems: true }
        },
        additionalProperties: false
      }
    ]
  },

  create(context) {
    const options = (context.options[0] ?? {}) as WeakAssertionsOnlyOptions;
    const helperPatterns = (options.assertFunctionNames ?? DEFAULT_ASSERT_FUNCTION_NAMES).map(
      globToRegExp
    );
    const sourceCode = context.sourceCode;

    const tests: Node[] = [];
    const testSet = new Set<Node>();
    // Named functions in the file, as their declaration nodes (what scope
    // analysis resolves references to), and each function node's
    // declaration.
    const helpers = new Set<Node>();
    const helperByFunction = new Map<Node, Node>();
    const helperNames = new Set<string>();
    const owners = new Map<Node, Owner>();
    const candidateReferences: Identifier[] = [];

    const ownerState = (node: Node): Owner | undefined => {
      const owner = ownerOf(node);
      if (!owner) return undefined;
      let state = owners.get(owner);
      if (!state) owners.set(owner, (state = { weak: [], strong: 0, helperCall: false }));
      return state;
    };

    return {
      CallExpression(node) {
        if (isTestCall(node)) {
          tests.push(node);
          testSet.add(node);
        }
        const callee = unwrap(node.callee as Node);
        if (isExpectCall(callee)) {
          const weak = weakAssertion(node);
          const state = ownerState(node);
          if (!state) return;
          if (weak === undefined) state.strong++;
          else state.weak.push(weak);
          return;
        }
        const name = calleeName(callee);
        if (
          name !== undefined &&
          name.split(".")[0] !== "expect" &&
          helperPatterns.some((pattern) => pattern.test(name))
        ) {
          const state = ownerState(node);
          if (state) state.helperCall = true;
        }
      },

      FunctionDeclaration(node) {
        const id = node.id as Identifier | null;
        if (id) {
          helpers.add(node);
          helperByFunction.set(node, node);
          helperNames.add(id.name);
        }
      },

      VariableDeclarator(node) {
        const id = node.id as Identifier;
        const init = node.init as Node | null;
        if (id.type === "Identifier" && init && isFunction(init)) {
          helpers.add(node);
          helperByFunction.set(init, node);
          helperNames.add(id.name);
        }
      },

      Identifier(node) {
        const identifier = node as Identifier;
        if (!helperNames.has(identifier.name)) return;
        const parent = node.parent as Node;
        if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) {
          return;
        }
        candidateReferences.push(identifier);
      },

      "Program:exit"() {
        // Which helpers each owner references.
        const references = new Map<Node, Set<Node>>();
        for (const identifier of candidateReferences) {
          const helper = definitionsOf(sourceCode, identifier)?.find((definition) =>
            helpers.has(definition.node)
          )?.node;
          if (!helper) continue;
          const owner = ownerOf(identifier);
          if (!owner || owner === helper) continue;
          let set = references.get(owner);
          if (!set) references.set(owner, (set = new Set()));
          set.add(helper);
        }

        // Whether an owner reaches a helper in the file that asserts
        // anything: its checks are unknown here, so the test is left alone.
        const reachesAssertingHelper = (owner: Node, seen = new Set<Node>()): boolean => {
          if (seen.has(owner)) return false;
          seen.add(owner);
          for (const helper of references.get(owner) ?? []) {
            const state = owners.get(helper);
            if (state && (state.strong > 0 || state.weak.length > 0 || state.helperCall)) {
              return true;
            }
            if (reachesAssertingHelper(helper, seen)) return true;
          }
          return false;
        };

        for (const test of tests) {
          const state = owners.get(test);
          if (!state || state.weak.length === 0 || state.strong > 0 || state.helperCall) continue;
          // A test whose only checks are `not.toThrow()` states a contract,
          // such as a validator accepting input or a no-op staying silent.
          if (state.weak.every((matcher) => matcher === "not.toThrow")) continue;
          if (reachesAssertingHelper(test)) continue;
          context.report({
            messageId: "weakOnly",
            node: test.callee as Node,
            data: { matchers: [...new Set(state.weak)].join(", ") }
          });
        }
      }
    };

    /** The nearest test call or named function that contains `node`. */
    function ownerOf(node: Node): Node | undefined {
      let child = node;
      for (let current = node.parent; current; child = current, current = current.parent) {
        if (child !== current.callee && testSet.has(current)) return current;
        const helper = helperByFunction.get(current);
        if (helper) return helper;
      }
      return undefined;
    }
  }
};

/** `expect(x)`, `expect.soft(x)`, and `expect.poll(fn)`. */
function isExpectCall(callee: Node): boolean {
  if (callee.type === "Identifier") return callee.name === "expect";
  const chain = memberChain(callee);
  return (
    chain !== undefined &&
    chain.root === "expect" &&
    chain.members.length === 1 &&
    EXPECT_FACTORIES.has(chain.members[0]!)
  );
}

/**
 * For an `expect(...)` call, the weak matcher it ends in, such as
 * `not.toBeNull` or `typeof`, or undefined for any other assertion.
 */
function weakAssertion(expectCall: Node): string | undefined {
  const members: string[] = [];
  let current = expectCall;
  for (;;) {
    const parent = current.parent;
    if (parent?.type !== "MemberExpression" || parent.object !== current) break;
    const property = parent.property as Node;
    if (parent.computed === true || property.type !== "Identifier") return undefined;
    members.push(property.name as string);
    current = parent;
  }
  const matcherCall = current.parent;
  if (matcherCall?.type !== "CallExpression" || matcherCall.callee !== current) return undefined;
  const path = members.filter((member) => !PROMISE_MODIFIERS.has(member));
  const matcher = path[path.length - 1];
  if (matcher === undefined) return undefined;

  const subjectNode = (expectCall.arguments as Node[])[0];
  const subject = subjectNode && unwrap(subjectNode);
  if (subject && isTypeofCheck(subject)) {
    return EQUALITY_MATCHERS.has(matcher) || WEAK_MATCHERS.has(path.join("."))
      ? "typeof"
      : undefined;
  }
  const key = path.join(".");
  if (!WEAK_MATCHERS.has(key)) return undefined;
  // `.rejects.toBeInstanceOf(NotFoundError)` checks the error, like
  // `toThrow(NotFoundError)`.
  if (key === "toBeInstanceOf" && members.includes("rejects")) return undefined;
  if (key === "toBeTruthy" && subject && isRealCheck(subject)) return undefined;
  if (EXISTENCE_MATCHERS.has(key) && subject && isElementLookup(subject)) return undefined;
  return key;
}

/** `typeof x`, or a comparison with it: `typeof x === "function"`. */
function isTypeofCheck(node: Node): boolean {
  const isTypeof = (value: Node) => value.type === "UnaryExpression" && value.operator === "typeof";
  if (isTypeof(node)) return true;
  return (
    node.type === "BinaryExpression" &&
    COMPARISONS.has(node.operator as string) &&
    (isTypeof(unwrap(node.left as Node)) || isTypeof(unwrap(node.right as Node)))
  );
}

/**
 * Whether the subject looks something up by text, role, selector, key, or
 * predicate: Testing Library's `getBy*`, `findBy*`, and `queryBy*` queries
 * and their `All` forms, DOM lookups such as `querySelector`, and
 * methods such as `.find(fn)`, `.get(key)`, or `.getScorer(id)` called
 * with an argument. Asserting that such a lookup found something checks
 * that specific content exists.
 */
function isElementLookup(node: Node): boolean {
  let value = node;
  if (value.type === "AwaitExpression") value = unwrap(value.argument as Node);
  if (value.type !== "CallExpression") return false;
  const callee = unwrap(value.callee as Node);
  if (callee.type === "Identifier") {
    return QUERY_PATTERN.test(callee.name as string);
  }
  if (callee.type !== "MemberExpression" || callee.computed === true) return false;
  const name = (callee.property as Node).name;
  if (typeof name !== "string") return false;
  if (QUERY_PATTERN.test(name) || DOM_LOOKUPS.has(name)) return true;
  return (
    (KEYED_LOOKUPS.has(name) || /^get[A-Z]/.test(name)) && (value.arguments as Node[]).length > 0
  );
}

/**
 * Whether a boolean subject is itself a real check, so that
 * `expect(subject).toBeTruthy()` asserts something: a comparison, a
 * bit test (`flags & MASK`), or a predicate method such as
 * `list.includes(x)`.
 */
function isRealCheck(node: Node): boolean {
  if (node.type === "BinaryExpression") {
    return COMPARISONS.has(node.operator as string) || node.operator === "&";
  }
  if (node.type !== "CallExpression") return false;
  const callee = unwrap(node.callee as Node);
  if (callee.type !== "MemberExpression" || callee.computed === true) return false;
  const property = callee.property as Node;
  return property.type === "Identifier" && PREDICATE_METHODS.has(property.name as string);
}

/**
 * The callee's dotted name, skipping calls in the chain: `foo` for
 * `foo()`, `a.b.c` for `a.b.c()`, and `request.get.expect` for
 * `request.get("/").expect()`. Undefined for computed members and other
 * shapes.
 */
function calleeName(callee: Node): string | undefined {
  const node = unwrap(callee);
  if (node.type === "Identifier") return node.name as string;
  if (node.type === "CallExpression") return calleeName(node.callee as Node);
  if (node.type !== "MemberExpression" || node.computed === true) return undefined;
  const property = node.property as Node;
  if (property.type !== "Identifier") return undefined;
  const object = calleeName(node.object as Node);
  return object === undefined ? undefined : `${object}.${property.name as string}`;
}

function globToRegExp(pattern: string): RegExp {
  let source = "";
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index]!;
    if (char === "*") {
      if (pattern[index + 1] === "*") {
        source += ".*";
        index++;
      } else {
        source += "[^.]*";
      }
    } else {
      source += char.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}
