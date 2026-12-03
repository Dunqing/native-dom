// `native-dom/weak-assertions-only` reports tests whose every assertion
// only checks that a value exists or has a type, such as
// `expect(result).toBeDefined()`.

import {
  definitionsOf,
  HelperGraph,
  isTestCall,
  isValueReference,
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
  "toBeInstanceOf",
  "toBeTypeOf"
]);
/** Weak matchers that only check that something exists. */
const EXISTENCE_MATCHERS = new Set([
  "toBeDefined",
  "toBeTruthy",
  "not.toBeNull",
  "not.toBeUndefined"
]);
/** Existence matchers that fail on `null`, unlike `toBeDefined()` and `not.toBeUndefined()`. */
const NULL_CHECKS = new Set(["toBeTruthy", "not.toBeNull"]);
/** Testing Library queries that throw or reject when nothing matches. */
const THROWING_QUERY = /^(?:get|getAll|find|findAll)By[A-Z]/;
/** DOM lookups and Testing Library queries that return `null` when nothing matches. */
const NULLABLE_QUERY = /^queryBy[A-Z]/;
const NULLABLE_LOOKUPS = new Set(["querySelector", "getElementById", "closest"]);
/** Lookups that return a list, empty but still an object, when nothing matches. */
const LIST_QUERY = /^queryAllBy[A-Z]/;
const LIST_LOOKUPS = new Set([
  "querySelectorAll",
  "getElementsByClassName",
  "getElementsByTagName",
  "getElementsByName"
]);
const KEYED_LOOKUPS = new Set(["find", "findLast", "get"]);
const EQUALITY_MATCHERS = new Set(["toBe", "toEqual", "toStrictEqual"]);
/** Matchers with which `expect.any(Object)` and `expect.anything()` match almost anything. */
const ASYMMETRIC_MATCHERS = new Set(["toEqual", "toStrictEqual"]);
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
  "equals",
  "checkValidity",
  "reportValidity"
]);
/** Predicate names such as `hasAttribute`, `isEqualNode`, or `isValid`. */
const PREDICATE_PREFIX = /^(?:is|has|can|should)[A-Z]/;

/**
 * What a lookup returns when nothing matches: it throws (`getBy*`), returns
 * `null` (`querySelector`), returns an empty list (`querySelectorAll`), or
 * an unknown empty value (`map.get(key)`).
 */
type LookupKind = "throws" | "nullable" | "list" | "keyed";

/**
 * One `expect(...)` chain that may be weak. `builtIn` and `callee` make
 * it depend on the rest of the file, which is resolved at the end:
 * `toBeInstanceOf(Map)` is weak only when `Map` is the global, and
 * `expect(button("ok")).not.toBeNull()` is a real check when `button` does a
 * lookup.
 */
interface WeakCheck {
  matcher: string;
  builtIn?: Identifier;
  callee?: Identifier;
}

interface Owner {
  weak: WeakCheck[];
  strong: number;
  helperCall: boolean;
  /** Whether the owner itself calls a lookup such as `querySelector`. */
  lookup: boolean;
}

/**
 * Global constructors whose `toBeInstanceOf` check says only what kind of
 * value something is. Any other class, such as `toBeInstanceOf(MyTool)`,
 * pins which implementation was chosen, which is a real check.
 */
