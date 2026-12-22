# Selector engine

One selector parser, Servo's, and two matchers over its result.

## One parser, two matchers

`querySelector`, `querySelectorAll`, `matches`, `closest` and the compiled selector handles all parse with Servo's `selectors` crate (`query/servo.rs`). It decides what is a `SyntaxError`, so native-dom throws for exactly the selectors Chromium throws for, apart from the gaps listed below.

`query/parser.rs` then translates the parsed list into the indexed chains when every part is one the hand matcher in `query.rs` handles:

- type, `*`, `*|` type, id, class;
- attribute selectors without a namespace or an `i`/`s` flag, with a lowercase name;
- `:not()`, `:is()` and `:where()` whose arguments are single compounds. Each `:is()` is its own group of alternatives, and every group must match;
- `:has()` of relative selectors made of one combinator and one compound, without `:scope`, since `:scope` there is the query's scoping root, which the hand matcher doesn't know;
- `:root`, `:scope`, `:disabled`;
- the descendant, child, next-sibling and subsequent-sibling combinators.

Anything else keeps Servo's matcher: structural pseudo-classes (`:nth-*`, `:first-child`, `:empty`), form and user-action states, `:host`, longer `:has()` arguments, pseudo-elements, namespaces and attribute flags.

Why two matchers: on the same selector the hand matcher costs about 40 ns per `matches()` over the napi floor and Servo's about 90-150 ns, because `with_matcher` builds a `MatchingContext` and `SelectorCaches` per call (microbenchmarks at 09aaeff). Why one parser: a hand parser that tokenizes CSS on its own accepts invalid selectors and misreads escapes, operators in attribute values and repeated `:is()`, as the first one did. With Servo's parse translated, the two matchers can only disagree on matching, and `query/tests.rs` compares them on generated selectors (`indexed_chains_agree_with_servo_on_generated_selectors`).

A selector the translator takes keeps no Servo list. Quirks-mode documents parse it again on first use, since classes and ids match ignoring ASCII case there and the indexes don't. Documents other than HTML do the same for a type selector written with uppercase letters, which matches as written there while the chains keep only the lowercased name.

## Query plans

Both matchers share how a query finds its candidates (`query.rs`):

- Candidates come from the id, class and type indexes: for each selector of a list, the shortest list its rightmost compound names (`div.r3` takes the class list when it is shorter). A list uses the index only when every selector has such a list. Each candidate is reported for the first selector it matches, so a node two selectors match appears once. The indexes hold detached elements and are in insertion order.
- A single compound uses the index when the subtree has at least as many nodes as there are candidates. A chain with combinators, or a list, adds a walk whenever its matches come out of tree order, so it uses the index only when the subtree has 8 times as many nodes. Below that it walks. A store with fewer live slots than that skips the walk that counts the subtree.
- `querySelector` first walks the tree for an eighth of what the index route would cost (plus 32 nodes), testing the selector, and returns the first match it meets. Only then does it read the index, which has to visit every candidate to know which comes first. A selector that matches nothing pays about an eighth more than the index alone.
- Matches from the index are in tree order when consecutive ones ascend, or in reverse tree order when they all descend (rows inserted in front of each other), One pass confirms this at about the cost of a walk over the siblings they span. Otherwise, as when a script re-appended rows in a sorted order or a list joined several lists, the query walks the tree instead of sorting. Comparing two siblings costs the distance between them, so a comparison sort of a reordered list was quadratic. `getElementsByClassName` and the other sorted index results do the same with one walk that picks the members.
- Comparing the tree order of two nodes climbs both in lockstep before measuring depths, so nodes at the same depth (cousins among matches) meet without walking to the root.
- The check that a candidate is under the query root remembers four ancestors it found inside, so siblings and cousins stop after a step instead of walking to the root.
- Combinators match with Servo's three-way result: a failed step says whether an earlier sibling, a further ancestor or nothing could still match, so `section div div span` without a `<section>` fails once per `span` instead of retrying every ancestor path.

