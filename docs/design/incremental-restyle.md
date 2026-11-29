# Incremental restyle

Status: in place since the commit that adds this file.

The style flush (`packages/native-core/src/stylo/mod.rs`, `StyleEngine::flush`)
was already incremental in the way Servo and Gecko are: the store logs the
elements whose attributes, state or child lists changed (`StyleLog`), the flush
re-syncs only those into the style tree, records Servo snapshots for attribute
and state changes, invalidates `:has()` subjects itself (as Gecko does), and
Stylo's traversal visits only elements with restyle hints or dirty descendants.
A flush with nothing logged returns at once.

## Where the flush time goes

Counted with temporary per-phase timers on de72472, release binding with
`--features layout`, one browser-mode run each, summed over 4 workers:

| suite   | flushes (no-op) | flush total | sync   | traversal | of which animation ticks |
| ------- | --------------- | ----------- | ------ | --------- | ------------------------ |
| Vuetify | 40,100 (90%)    | 2.29 s      | 0.19 s | 1.90 s    | 0.74 s                   |
| bits-ui | 97,200 (96%)    | 1.18 s      | 0.69 s | 0.40 s    | 0                        |

That is 1-2% of the suites' CPU time (about 110 CPU-seconds each), so making
the flush free would not move browser-mode wall time measurably.

## Decisions

- **No whole-subtree restyle for child-list changes under `:has()`.** When any
  sheet used `:has()`, every child-list change restyled the parent's whole
  subtree, a fallback from before `:has()` insertion and removal invalidation
  existed. Since ea5d107 the flush runs Gecko's relative-selector handlers for
  changed child lists, and Stylo's selector flags cover `:empty`, `:nth-*()` and
  sibling combinators outside `:has()`, so the fallback is gone. On Vuetify,
  whose sheets use `:has()`, it was about 750 subtree restyles per run.
- **Sync each element once per flush.** A sync reads the store as it is at
  flush time, so an element the log names several times (one entry per
  attribute or child-list change) is synced once. Syncs compare attributes,
  children and custom states with the synced copy in place and copy only what
  changed. Syncs fell from 158,000 to 76,000 on Vuetify and from 229,000 to
  94,000 on bits-ui.
- **A subtree sync honours `lang`, `dir` and `contenteditable`.** A subtree
  synced because it was inserted restyles itself when one of its elements'
  inheritance-affecting attributes changed, as a change logged for the element
  does.
- **Verify mode.** `NATIVE_DOM_STYLE_VERIFY=1` (always on in the Rust tests)
  re-syncs the whole document after each flush, restyles it from scratch, and
  panics where a sync finds a change the log missed or an element's computed
  values (primary and eager pseudo-elements) differ, naming the rules each side
  matched. The incremental styles are put back afterwards, so later flushes and
  layout's reuse by style pointer run as without it. Elements with animations,
  transitions or Web Animations effects, and what inherits from them, are left
  out: a restyle processes animations again, which Stylo does not do
  idempotently (a pseudo-element transition's value drops out, an interpolated
  color changes its serialization space). The full restyle runs on an empty
  animation set, so it starts or cancels nothing the page sees.

## Not done

- **Animation-only restyles for ticks.** Each animation tick restyles the
  animating elements with `RESTYLE_SELF`, which matches selectors again. Gecko
  instead runs an animation-only traversal that replaces only the animation and
  transition rule nodes. Stylo supports it (`TraversalFlags::AnimationOnly`, the
  animation-only dirty-descendants bit), but its replacement covers only the
  primary style, so pseudo-element animations would go stale, and the verify
  mode cannot check animated elements. Ticks are about 0.6-0.7 s of Vuetify's
  traversal CPU, under 1% of the suite.