const BUILT_IN_CONSTRUCTORS = new Set([
  "Object",
  "Array",
  "Function",
  "Error",
  "AggregateError",
  "EvalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
  "Promise",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "Date",
  "RegExp",
  "ArrayBuffer",
  "SharedArrayBuffer",
  "DataView",
  "Int8Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Int32Array",
  "Uint32Array",
  "Float32Array",
  "Float64Array",
  "BigInt64Array",
  "BigUint64Array",
  "String",
  "Number",
  "Boolean",
  "HTMLElement",
  "Element",
  "Node"
]);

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
    const graph = new HelperGraph(sourceCode, ownerOf);
    const owners = new Map<Node, Owner>();

    const ownerState = (node: Node): Owner | undefined => {
      const owner = ownerOf(node);
      if (!owner) return undefined;
      let state = owners.get(owner);
      if (!state)
        owners.set(owner, (state = { weak: [], strong: 0, helperCall: false, lookup: false }));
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
        if (lookupKind(node) !== undefined) {
          const state = ownerState(node);
          if (state) state.lookup = true;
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
        graph.declare(node);
      },

      VariableDeclarator(node) {
        graph.declare(node);
      },

      Identifier(node) {
        if (isValueReference(node)) graph.reference(node as Identifier);
      },

      "Program:exit"() {
        // Whether a helper asserts anything: its checks are unknown here,
        // so a test that reaches one is left alone.
        const asserts = (helper: Node) => {
          const state = owners.get(helper);
          return (
            state !== undefined && (state.strong > 0 || state.weak.length > 0 || state.helperCall)
          );
        };
        // Whether a helper does a lookup, directly or through other helpers.
        const looksUp = (helper: Node) => owners.get(helper)?.lookup === true;
        const doesLookup = (helper: Node) => looksUp(helper) || graph.reaches(helper, looksUp);

        for (const test of tests) {
          const state = owners.get(test);
          if (!state || state.weak.length === 0 || state.strong > 0 || state.helperCall) continue;
          // The checks that need scope analysis come last, and only for
          // tests that are still candidates.
          const matchers: string[] = [];
          let strong = false;
          for (const { matcher, builtIn, callee } of state.weak) {
            if (builtIn) {
              if (definitionsOf(sourceCode, builtIn) !== undefined) strong = true;
            } else if (callee) {
              const helper = graph.resolve(callee);
              if (helper && doesLookup(helper)) strong = true;
            }
            if (strong) break;
            matchers.push(matcher);
          }
          if (strong) continue;
          // A test whose only checks are `not.toThrow()` states a contract,
          // such as a validator accepting input or a no-op staying silent.
          if (matchers.every((matcher) => matcher === "not.toThrow")) continue;
          if (graph.reaches(test, asserts)) continue;
          context.report({
            messageId: "weakOnly",
            node: test.callee as Node,
            data: { matchers: [...new Set(matchers)].join(", ") }
          });
        }
      }
    };

    /** The nearest test call or named function that contains `node`. */
    function ownerOf(node: Node): Node | undefined {
      let child = node;
      for (let current = node.parent; current; child = current, current = current.parent) {
        if (child !== current.callee && testSet.has(current)) return current;
        const helper = graph.byFunction.get(current);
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
 * `not.toBeNull` or `typeof`, or undefined for any other assertion. A
 * matcher whose weakness depends on a binding carries the identifier to
 * resolve at the end of the file (see `WeakCheck`).
 */
function weakAssertion(expectCall: Node): WeakCheck | undefined {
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
      ? { matcher: "typeof" }
      : undefined;
  }
  const key = path.join(".");
  const expected = (matcherCall.arguments as Node[])[0];
  // `toEqual(expect.any(Object))` checks no more than `toBeInstanceOf(Object)`.
  if (ASYMMETRIC_MATCHERS.has(key) && expected) {
    return asymmetricWeakness(unwrap(expected));
  }
  if (!WEAK_MATCHERS.has(key)) return undefined;
  // `.rejects.toBeInstanceOf(NotFoundError)` checks the error, like
  // `toThrow(NotFoundError)`.
  if (key === "toBeInstanceOf" && members.includes("rejects")) return undefined;
  if (key === "toBeInstanceOf") {
    const constructor = expected && unwrap(expected);
    return constructor?.type === "Identifier" &&
      BUILT_IN_CONSTRUCTORS.has(constructor.name as string)
      ? { matcher: key, builtIn: constructor as Identifier }
      : undefined;
  }
  if (key === "toBeTruthy" && subject && isRealCheck(subject)) return undefined;
  if (EXISTENCE_MATCHERS.has(key) && subject) {
    switch (lookupKind(subject)) {
      case "throws":
      case "keyed":
        return undefined;
      // `querySelector` returns `null`, which `toBeDefined()` accepts.
      case "nullable":
        return NULL_CHECKS.has(key) ? undefined : { matcher: key };
      // An empty list is defined and truthy.
      case "list":
        return { matcher: key };
    }
    const call = subject.type === "AwaitExpression" ? unwrap(subject.argument as Node) : subject;
    const callee = call.type === "CallExpression" ? unwrap(call.callee as Node) : undefined;
    if (callee?.type === "Identifier") return { matcher: key, callee: callee as Identifier };
  }
  return { matcher: key };
}

/**
 * For the expected value of `toEqual`, the weak check that `expect.anything()`
 * or `expect.any(<built-in>)` makes, or undefined for any other value.
 */
function asymmetricWeakness(expected: Node): WeakCheck | undefined {
  if (expected.type !== "CallExpression") return undefined;
  const chain = memberChain(unwrap(expected.callee as Node));
  if (chain?.root !== "expect" || chain.members.length !== 1) return undefined;
  if (chain.members[0] === "anything") return { matcher: "expect.anything" };
  if (chain.members[0] !== "any") return undefined;
  const argument = (expected.arguments as Node[])[0];
  const constructor = argument && unwrap(argument);
  return constructor?.type === "Identifier" && BUILT_IN_CONSTRUCTORS.has(constructor.name as string)
    ? { matcher: "expect.any", builtIn: constructor as Identifier }
    : undefined;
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
 * What kind of lookup the subject is (see `LookupKind`), or undefined when
 * it is none: Testing Library's `getBy*`, `findBy*`, and `queryBy*` queries
 * and their `All` forms, DOM lookups such as `querySelector`, and methods
 * such as `.find(fn)`, `.get(key)`, or `.getScorer(id)` called with an
 * argument. Asserting that such a lookup found something checks that
 * specific content exists, when the matcher can fail on what the lookup
 * returns for nothing.
 */
function lookupKind(node: Node): LookupKind | undefined {
  let value = node;
  if (value.type === "AwaitExpression") value = unwrap(value.argument as Node);
  if (value.type !== "CallExpression") return undefined;
  const callee = unwrap(value.callee as Node);
  let name: unknown;
  if (callee.type === "Identifier") name = callee.name;
  else if (callee.type === "MemberExpression" && callee.computed !== true) {
    name = (callee.property as Node).name;
  }
  if (typeof name !== "string") return undefined;
  if (THROWING_QUERY.test(name)) return "throws";
  if (NULLABLE_QUERY.test(name)) return "nullable";
  if (LIST_QUERY.test(name)) return "list";
  if (callee.type === "Identifier") return undefined;
  if (NULLABLE_LOOKUPS.has(name)) return "nullable";
  if (LIST_LOOKUPS.has(name)) return "list";
  return (KEYED_LOOKUPS.has(name) || /^get[A-Z]/.test(name)) &&
    (value.arguments as Node[]).length > 0
    ? "keyed"
    : undefined;
}

/**
 * Whether a boolean subject is itself a real check, so that
 * `expect(subject).toBeTruthy()` asserts something: a comparison, a
 * bit test (`flags & MASK`), or a predicate such as `list.includes(x)`,
 * `el.hasAttribute("disabled")`, or `isValid(x)`.
 */
function isRealCheck(node: Node): boolean {
  if (node.type === "BinaryExpression") {
    return COMPARISONS.has(node.operator as string) || node.operator === "&";
  }
  if (node.type !== "CallExpression") return false;
  const callee = unwrap(node.callee as Node);
  if (callee.type === "Identifier") return PREDICATE_PREFIX.test(callee.name as string);
  if (callee.type !== "MemberExpression" || callee.computed === true) return false;
  const property = callee.property as Node;
  if (property.type !== "Identifier") return false;
  const name = property.name as string;
  return PREDICATE_METHODS.has(name) || PREDICATE_PREFIX.test(name);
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
