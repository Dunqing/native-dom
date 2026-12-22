//! A seeded random test of incremental restyling: random tree, attribute, text, focus,
//! shadow-root and sheet changes, each batch followed by a flush, which the verify mode
//! (always on in tests) compares with a full restyle. Modelled on the fuzzer of the t251
//! audit, which found moved elements keeping their old styles, `:empty` missing text data
//! changes, `:has()` missing changes under `display: none` and flushes that never ended
//! after moves.

use super::{is_connected, StyleEngine};
use crate::{parse_html_document, DocumentStore, NodeId};

const CSS: &str = "
    .a { color: rgb(1, 0, 0) } .b { background-color: rgb(0, 2, 0) } .c { font-weight: 700 }
    .a .b { margin-top: 1px } .a > .c { margin-left: 2px } .b + .c { padding-top: 3px }
    .a ~ .b { padding-left: 4px }
    [data-k] { border-top-width: 1px; border-top-style: solid } [data-k=x] > * { letter-spacing: 1px }
    [lang|=en] p { word-spacing: 2px } [dir=rtl] { text-indent: 1px }
    div:not(.a) > span { text-indent: 5px } :is(.a, .b) :where(.c) { opacity: 0.5 }
    p:first-child { top: 1px } span:last-child { left: 2px } div:nth-child(2n+1) { right: 3px }
    :empty { bottom: 4px } p:only-child { z-index: 5 } li:nth-last-of-type(2) { order: 6 }
    div:nth-child(odd of .a) { flex-grow: 2 } p:empty + i { color: rgb(0, 0, 7) }
    div:has(> .c) { outline-width: 7px; outline-style: solid } .a:has(.b) { text-decoration-line: underline }
    p:has(+ span) { font-style: italic } div:has(~ .c:empty) { visibility: hidden }
    section:has(p:empty) { column-count: 2 } div:has(:focus) { tab-size: 3 }
    .a:has(> .b) + .c { margin-bottom: 9px } div:has(> .x) ~ p span { padding-right: 9px }
    :focus { outline-offset: 1px } :focus-within { scroll-margin-top: 1px }
    .h { display: none } .h2 { display: contents }
    .x::before { content: 'x'; color: blue } .a.x::after { content: 'y' }
    li:nth-last-child(2 of .a:has(> .c), li) { max-width: 5px }
";

const EXTRA_CSS: [&str; 3] = [
    ".c { color: rgb(5, 5, 5) }",
    "div:has(.x) { quotes: none }",
    "@media (min-width: 1px) { .a .c { margin-right: 8px } }",
];

const SHADOW_CSS: &str =
    ":host { display: block; color: rgb(9, 9, 9) } :host(.a) { font-style: italic } \
    ::slotted(.b) { text-transform: uppercase } ::slotted(span) { white-space: pre } \
    .c { font-size: 20px } slot[name=n]::slotted(*) { font-variant: small-caps } \
    div:has(slot) i { font-size: 8px } b:empty { width: 3px } \
    div:has(> .b) ~ slot { line-height: 3 }";

const TAGS: [&str; 7] = ["div", "span", "p", "section", "li", "b", "i"];
const CLASSES: [&str; 6] = ["a", "b", "c", "x", "h", "h2"];
const ATTRIBUTES: [(&str, &str); 14] = [
    ("data-k", "x"),
    ("data-k", "y"),
    ("lang", "en-US"),
    ("lang", "fr"),
    ("dir", "rtl"),
    ("hidden", ""),
    ("slot", "n"),
    ("slot", ""),
    ("name", "n"),
    ("id", "tg"),
    ("title", "t"),
    ("tabindex", "0"),
    ("style", "color: rgb(3, 3, 3)"),
    ("style", "display: none"),
];

/// xorshift32, as the audit's JavaScript fuzzer.
struct Rng(u32);

impl Rng {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        f64::from(self.0) / 4294967296.0
    }
    fn below(&mut self, n: usize) -> usize {
        ((self.next() * n as f64) as usize).min(n - 1)
    }
    fn pick<T: Copy>(&mut self, items: &[T]) -> T {
        items[self.below(items.len())]
    }
    fn chance(&mut self, p: f64) -> bool {
        self.next() < p
    }
}

