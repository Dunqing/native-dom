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