Quirks-mode documents keep Servo's matcher for selectors with ids or classes and don't read those two indexes, which are case-sensitive. A lowercase-keyed copy would cost memory on every document, so they rely on the walk's early exit instead.

## Runtime caches

The runtime sits in front of both matchers (`query-results.ts`, `selector-cache.ts`):

- Selector strings compile once to native handles, 1024 per runtime, the oldest released first. A selector that fails to compile is kept with its error ([performance.md](performance.md#rules)). Vitest's realm mode releases a realm's handles when it disposes the realm and leaves other realms' alone (1b0c62a).
- `matches()` results go in one 2048-slot table shared by every document, and the `querySelector` and `closest()` results in per-document caches of 256 selectors, all valid for one mutation version (4e178ee, 0cec478). On testing-library's role queries, which match each element against about a hundred selectors, `matches()` CPU fell from 56-61 to 44 ms per tanstack-react-query run and from 1.8-1.95 to 1.6-1.7 s on Ariakit.
- Native code parses a selector string passed without a handle on every call. Until 0cec478, which removed it, a cache kept one parse per distinct string for the document's life, about 1 KB per `:target` fragment.
- `matches()` and `closest()` with a list of plain attribute selectors (`[data-state]`, `[role="tab"]`, no `:`, escape or `style`) first test the node's attribute Bloom bits in the link mirror (8 bits per node), so an element with none of the names fails without a native call, and `closest()` starts at the first ancestor that may match (d785ada, 6331f26).
- `matches()` with one compound that starts with a plain type name (`td`, `input[type="checkbox"]`, `select:not([multiple])`) first compares that name with the element's local name and answers false without a native call when they differ. A list, a combinator, a namespace prefix, an escape or a comment leaves the selector to native code. The comparison ignores ASCII case, which is never stricter than the matchers in any document (`clippath` matches an SVG `<clipPath>`). It starts once native code has compiled the selector, so an invalid selector keeps throwing. The type name and the Bloom mask share one cache entry per selector string, so the check adds no lookup.
  - Why: testing-library's role queries. One `getAllByRole` on a 29-element tree made 1,780 `matches()` calls, of which 20 matched, and a miss cost about twice happy-dom's.
  - Measured against `9e5b721a1` (release binding, Node 26.15.0, macOS arm64, @testing-library/dom 10.4.2): a miss fell from 121 to 29 ns, against 65 ns in happy-dom 21.0.4 and 137 ns in jsdom 31.3.0. Three role queries after a mutation fell from 0.284 to 0.082 ms (happy-dom 0.187 ms, jsdom 0.458 ms). A synthetic suite of 240 React 19 files with Testing Library on `realmPool()` went from 2.73 to 2.51 s, lower in 6 of 6 interleaved rounds (ratios 0.91-0.93, against 0.99-1.01 for two runs of the same build), with its test time per file from 33.4 to 28.1 ms. No real-world suite was timed, and no screen counter changed.

## Form and element states

Stylesheets read form states (`:checked`, `:default`, `:valid`, `:read-write`, ...) and `:target` as Stylo element states, computed by `stylo/forms.rs` and `stylo/state.rs`. `matches()` and `querySelector` answer them from the same functions (`forms::form_states_with_cache`, one `FormCache` per query in the matching context), so the two can't disagree. The runtime reads what it needs from there too: `willValidate` from the `BARRED_FROM_VALIDATION` bit of `validityFlags`, and `validity` from its other bits.

The runtime still keeps its own copy of option selectedness (`select-options.ts`), with the same rule as `forms::selected_option`. In a single select, the selected option is the first one whose selectedness is set (by script, else the `selected` attribute), else the first enabled one. An option outside a select's list, or in a multiple select, goes by its own selectedness. Chromium keeps the most recently inserted selected option, which needs the insertion steps. Of two parsed `<option selected>`, Chromium selects the second, and disabling the selected option or inserting one before it moves the selection here but not in Chromium. The first-option rule is right for a selected option inserted before the others, which WPT's `option-selectedness-wrapper.html` checks.

Selecting an option (the `selected`, `selectedIndex` and `value` setters) unselects only the options whose selectedness is set now. An option left untouched keeps following its `selected` attribute, as an option whose dirtiness is false does. Adding that attribute to such an option unselects the others (`optionSelectedAttributeChanged`, from the attribute change steps).

Each select's option list is cached per tree version and its selected index per mutation version. A selectedness or checkedness change advances the mutation and style versions (`:checked`), not the tree version, so tree-keyed caches (option lists, `treeOnly` collections, text contents) survive it.

`:target` is set when the fragment changes or a style read finds it stale (`Document._syncSelectorTargetForStyle`). `:user-valid` and `:user-invalid` never match ([Stylo's Servo build](stylo-servo-gaps.md)).

## Chromium behavior

Labeled Chromium in the code, for a later Firefox profile ([Browser profiles](browser-profiles.md)):

- `&` outside nesting is `:scope`, `:-webkit-any()` is `:is()` and `:-webkit-any-link` is `:any-link`.
- `:muted`, `:seeking`, `:buffering`, `:stalled`, `:volume-locked`, `:picture-in-picture`, `:past`, `:future`, `:current`, `:window-inactive`, `:active-view-transition` and `:xr-overlay` parse and never match: native-dom models none of those states.
- `::cue()` and `::scroll-button()` parse.
- The `s` attribute flag is a `SyntaxError` (Chromium 158 doesn't parse it; Firefox does).
- In an HTML document, type and attribute names match ignoring ASCII case on elements outside the HTML namespace (`clippath` matches `<clipPath>`, `[viewbox]` an SVG `viewBox`). An SVG `<a>` with `href` or `xlink:href` is a link.
- Otherwise a type selector matches the local name as created, compared exactly: in an XML document `item` doesn't match `<Item>`, and in an HTML document `abc` doesn't match an HTML element created as `ABC`.
- Stylesheets follow both rules. Stylo finds an element's rules and checks its Bloom filter by the element's local name, and takes an all-lowercase type selector found under that name as matched. So the engine's copy (`StyNode::local`) keeps the name Chromium matches by (`LocalNameForSelectorMatching`): the created name, lowercased for an element outside the HTML namespace in an HTML document. Presentational hints, form states and the checks for links, slots, table cells and the body keep the store's lowercased name.
- In quirks mode `getElementsByClassName` matches class names ignoring ASCII case.
- Form states: `designMode` makes every element `:read-write`, even under `contenteditable=false`, and a select inside an editing host is `:read-write`. A URL input's value may have spaces in its host (KURL escapes them). An email's domain is checked after its conversion to ASCII. Date, month and week steps round to whole units and time steps to whole milliseconds (`StepRange`). A select's placeholder label option must be its first list item, so an `<hr>` before it makes the select valid.

Not supported yet: `:host-context()`, Chromium's scrollbar pseudo-classes after `::-webkit-scrollbar-*` (`:horizontal`), and namespaced names in XML documents. `:host-context()` throws, because the `selectors` crate drops complex selectors inside `:host()` and lets a featureless host match only `:host`, so it can't be expressed there.

## Nesting limit

Page script and markup can nest without bound, and the native code recurses per level. A limit turns what would overflow the native stack and kill the worker into a defined result. A selector that nests functional pseudo-classes (`:not(`, `:is(`, `:has(` ...) more than 256 deep is a `SyntaxError` (`MAX_SELECTOR_NESTING` in `query/parser.rs`). Chromium has no such limit (it answers at 10,000 levels), so this differs only on generated inputs. The HTML parser's depth limit is in [HTML parser](html-parser.md#tree-depth).