struct Fuzz {
    store: DocumentStore,
    engine: StyleEngine,
    rng: Rng,
    moves: bool,
    root: NodeId,
    /// Elements the test made or found, connected or not.
    live: Vec<NodeId>,
    shadow_roots: Vec<NodeId>,
    extra_sheet: Option<&'static str>,
    log: Vec<String>,
}

impl Fuzz {
    fn new(seed: u32, moves: bool) -> Self {
        let store = parse_html_document("<!doctype html><body><div id=root class=a><p>t</p></div>")
            .unwrap();
        let body = store.body();
        let root = store.node(body).unwrap().first_child.unwrap();
        let p = store.node(root).unwrap().first_child.unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![sheet().0.to_owned()]);
        Self {
            store,
            engine,
            rng: Rng(seed),
            moves,
            root,
            live: vec![root, p],
            shadow_roots: Vec::new(),
            extra_sheet: None,
            log: Vec::new(),
        }
    }

    fn connected(&self, id: NodeId) -> bool {
        is_connected(&self.store, id)
    }

    fn is_element(&self, id: NodeId) -> bool {
        self.store
            .node(id)
            .is_ok_and(|n| matches!(n.kind, crate::NodeKind::Element(_)))
    }

    /// Connected elements and shadow roots that can take children.
    fn parents(&self) -> Vec<NodeId> {
        let mut out: Vec<NodeId> = self
            .live
            .iter()
            .copied()
            .filter(|&id| self.connected(id))
            .collect();
        out.extend(self.shadow_roots.iter().copied().filter(|&root| {
            self.store
                .shadow_host_of(root)
                .is_some_and(|h| self.connected(h))
        }));
        out
    }

    fn make(&mut self) -> NodeId {
        let tag = self.rng.pick(&TAGS);
        let e = self.store.create_element(tag);
        if self.rng.chance(0.6) {
            let mut class = self.rng.pick(&CLASSES).to_owned();
            if self.rng.chance(0.3) {
                class.push(' ');
                class.push_str(self.rng.pick(&CLASSES));
            }
            self.store.set_attribute(e, "class", class).unwrap();
        }
        if self.rng.chance(0.2) {
            let text = self.store.create_text("t");
            self.store.append_child(e, text).unwrap();
        }
        self.live.push(e);
        e
    }

    fn children(&self, id: NodeId) -> Vec<NodeId> {
        let mut out = Vec::new();
        let mut child = self.store.node(id).ok().and_then(|n| n.first_child);
        while let Some(c) = child {
            out.push(c);
            child = self.store.node(c).ok().and_then(|n| n.next_sibling);
        }
        out
    }

    fn insert(&mut self, parent: NodeId, e: NodeId) -> bool {
        let children = self.children(parent);
        let reference = if !children.is_empty() && self.rng.chance(0.5) {
            Some(self.rng.pick(&children))
        } else {
            None
        };
        self.store.insert_before(parent, e, reference).is_ok()
    }

    fn step(&mut self) {
        const OPS: [(&str, usize); 10] = [
            ("append", 10),
            ("subtree", 4),
            ("remove", 6),
            ("move", 10),
            ("class", 14),
            ("attr", 12),
            ("text", 6),
            ("focus", 4),
            ("shadow", 2),
            ("sheet", 1),
        ];
        let total: usize = OPS.iter().map(|(_, w)| w).sum();
        let mut roll = self.rng.below(total);
        let mut op = OPS[0].0;
        for (name, weight) in OPS {
            if roll < weight {
                op = name;
                break;
            }
            roll -= weight;
        }
        let entry = match op {
            "append" | "move" if op == "append" || !self.moves => {
                let parent = self.rng.pick(&self.parents());
                let e = self.make();
                self.insert(parent, e);
                format!("append {e:?} into {parent:?}")
            }
            "subtree" => {
                let parent = self.rng.pick(&self.parents());
                let e = self.make();
                let k = self.make();
                self.store.append_child(e, k).unwrap();
                let g = self.make();
                self.store.append_child(k, g).unwrap();
                self.store.append_child(parent, e).unwrap();
                format!("subtree {e:?} into {parent:?}")
            }
            "remove" => {
                let candidates: Vec<NodeId> = self
                    .live
                    .iter()
                    .copied()
                    .filter(|&id| id != self.root && self.connected(id))
                    .collect();
                if candidates.is_empty() {
                    return;
                }
                let e = self.rng.pick(&candidates);
                let parent = self.store.node(e).unwrap().parent.unwrap();
                self.store.remove_child(parent, e).unwrap();
                format!("remove {e:?}")
            }
            "move" => {
                let candidates: Vec<NodeId> = self
                    .live
                    .iter()
                    .copied()
                    .filter(|&id| id != self.root)
                    .collect();
                let e = self.rng.pick(&candidates);
                let parent = self.rng.pick(&self.parents());
                if !self.insert(parent, e) {
                    return;
                }
                format!("move {e:?} into {parent:?}")
            }
            "class" => {
                let e = self.rng.pick(&self.live);
                let class = self.rng.pick(&CLASSES);
                let old = match &self.store.node(e).unwrap().kind {
                    crate::NodeKind::Element(element) => element
                        .attributes
                        .get("class")
                        .unwrap_or_default()
                        .to_owned(),
                    _ => unreachable!(),
                };
                let mut tokens: Vec<&str> = old.split_whitespace().collect();
                if let Some(i) = tokens.iter().position(|t| *t == class) {
                    tokens.remove(i);
                } else {
                    tokens.push(class);
                }
                self.store
                    .set_attribute(e, "class", tokens.join(" "))
                    .unwrap();
                format!("toggle .{class} on {e:?}")
            }
            "attr" => {
                let e = self.rng.pick(&self.live);
                let (name, value) = self.rng.pick(&ATTRIBUTES);
                if self.rng.chance(0.5) {
                    self.store.remove_attribute(e, name).unwrap();
                    format!("remove {name} on {e:?}")
                } else {
                    self.store.set_attribute(e, name, value).unwrap();
                    format!("set {name}={value} on {e:?}")
                }
            }
            "text" => {
                let e = self.rng.pick(&self.live);
                let texts: Vec<NodeId> = self
                    .children(e)
                    .into_iter()
                    .filter(|&c| !self.is_element(c))
                    .collect();
                if texts.is_empty() || self.rng.chance(0.3) {
                    let data = if self.rng.chance(0.3) { "" } else { "t" };
                    let text = self.store.create_text(data);
                    self.store.append_child(e, text).unwrap();
                    format!("text {data:?} into {e:?}")
                } else {
                    let text = self.rng.pick(&texts);
                    if self.rng.chance(0.3) {
                        self.store.remove_child(e, text).unwrap();
                        format!("remove text of {e:?}")
                    } else {
                        let data = if self.rng.chance(0.5) { "" } else { "z" };
                        self.store.set_node_value(text, data).unwrap();
                        format!("text data {data:?} in {e:?}")
                    }
                }
            }
            "focus" => {
                let e = self.rng.pick(&self.live);
                if self.rng.chance(0.3) || !self.connected(e) {
                    self.store.set_selector_focus(Vec::new());
                    "blur".to_owned()
                } else {
                    self.store.set_selector_focus(vec![e]);
                    format!("focus {e:?}")
                }
            }
            "shadow" => {
                let hosts: Vec<NodeId> = self
                    .live
                    .iter()
                    .copied()
                    .filter(|&id| {
                        ["div", "span", "p", "section"]
                            .iter()
                            .any(|tag| self.store.is_element_named(id, tag))
                            && self.store.shadow_root_of(id).is_none()
                    })
                    .collect();
                if hosts.is_empty() {
                    return;
                }
                let host = self.rng.pick(&hosts);
                let root = self.store.create_document_fragment();
                let wrapper = self.store.create_element("div");
                self.store.set_attribute(wrapper, "class", "c").unwrap();
                let slot = self.store.create_element("slot");
                let b = self.store.create_element("b");
                let i = self.store.create_element("i");
                let named = self.store.create_element("slot");
                self.store.set_attribute(named, "name", "n").unwrap();
                for child in [slot, b, i] {
                    self.store.append_child(wrapper, child).unwrap();
                }
                self.store.append_child(root, wrapper).unwrap();
                self.store.append_child(root, named).unwrap();
                self.store.attach_shadow_root(host, root).unwrap();
                self.engine
                    .set_shadow_sheets(root, vec![sheet().1.to_owned()]);
                self.live.extend([wrapper, slot, b, i, named]);
                self.shadow_roots.push(root);
                format!("shadow on {host:?}")
            }
            "sheet" => {
                self.extra_sheet = match self.extra_sheet {
                    Some(_) => None,
                    None => Some(self.rng.pick(&EXTRA_CSS)),
                };
                let mut sheets = vec![CSS.to_owned()];
                sheets.extend(self.extra_sheet.map(str::to_owned));
                self.engine.set_author_sheets(sheets);
                format!("sheet {:?}", self.extra_sheet)
            }
            _ => unreachable!(),
        };
        self.log.push(entry);
    }

    fn run(&mut self, steps: usize) {
        self.engine.flush(&mut self.store, 0.0);
        for _ in 0..steps {
            let batch = 1 + self.rng.below(3);
            for _ in 0..batch {
                self.step();
            }
            self.engine.flush(&mut self.store, 0.0);
        }
    }
}

