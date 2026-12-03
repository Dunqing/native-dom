# Selector engine

Decision D2 of the t258 audit (accepted 2026-12-03): one selector parser, Servo's.

## One parser, two matchers

`querySelector`, `querySelectorAll`, `matches`, `closest` and the compiled selector
handles all parse with Servo's `selectors` crate (`query/servo.rs`). It decides what is a
`SyntaxError`, so native-dom throws for exactly the selectors Chromium throws for, apart
from the gaps listed below.

`query/parser.rs` then translates the parsed list into the indexed chains when every part
is one the hand matcher in `query.rs` handles:

- type, `*`, `*|` type, id, class;
- attribute selectors without a namespace or an `i`/`s` flag, with a lowercase name;
- `:not()`, `:is()` and `:where()` whose arguments are single compounds; each `:is()`
  is its own group of alternatives, and every group must match;
- `:has()` of relative selectors made of one combinator and one compound, without
  `:scope` (`:scope` there is the query's scoping root, which the hand matcher doesn't
  know);
- `:root`, `:scope`, `:disabled`;
- the descendant, child, next-sibling and subsequent-sibling combinators.

Anything else keeps Servo's matcher: structural pseudo-classes (`:nth-*`, `:first-child`,
`:empty`), form and user-action states, `:host`, longer `:has()` arguments, pseudo-elements,
namespaces and attribute flags.

Why two matchers: on the same selector the hand matcher costs about 40 ns per `matches()`
over the napi floor and Servo's about 90-150 ns, because `with_matcher` builds a
`MatchingContext` and `SelectorCaches` per call (t252, microbenchmarks at `09aaeff`). Why
one parser: the hand parser tokenized CSS on its own and was tried first, so it accepted
invalid selectors and misread escapes, operators in attribute values and repeated
`:is()` (t252 r3 C1, C3-C7, C11). Translating Servo's parse removes that class of bug: the
two matchers can only disagree on matching, and `query/tests.rs` compares them on
generated selectors (`indexed_chains_agree_with_servo_on_generated_selectors`).

A selector the translator takes keeps no Servo list; quirks-mode documents parse it again
on first use, since classes and ids match ignoring ASCII case there and the indexes don't.

## Query plans

t258 F26 (findings r3 S1, S2, S4, S5, S7, R1-09 and r4 M2). Both matchers share how a
query finds its candidates (`query.rs`):

- Candidates come from the id, class and type indexes: for each selector of a list, the
  shortest list its rightmost compound names (`div.r3` takes the class list when it is
  shorter). A list uses the index only when every selector has such a list; each
  candidate is reported for the first selector it matches, so a node two selectors match
  appears once. The indexes hold detached elements and are in insertion order.
- A single compound uses the index when the subtree has at least as many nodes as there
  are candidates. A chain with combinators, or a list, adds a walk whenever its matches
  come out of tree order, so it uses the index only when the subtree has 8 times as many
  nodes; below that it walks, as before. A store with fewer live slots than that skips
  the walk that counts the subtree.
- `querySelector` first walks the tree for an eighth of what the index route would cost
  (plus 32 nodes), testing the selector, and returns the first match it meets. Only then
  does it read the index, which has to visit every candidate to know which comes first,
  so a selector that matches nothing pays about an eighth more than before.
- Matches from the index are in tree order when consecutive ones ascend, or in reverse
  tree order when they all descend (rows inserted in front of each other), which one pass
  confirms at about the cost of a walk over the siblings they span. Otherwise (a script
  re-appended rows in a sorted order, or a list joined several lists) the query walks the
  tree instead of sorting: comparing two siblings costs the distance between them, so a
  comparison sort of a reordered list was quadratic. `getElementsByClassName` and the
  other sorted index results do the same with one walk that picks the members.
- Comparing the tree order of two nodes climbs both in lockstep before measuring depths,
  so nodes at the same depth (cousins among matches) meet without walking to the root.
- The check that a candidate is under the query root remembers four ancestors it found
  inside, so siblings and cousins stop after a step instead of walking to the root.
- Combinators match with Servo's three-way result: a failed step says whether an earlier
  sibling, a further ancestor or nothing could still match, so `section div div span`
  without a `<section>` fails once per `span` instead of retrying every ancestor path.

Quirks-mode documents keep Servo's matcher for selectors with ids or classes and don't
read those two indexes, which are case-sensitive; a lowercase-keyed copy would cost memory
on every document, so they rely on the walk's early exit instead.

## Chromium behavior

Labeled Chromium in the code, for a later Firefox profile (`browser-profiles.md`):

- `&` outside nesting is `:scope`; `:-webkit-any()` is `:is()`; `:-webkit-any-link` is
  `:any-link`.
- `:muted`, `:seeking`, `:buffering`, `:stalled`, `:volume-locked`, `:picture-in-picture`,
  `:past`, `:future`, `:current`, `:window-inactive`, `:active-view-transition` and
  `:xr-overlay` parse and never match: native-dom models none of those states.
- `::cue()` and `::scroll-button()` parse.
- The `s` attribute flag is a `SyntaxError` (Chromium 158 doesn't parse it; Firefox does).
- In an HTML document, type and attribute names match ignoring ASCII case on elements
  outside the HTML namespace (`clippath` matches `<clipPath>`, `[viewbox]` an SVG
  `viewBox`); an SVG `<a>` with `href` or `xlink:href` is a link.
- In quirks mode `getElementsByClassName` matches class names ignoring ASCII case.

Not supported yet: `:host-context()` throws (the `selectors` crate drops complex selectors
inside `:host()` and lets a featureless host match only `:host`, so it can't be expressed
there), and Chromium's scrollbar pseudo-classes after `::-webkit-scrollbar-*`
(`:horizontal`). Namespaced names in XML documents are t258 C10.