fn fuzz(seeds: std::ops::RangeInclusive<u32>, steps: usize, moves: bool) {
    for seed in seeds {
        let mut fuzz = Fuzz::new(seed, moves);
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| fuzz.run(steps)));
        if let Err(panic) = result {
            let last: Vec<&String> = fuzz.log.iter().rev().take(6).rev().collect();
            panic!("seed {seed} (moves: {moves}) failed after {last:#?}: {panic:?}");
        }
    }
}

#[test]
fn incremental_restyle_matches_full_restyle_on_random_mutations() {
    fuzz(1..=12, 60, false);
}

#[test]
fn incremental_restyle_matches_full_restyle_on_random_moves() {
    fuzz(1..=12, 60, true);
}

/// One seed per process, set by `FUZZ_SEED` (and `FUZZ_STEPS`, `FUZZ_MOVES`): state can
/// carry between seeds run in one process, so sweeps judge each seed alone.
#[test]
#[ignore = "run by hand: FUZZ_SEED=7 cargo test -p native_dom_native_core fuzz_one_seed -- --ignored"]
fn fuzz_one_seed() {
    let env = |name: &str| std::env::var(name).ok();
    let seed = env("FUZZ_SEED").map_or(1, |s| s.parse().unwrap());
    let steps = env("FUZZ_STEPS").map_or(150, |s| s.parse().unwrap());
    let moves = env("FUZZ_MOVES").is_some_and(|s| s == "1");
    fuzz(seed..=seed, steps, moves);
}

const EDGE_CSS: &str = "
    .a { color: rgb(1, 0, 0) } :first-child { top: 1px } span:last-child { left: 2px }
    p:only-child { z-index: 5 } :first-child .b { margin-top: 1px } div:last-child > .c { margin-left: 2px }
    :is(:first-child, .x) > i { padding-top: 3px } .a:not(:last-child) { padding-left: 4px }
    :not(:only-child) .c { word-spacing: 2px } :where(:last-child) span { text-indent: 1px }
    .b + .c { padding-bottom: 3px } .a ~ i { padding-right: 4px } :first-child + * { opacity: 0.5 }
    :nth-child(2) { right: 3px } div:nth-child(2n+1 of .a) { flex-grow: 2 } :first-of-type { order: 1 }
    .c:nth-of-type(2) .b { flex-shrink: 3 } :last-child + * { bottom: 1px }
    .h { display: none } .h2 { display: contents }
";
const EDGE_SHADOW_CSS: &str = ":host { display: block } ::slotted(:first-child) { font-style: italic } \
    ::slotted(:last-child) { text-transform: uppercase } :first-child { font-size: 20px } \
    .b + .c { line-height: 3 } :host(:first-child) { color: rgb(9, 9, 9) }";
const EDGE_HAS_CSS: &str = "
    :first-child { top: 1px } :last-child { left: 2px } .b + .c { right: 3px }
    div:has(> :first-child.c) { outline-width: 7px; outline-style: solid }
    section:has(> .b:last-child) { column-count: 2 } :has(> :only-child) { tab-size: 3 }
    .a:has(:first-child + .b) { text-decoration-line: underline } p:has(+ :last-child) { font-style: italic }
    li:has(~ :first-child) { order: 2 } :is(.a, .b):has(:not(:first-child)) { flex-grow: 1 }
    .h { display: none }
";
fn sheet() -> (&'static str, &'static str) {
    match std::env::var("FUZZ_SHEET").as_deref() {
        Ok("edge") => (EDGE_CSS, EDGE_SHADOW_CSS),
        Ok("has") => (EDGE_HAS_CSS, EDGE_SHADOW_CSS),
        _ => (CSS, SHADOW_CSS),
    }
}
