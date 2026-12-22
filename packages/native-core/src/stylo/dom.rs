//! Stylo's DOM traits over `DocumentStore`.
//!
//! The handle pairs a node id with a `Ctx` that borrows the store and the engine's
//! per-element side table (`StyNode`): atomized names and classes, the cached
//! attributes Stylo matched against, the parsed `style` attribute, element state,
//! Stylo's element data and the traversal bits. Tree links come straight from the
//! store. Adapted from Blitz's `blitz-dom/src/stylo/dom.rs` (MIT OR Apache-2.0).

use std::borrow::Cow;
use std::cell::{Cell, UnsafeCell};
use std::ptr::NonNull;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering};

use html5ever::{local_name, ns, LocalName, LocalNameStaticSet, Namespace, NamespaceStaticSet};
use selectors::attr::{AttrSelectorOperation, CaseSensitivity, NamespaceConstraint};
use selectors::bloom::{BloomFilter, BLOOM_HASH_MASK};
use selectors::matching::{ElementSelectorFlags, MatchingContext, VisitedHandlingMode};
use selectors::sink::Push;
use selectors::OpaqueElement;
use style::animation::AnimationSetKey;
use style::applicable_declarations::ApplicableDeclarationBlock;
use style::bloom::each_relevant_element_hash;
use style::context::{QuirksMode, SharedStyleContext};
use style::data::{ElementDataMut, ElementDataRef, ElementDataWrapper};
use style::dom::{LayoutIterator, NodeInfo, OpaqueNode, TDocument, TElement, TNode, TShadowRoot};
use style::properties::{ComputedValues, PropertyDeclarationBlock};
use style::selector_parser::{NonTSPseudoClass, PseudoElement, RestyleDamage, SelectorImpl};
use style::servo_arc::{Arc, ArcBorrow};
use style::shared_lock::{Locked, SharedRwLock};
use style::stylesheets::scope_rule::ImplicitScopeRoot;
use style::values::{AtomIdent, AtomString, GenericAtomIdent};
use style::{Atom, CaseSensitivityExt};
use stylo_dom::ElementState;

use super::quirks_mode;
use crate::{DocumentStore, NodeData, NodeId, NodeKind};

/// Per-element style state, kept by the engine in a table indexed by node slot.
pub(crate) struct StyNode {
    /// The local name type selectors match by ([`selector_local_name`]), which is the
    /// store's lowercased name but for elements created with other letters.
    pub(crate) local: LocalName,
    pub(crate) ns: Namespace,
    pub(crate) id: Option<Atom>,
    pub(crate) classes: Vec<Atom>,
    /// The attributes as of the last sync; Stylo matches against these.
    pub(crate) attrs: Vec<(LocalName, String)>,
    pub(crate) style_attr: Option<Arc<Locked<PropertyDeclarationBlock>>>,
    /// Declarations from presentational attributes, and for a table those it gives its
    /// cells (`cellpadding`, `border`, `rules`).
    pub(crate) hints: Option<Arc<Locked<PropertyDeclarationBlock>>>,
    pub(crate) cell_style: Option<Arc<Locked<PropertyDeclarationBlock>>>,
    pub(crate) state: ElementState,
    /// The custom state set as of the last sync, which `:state()` matches.
    pub(crate) custom_states: Vec<Atom>,
    pub(crate) children: Vec<NodeId>,
    pub(crate) shadow_root: Option<NodeId>,
    /// The shadow root whose tree contains this element, set at sync time.
    pub(crate) containing_shadow: Option<NodeId>,
    pub(crate) data: UnsafeCell<Option<ElementDataWrapper>>,
    pub(crate) dirty_descendants: AtomicBool,
    pub(crate) has_snapshot: AtomicBool,
    pub(crate) snapshot_handled: AtomicBool,
    /// Stylo's selector flags, and `EMPTY_AT_SYNC` (`selector_flags()` masks it off).
    pub(crate) selector_flags: AtomicUsize,
    /// Whether Stylo may have started CSS animations or transitions for this element,
    /// so the animation hooks below look it up in the document's animation set.
    pub(crate) may_have_animations: AtomicBool,
    /// The values of the element's Web Animations effects (`effects.rs`).
    pub(crate) web_effects: Option<Arc<Locked<PropertyDeclarationBlock>>>,
    /// The stamp of the last traversal that visited this element (`RecalcStyle`).
    pub(crate) traversed: AtomicU32,
}

// SAFETY: the engine runs Stylo's traversal sequentially, and Stylo only mutates
// `data` through `ensure_data`/`mutate_data` while it has exclusive access to the element.
unsafe impl Sync for StyNode {}
unsafe impl Send for StyNode {}

/// Called for each subject element a `:has()` invalidation restyled (see
/// `StyleEngine::invalidate_relative_selectors`): makes the traversal reach it.
pub(crate) fn relative_selector_invalidated(
    element: SN<'_>,
    result: &style::invalidation::element::invalidator::InvalidationResult,
) {
    let start = if result.has_invalidated_siblings() {
        TElement::traversal_parent(&element)
    } else {
        Some(element)
    };
    let Some(start) = start else {
        return;
    };
    if result.has_invalidated_descendants() || result.has_invalidated_siblings() {
        // SAFETY: called between flushes' sync and traversal, with exclusive access.
        unsafe { start.set_dirty_descendants() };
    }
    let mut ancestor = TElement::traversal_parent(&start);
    while let Some(parent) = ancestor {
        // SAFETY: as above.
        unsafe { parent.set_dirty_descendants() };
        ancestor = TElement::traversal_parent(&parent);
    }
    restyle_siblings_counting_anchor(element);
}

/// A `:has()` anchor whose parent counts its children `of S` (`:nth-child(2 of
/// .a:has(> .b))`) can start or stop matching `S`, which moves every sibling's index;
/// Stylo's invalidation reaches the anchor alone, and only when the anchor itself can
/// match the subject (`li:nth-child(of .a:has(> .b))` on a `div.a` doesn't). So the
/// parent is recorded, and `StyleEngine::invalidate_nth_of_siblings` restyles all its
/// children, as for an anchor that moved (`invalidate_relative_selectors_for_child_lists`).
fn restyle_siblings_counting_anchor(element: SN<'_>) {
    let Some(parent) = TNode::parent_node(&element) else {
        return;
    };
    let counted = match parent.as_element() {
        Some(p) => p
            .sty()
            .selector_flags()
            .contains(ElementSelectorFlags::HAS_SLOW_SELECTOR_NTH_OF),
        None => parent.as_shadow_root().is_some() && element.shared().shadow_children_counted.get(),
    };
    if counted {
        element
            .shared()
            .counted_parents
            .borrow_mut()
            .push(parent.0.id);
    }
}

/// The local name type selectors match `element` (node `id`) by, as Chromium's
/// `Element::LocalNameForSelectorMatching`: the name as created, ASCII-lowercased for an
/// element outside the HTML namespace in an HTML document. The store keeps names
/// ASCII-lowercased and records a created name that serializes differently, so the result
/// is the stored name unless the document is XML or a created name is recorded.
///
/// [`StyNode::local`] holds it, as Stylo's rule buckets and Bloom filter key elements by
/// [`TElement::local_name`] and treat an all-lowercase type selector found in its bucket as
/// matched without calling `has_local_name` (`BucketMatches::Full`): with the stored name,
/// `abc {}` styled an HTML element created as `ABC`.
pub(crate) fn selector_local_name<'a>(
    store: &'a DocumentStore,
    id: NodeId,
    element: &'a crate::ElementData,
) -> &'a str {
    if store.is_html_document
        && (store.element_names.is_empty() || element.namespace != crate::ElementNamespace::Html)
    {
        return &element.local_name;
    }
    crate::query::created_local_name(store, id, element)
}

impl StyNode {
    pub(crate) fn new(local: LocalName, ns: Namespace) -> Self {
        Self {
            local,
            ns,
            id: None,
            classes: Vec::new(),
            attrs: Vec::new(),
            style_attr: None,
            hints: None,
            cell_style: None,
            state: ElementState::empty(),
            children: Vec::new(),
            shadow_root: None,
            containing_shadow: None,
            data: UnsafeCell::new(None),
            dirty_descendants: AtomicBool::new(false),
            has_snapshot: AtomicBool::new(false),
            snapshot_handled: AtomicBool::new(false),
            selector_flags: AtomicUsize::new(0),
            may_have_animations: AtomicBool::new(false),
            web_effects: None,
            custom_states: Vec::new(),
            traversed: AtomicU32::new(0),
        }
    }

    pub(crate) fn element_data(&self) -> Option<ElementDataRef<'_>> {
        // SAFETY: shared borrow; Stylo's own borrow tracking guards conflicts.
        unsafe { &*self.data.get() }.as_ref().map(|w| w.borrow())
    }

    pub(crate) fn element_data_mut(&self) -> Option<ElementDataMut<'_>> {
        // SAFETY: called only outside traversal, or by Stylo with exclusive access.
        unsafe { &mut *self.data.get() }
            .as_mut()
            .map(|w| w.borrow_mut())
    }

    /// The selector flags Stylo set on this element.
    pub(crate) fn selector_flags(&self) -> ElementSelectorFlags {
        ElementSelectorFlags::from_bits_retain(
            self.selector_flags.load(Ordering::Relaxed) & !EMPTY_AT_SYNC,
        )
    }

    /// Whether the element had no element children and no child text with data at its
    /// last sync, so a child text whose data changes between empty and not restyles it
    /// for `:empty` (`sync_node`).
    pub(crate) fn empty_at_sync(&self) -> bool {
        self.selector_flags.load(Ordering::Relaxed) & EMPTY_AT_SYNC != 0
    }

    pub(crate) fn set_empty_at_sync(&mut self, empty: bool) {
        let bits = self.selector_flags.get_mut();
        if empty {
            *bits |= EMPTY_AT_SYNC;
        } else {
            *bits &= !EMPTY_AT_SYNC;
        }
    }

    /// The value of the attribute `name` (in no namespace).
    pub(crate) fn attr(&self, name: &LocalName) -> Option<&str> {
        self.attrs
            .iter()
            .find(|(n, _)| n == name)
            .map(|(_, v)| v.as_str())
    }

    pub(crate) fn is_styled(&self) -> bool {
        self.element_data()
            .is_some_and(|d| d.styles.get_primary().is_some())
    }
}

/// A bit of `StyNode::selector_flags` above Stylo's flags, which keeps whether the
/// element was empty at its last sync without growing the node.
pub(crate) const EMPTY_AT_SYNC: usize = 1 << (usize::BITS - 1);

/// State shared by every entry, pointed to from each entry so handles stay one pointer wide
/// (Stylo's style-sharing cache requires that).
pub(crate) struct Shared {
    /// Only populated when Stylo resolves a container length against an ancestor.
    pub(crate) containers: std::cell::RefCell<
        rustc_hash::FxHashMap<NodeId, euclid::default::Size2D<Option<app_units::Au>>>,
    >,
    /// Newly styled elements with transitions during this container layout.
    pub(crate) entering: std::cell::RefCell<rustc_hash::FxHashSet<NodeId>>,
    pub(crate) store: Cell<*const DocumentStore>,
    pub(crate) nodes: Cell<*const Vec<Option<Box<Entry>>>>,
    pub(crate) shadow: Cell<*const ShadowState>,
    pub(crate) lock: SharedRwLock,
    /// While `:has()` invalidation for removals runs, where each removed node used to
    /// be; null otherwise (`StyleEngine::invalidate_relative_selectors_for_child_lists`).
    pub(crate) removed: Cell<*const rustc_hash::FxHashMap<NodeId, OldLinks>>,
    /// The parents of the `:has()` anchors this flush's invalidation reached whose
    /// children are counted `of S`, for `StyleEngine::invalidate_nth_of_siblings`.
    pub(crate) counted_parents: std::cell::RefCell<Vec<NodeId>>,
    /// Whether Stylo counted a shadow root's children `of S` (`:nth-child(of)`), which
    /// it can't flag on the shadow root, having no parent element. Never reset, as
    /// selector flags.
    pub(crate) shadow_children_counted: Cell<bool>,
    /// Whether any element ever received `HAS_SLOW_SELECTOR_NTH_OF` (never reset, as
    /// selector flags). Lets flushes skip `invalidate_nth_of_siblings` when unused.
    pub(crate) has_nth_of: Cell<bool>,
    /// What the flushes since the last layout changed, for its box build.
    pub(crate) layout_changes: std::cell::RefCell<super::LayoutChanges>,
}

/// A removed node's parent and siblings before the removal, which Gecko still has when
/// it invalidates `:has()` for a removal but the store no longer does at flush time.
#[derive(Clone, Copy)]
pub(crate) struct OldLinks {
    pub(crate) parent: NodeId,
    pub(crate) prev: Option<NodeId>,
    pub(crate) next: Option<NodeId>,
}

/// Slot assignment and shadow-root cascade data, owned by the engine.
#[derive(Default)]
pub(crate) struct ShadowState {
    /// The slot each slotted node is assigned to.
    pub(crate) assigned: rustc_hash::FxHashMap<NodeId, NodeId>,
    /// The nodes assigned to each slot, in tree order.
    pub(crate) slots: rustc_hash::FxHashMap<NodeId, Vec<NodeId>>,
    /// Cascade data for each shadow root's stylesheets.
    pub(crate) styles: rustc_hash::FxHashMap<
        NodeId,
        style::author_styles::AuthorStyles<style::stylesheets::DocumentStyleSheet>,
    >,
}

pub(crate) const ENTRY_IS_TEXT: u8 = 1 << 0;
pub(crate) const ENTRY_IS_DOCUMENT: u8 = 1 << 1;
pub(crate) const ENTRY_IS_SHADOW_ROOT: u8 = 1 << 2;

/// One per node in the synced tree (elements, text, comments and the document).
pub(crate) struct Entry {
    pub(crate) id: NodeId,
    pub(crate) shared: *const Shared,
    /// Boxed, so the entries of text, comments and the document stay small.
    pub(crate) el: Option<Box<StyNode>>,
    /// Cached synced-tree neighbor IDs, refreshed before traversal whenever a parent's
    /// child list changes. Stored as `NodeId`s rather than raw pointers so mutable borrows
    /// of `Box<Entry>` during sync/invalidation never violate pointer aliasing rules.
    pub(crate) parent: Option<NodeId>,
    pub(crate) first_child: Option<NodeId>,
    pub(crate) last_child: Option<NodeId>,
    pub(crate) prev_sibling: Option<NodeId>,
    pub(crate) next_sibling: Option<NodeId>,
    pub(crate) kind_flags: u8,
}

impl Entry {
    pub(crate) fn new(
        id: NodeId,
        shared: *const Shared,
        el: Option<Box<StyNode>>,
        kind_flags: u8,
    ) -> Box<Self> {
        Box::new(Self {
            id,
            shared,
            el,
            parent: None,
            first_child: None,
            last_child: None,
            prev_sibling: None,
            next_sibling: None,
            kind_flags,
        })
    }
}

// SAFETY: see `StyNode`; the traversal is sequential, and the pointers are refreshed before
// every flush or query while the store and table are borrowed.
unsafe impl Sync for Entry {}
unsafe impl Send for Entry {}

#[derive(Clone, Copy)]
pub(crate) struct SN<'a>(pub(crate) &'a Entry);

impl PartialEq for SN<'_> {
    fn eq(&self, other: &Self) -> bool {
        std::ptr::eq(self.0, other.0)
    }
}
impl Eq for SN<'_> {}
impl std::hash::Hash for SN<'_> {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        self.0.id.hash(state)
    }
}
impl std::fmt::Debug for SN<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "SN({:?})", self.0.id)
    }
}

impl<'a> SN<'a> {
    pub(super) fn shared(&self) -> &'a Shared {
        unsafe { &*self.0.shared }
    }
    pub(crate) fn store(&self) -> &'a DocumentStore {
        unsafe { &*self.shared().store.get() }
    }
    fn shadow_state(&self) -> &'a ShadowState {
        unsafe { &*self.shared().shadow.get() }
    }
    #[inline]
    fn is_shadow_root(&self) -> bool {
        self.0.kind_flags & ENTRY_IS_SHADOW_ROOT != 0
    }
    #[inline]
    fn dom_parent(&self) -> Option<Self> {
        let removed = self.shared().removed.get();
        if !removed.is_null() {
            if let Some(links) = unsafe { &*removed }.get(&self.0.id) {
                return self.lookup(Some(links.parent));
            }
            return self.lookup(self.node().parent);
        }
        self.lookup(self.0.parent)
    }
    fn node(&self) -> &'a NodeData {
        self.store().node(self.0.id).expect("stale node id")
    }
    pub(crate) fn lookup(&self, id: Option<NodeId>) -> Option<Self> {
        let id = id?;
        let nodes = unsafe { &*self.shared().nodes.get() };
        nodes
            .get(id.index())
            .and_then(|n| n.as_deref())
            .filter(|n| n.id == id)
            .map(SN)
    }
    /// The first node from `id` on, in one sibling direction, that has an entry. Only a
    /// tree that left the document before the flush that would sync it holds nodes
    /// without one: nodes inserted into it since, which no style saw. The `:has()`
    /// invalidation of its removal walks it as it was when last styled, so it skips
    /// them rather than stopping at them, which hid their later siblings.
    fn lookup_from(&self, mut id: Option<NodeId>, forward: bool) -> Option<Self> {
        while let Some(current) = id {
            if let Some(found) = self.lookup(Some(current)) {
                return Some(found);
            }
            let node = self.store().node(current).ok()?;
            id = if forward {
                node.next_sibling
            } else {
                node.previous_sibling
            };
        }
        None
    }
    pub(crate) fn sty(&self) -> &'a StyNode {
        self.0.el.as_deref().expect("element has no style node")
    }
    fn is_elem(&self) -> bool {
        self.0.el.is_some()
    }
    fn attr(&self, name: &LocalName) -> Option<&'a str> {
        self.sty().attr(name)
    }
    /// The store's name for an HTML element, `None` for others. Element identity (links,
    /// slots, the body, table cells, legends) goes by it, as presentational hints, form
    /// states and slot assignment do, rather than by the name type selectors match
    /// ([`StyNode::local`]), which differs only for an element whose created name the
    /// store records.
    /// `has_local_name` for an element outside the HTML namespace whose name isn't the
    /// selector's as written.
    #[cold]
    #[inline(never)]
    fn has_local_name_ignoring_case(&self, local_name: &LocalName) -> bool {
        self.store().is_html_document && self.sty().local.eq_ignore_ascii_case(local_name)
    }
    pub(crate) fn html_local_name(&self) -> Option<&'a LocalName> {
        let sty = self.sty();
        if sty.ns != ns!(html) {
            return None;
        }
        let names = &self.store().element_names;
        if names.is_empty() || !names.contains_key(&self.0.id) {
            return Some(&sty.local);
        }
        match self.store().node(self.0.id).map(|node| &node.kind) {
            Ok(NodeKind::Element(element)) => Some(&element.local_name),
            _ => Some(&sty.local),
        }
    }
    /// The local name the element was created with, which [`StyNode::local`] lowercases
    /// for an element outside the HTML namespace in an HTML document.
    #[cold]
    fn created_local_name(&self) -> &'a str {
        let store = self.store();
        match store.node(self.0.id).map(|node| &node.kind) {
            Ok(NodeKind::Element(element)) => {
                crate::query::created_local_name(store, self.0.id, element)
            }
            _ => &self.sty().local,
        }
    }
}

impl<'a> TDocument for SN<'a> {
    type ConcreteNode = SN<'a>;
    fn as_node(&self) -> Self::ConcreteNode {
        *self
    }
    fn is_html_document(&self) -> bool {
        self.store().is_html_document
    }
    fn quirks_mode(&self) -> QuirksMode {
        quirks_mode(self.store())
    }
    fn shared_lock(&self) -> &SharedRwLock {
        &self.shared().lock
    }
}

impl NodeInfo for SN<'_> {
    #[inline]
    fn is_element(&self) -> bool {
        self.is_elem()
    }
    #[inline]
    fn is_text_node(&self) -> bool {
        self.0.kind_flags & ENTRY_IS_TEXT != 0
    }
}

impl<'a> TShadowRoot for SN<'a> {
    type ConcreteNode = SN<'a>;
    fn as_node(&self) -> Self::ConcreteNode {
        *self
    }
    fn host(&self) -> <Self::ConcreteNode as TNode>::ConcreteElement {
        self.lookup(self.store().shadow_host_of(self.0.id))
            .expect("shadow root without a synced host")
    }
    fn style_data<'b>(&self) -> Option<&'b style::stylist::CascadeData>
    where
        Self: 'b,
    {
        self.shadow_state()
            .styles
            .get(&self.0.id)
            .map(|styles| &*styles.data)
    }
}

impl<'a> TNode for SN<'a> {
    type ConcreteElement = SN<'a>;
    type ConcreteDocument = SN<'a>;
    type ConcreteShadowRoot = SN<'a>;

    #[inline]
    fn parent_node(&self) -> Option<Self> {
        self.dom_parent()
    }
    #[inline]
    fn first_child(&self) -> Option<Self> {
        if !self.shared().removed.get().is_null() {
            return self.lookup_from(self.node().first_child, true);
        }
        self.lookup(self.0.first_child)
    }
    #[inline]
    fn last_child(&self) -> Option<Self> {
        if !self.shared().removed.get().is_null() {
            return self.lookup_from(self.node().last_child, false);
        }
        self.lookup(self.0.last_child)
    }
    #[inline]
    fn prev_sibling(&self) -> Option<Self> {
        let removed = self.shared().removed.get();
        if !removed.is_null() {
            if let Some(links) = unsafe { &*removed }.get(&self.0.id) {
                return self.lookup(links.prev);
            }
            return self.lookup_from(self.node().previous_sibling, false);
        }
        self.lookup(self.0.prev_sibling)
    }
    #[inline]
    fn next_sibling(&self) -> Option<Self> {
        let removed = self.shared().removed.get();
        if !removed.is_null() {
            if let Some(links) = unsafe { &*removed }.get(&self.0.id) {
                return self.lookup(links.next);
            }
            return self.lookup_from(self.node().next_sibling, true);
        }
        self.lookup(self.0.next_sibling)
    }
    fn owner_doc(&self) -> Self::ConcreteDocument {
        self.lookup(Some(self.store().document_node()))
            .expect("document entry")
    }
    fn is_in_document(&self) -> bool {
        true
    }
    #[inline]
    fn traversal_parent(&self) -> Option<Self::ConcreteElement> {
        // The flat tree: slotted nodes hang off their slot, a shadow root's children off
        // its host.
        let assigned = &self.shadow_state().assigned;
        if !assigned.is_empty() {
            if let Some(slot) = assigned.get(&self.0.id) {
                return self.lookup(Some(*slot));
            }
        }
        let parent = self.dom_parent()?;
        if parent.0.kind_flags & ENTRY_IS_SHADOW_ROOT != 0 {
            if let Some(host) = self.store().shadow_host_of(parent.0.id) {
                return self.lookup(Some(host));
            }
        }
        parent.as_element()
    }
    fn opaque(&self) -> OpaqueNode {
        OpaqueNode(self.0.id.index() + 1)
    }
    fn debug_id(self) -> usize {
        self.0.id.index()
    }
    #[inline]
    fn as_element(&self) -> Option<Self::ConcreteElement> {
        self.is_elem().then_some(*self)
    }
    #[inline]
    fn as_document(&self) -> Option<Self::ConcreteDocument> {
        (self.0.kind_flags & ENTRY_IS_DOCUMENT != 0).then_some(*self)
    }
    #[inline]
    fn as_shadow_root(&self) -> Option<Self::ConcreteShadowRoot> {
        self.is_shadow_root().then_some(*self)
    }
}

impl selectors::Element for SN<'_> {
    type Impl = SelectorImpl;

    fn opaque(&self) -> OpaqueElement {
        OpaqueElement::from_ptr(NonNull::new((self.0.id.index() + 1) as *mut ()).unwrap())
    }
    fn parent_element(&self) -> Option<Self> {
        // Combinators walk the DOM tree, stopping at shadow roots.
        self.dom_parent().and_then(|p| p.as_element())
    }
    fn parent_node_is_shadow_root(&self) -> bool {
        self.dom_parent().is_some_and(|p| p.is_shadow_root())
    }
    fn containing_shadow_host(&self) -> Option<Self> {
        TElement::containing_shadow(self).map(|root| TShadowRoot::host(&root))
    }
    fn assigned_slot(&self) -> Option<Self> {
        let assigned = &self.shadow_state().assigned;
        if assigned.is_empty() {
            return None;
        }
        let slot = assigned.get(&self.0.id)?;
        self.lookup(Some(*slot))
    }
    fn is_pseudo_element(&self) -> bool {
        false
    }
    fn prev_sibling_element(&self) -> Option<Self> {
        std::iter::successors(self.prev_sibling(), TNode::prev_sibling).find(SN::is_elem)
    }
    fn next_sibling_element(&self) -> Option<Self> {
        std::iter::successors(self.next_sibling(), TNode::next_sibling).find(SN::is_elem)
    }
    fn first_element_child(&self) -> Option<Self> {
        std::iter::successors(self.first_child(), TNode::next_sibling).find(SN::is_elem)
    }
    fn is_html_element_in_html_document(&self) -> bool {
        self.sty().ns == ns!(html) && self.store().is_html_document
    }
    /// `local_name` is the selector's name as `select_name` passes it: ASCII-lowercased
    /// for an HTML element in an HTML document, as written otherwise. Chromium
    /// (`MatchesTagName`) compares it with the element's local name exactly, except that an
    /// element outside the HTML namespace in an HTML document compares ignoring ASCII case,
    /// as `linearGradient` and `lineargradient` both style <linearGradient>. The synced
    /// name is the one Chromium matches by ([`selector_local_name`]), lowercased there.
    ///
    /// The comparison ignoring case is out of line: Stylo calls this for every compound
    /// of every candidate rule, and with it inline a full restyle of 3,000 elements under
    /// 400 type selector rules took 2-4% longer than with the atom comparison alone. Split
    /// this way, its time over the atom comparison's was 0.99-1.01 (median 1.005), as two
    /// builds of one commit's were (6 interleaved runs each, release bindings, against
    /// 9ed4319).
    #[inline]
    fn has_local_name(&self, local_name: &LocalName) -> bool {
        let sty = self.sty();
        sty.local == *local_name
            || (sty.ns != ns!(html) && self.has_local_name_ignoring_case(local_name))
    }
    fn has_namespace(&self, ns: &Namespace) -> bool {
        self.sty().ns == *ns
    }
    /// Chromium compares the qualified names as created, so `:nth-of-type()` tells
    /// <Item> and <item> apart. The synced names are the created ones but for elements
    /// outside the HTML namespace in an HTML document, which only a record of the created
    /// name can tell apart.
    fn is_same_type(&self, other: &Self) -> bool {
        let (a, b) = (self.sty(), other.sty());
        a.local == b.local
            && a.ns == b.ns
            && (a.ns == ns!(html)
                || self.store().element_names.is_empty()
                || !self.store().is_html_document
                || self.created_local_name() == other.created_local_name())
    }
    fn attr_matches(
        &self,
        ns: &NamespaceConstraint<&GenericAtomIdent<NamespaceStaticSet>>,
        local_name: &GenericAtomIdent<LocalNameStaticSet>,
        operation: &AttrSelectorOperation<&AtomString>,
    ) -> bool {
        if let NamespaceConstraint::Specific(ns) = ns {
            if ns.0 != ns!() {
                return false;
            }
        }
        self.sty()
            .attrs
            .iter()
            .any(|(name, value)| *name == local_name.0 && operation.eval_str(value))
    }
    fn match_non_ts_pseudo_class(
        &self,
        pseudo_class: &NonTSPseudoClass,
        _context: &mut MatchingContext<Self::Impl>,
    ) -> bool {
        let state = self.sty().state;
        match pseudo_class {
            NonTSPseudoClass::Lang(lang) => self.match_element_lang(None, lang),
            NonTSPseudoClass::CustomState(state) => self.has_custom_state(&state.0),
            NonTSPseudoClass::ServoNonZeroBorder => false,
            other => state.intersects(other.state_flag()),
        }
    }
    fn match_pseudo_element(
        &self,
        _pe: &PseudoElement,
        _context: &mut MatchingContext<Self::Impl>,
    ) -> bool {
        false
    }
    fn apply_selector_flags(&self, flags: ElementSelectorFlags) {
        let self_flags = flags.for_self();
        if !self_flags.is_empty() {
            self.sty()
                .selector_flags
                .fetch_or(self_flags.bits(), Ordering::Relaxed);
        }
        let parent_flags = flags.for_parent();
        if !parent_flags.is_empty() {
            if parent_flags.contains(ElementSelectorFlags::HAS_SLOW_SELECTOR_NTH_OF) {
                self.shared().has_nth_of.set(true);
            }
            if let Some(parent) = selectors::Element::parent_element(self) {
                parent
                    .sty()
                    .selector_flags
                    .fetch_or(parent_flags.bits(), Ordering::Relaxed);
            } else if parent_flags.contains(ElementSelectorFlags::HAS_SLOW_SELECTOR_NTH_OF) {
                self.shared().shadow_children_counted.set(true);
            }
        }
    }
    fn is_link(&self) -> bool {
        matches!(
            self.html_local_name(),
            Some(&local_name!("a") | &local_name!("area"))
        ) && self.attr(&local_name!("href")).is_some()
    }
    fn is_html_slot_element(&self) -> bool {
        self.html_local_name() == Some(&local_name!("slot"))
    }
    fn has_id(&self, id: &AtomIdent, case_sensitivity: CaseSensitivity) -> bool {
        self.sty()
            .id
            .as_ref()
            .is_some_and(|own| case_sensitivity.eq_atom(own, id))
    }
    fn has_class(&self, name: &AtomIdent, case_sensitivity: CaseSensitivity) -> bool {
        self.sty()
            .classes
            .iter()
            .any(|class| case_sensitivity.eq_atom(class, name))
    }
    fn imported_part(&self, _name: &AtomIdent) -> Option<AtomIdent> {
        None
    }
    fn is_part(&self, _name: &AtomIdent) -> bool {
        false
    }
    fn is_empty(&self) -> bool {
        if !self.shared().removed.get().is_null() {
            // Removals are being invalidated, which sees each tree as it was last
            // styled: a tree that left before its sync can have gained children since.
            // Every element in the document was synced before this, so the bit is
            // current there.
            return self.sty().empty_at_sync();
        }
        let mut child = self.node().first_child;
        while let Some(id) = child {
            let node = self.store().node(id).unwrap();
            match &node.kind {
                NodeKind::Element(_) => return false,
                NodeKind::Text(text) if !text.is_empty() => return false,
                _ => {}
            }
            child = node.next_sibling;
        }
        true
    }
    fn is_root(&self) -> bool {
        self.node()
            .parent
            .is_some_and(|p| matches!(self.store().node(p).unwrap().kind, NodeKind::Document))
    }
    fn has_custom_state(&self, name: &AtomIdent) -> bool {
        // `:dir()`, carried in a custom state (see `super::dir`). Stylo's snapshot
        // matching asks here for the old state too: no snapshot records a direction,
        // and a direction change restyles everything that can test it instead.
        if let Some(direction) = super::dir::carried_argument(&name.0) {
            let rtl = self.store().element_is_rtl(self.0.id);
            return if direction.eq_ignore_ascii_case("rtl") {
                rtl
            } else {
                direction.eq_ignore_ascii_case("ltr") && !rtl
            };
        }
        self.sty().custom_states.contains(&name.0)
    }
    fn add_element_unique_hashes(&self, filter: &mut BloomFilter) -> bool {
        each_relevant_element_hash(*self, |hash| filter.insert_hash(hash & BLOOM_HASH_MASK));
        true
    }
}

pub(crate) enum Children<'a> {
    Siblings(Option<SN<'a>>),
    Assigned(SN<'a>, std::slice::Iter<'a, NodeId>),
}

impl<'a> Iterator for Children<'a> {
    type Item = SN<'a>;
    fn next(&mut self) -> Option<SN<'a>> {
        match self {
            Children::Siblings(next) => {
                let current = (*next)?;
                *next = current.next_sibling();
                Some(current)
            }
            Children::Assigned(slot, ids) => {
                for id in ids.by_ref() {
                    if let Some(node) = slot.lookup(Some(*id)) {
                        return Some(node);
                    }
                }
                None
            }
        }
    }
}

impl<'a> TElement for SN<'a> {
    type ConcreteNode = SN<'a>;
    type TraversalChildrenIterator = Children<'a>;

    fn as_node(&self) -> Self::ConcreteNode {
        *self
    }
    fn implicit_scope_for_sheet_in_shadow_root(
        _opaque_host: OpaqueElement,
        _sheet_index: usize,
    ) -> Option<ImplicitScopeRoot> {
        None
    }
    /// Styles inherit along the flat tree (slot, host), not the DOM tree that
    /// `parent_element` follows for combinators.
    fn inheritance_parent(&self) -> Option<Self> {
        TElement::traversal_parent(self)
    }
    fn traversal_children(&self) -> LayoutIterator<Self::TraversalChildrenIterator> {
        if let Some(root) = self.lookup(self.store().shadow_root_of(self.0.id)) {
            return LayoutIterator(Children::Siblings(root.first_child()));
        }
        let slots = &self.shadow_state().slots;
        if let Some(assigned) = (!slots.is_empty()).then(|| slots.get(&self.0.id)).flatten() {
            if !assigned.is_empty() {
                return LayoutIterator(Children::Assigned(*self, assigned.iter()));
            }
        }
        LayoutIterator(Children::Siblings(self.first_child()))
    }
    fn is_html_element(&self) -> bool {
        self.sty().ns == ns!(html)
    }
    fn is_mathml_element(&self) -> bool {
        self.sty().ns == ns!(mathml)
    }
    fn is_svg_element(&self) -> bool {
        self.sty().ns == ns!(svg)
    }
    fn style_attribute(&self) -> Option<ArcBorrow<'_, Locked<PropertyDeclarationBlock>>> {
        self.sty().style_attr.as_ref().map(|a| a.borrow_arc())
    }
    fn state(&self) -> ElementState {
        self.sty().state
    }
    fn has_part_attr(&self) -> bool {
        false
    }
    fn exports_any_part(&self) -> bool {
        false
    }
    fn id(&self) -> Option<&Atom> {
        self.sty().id.as_ref()
    }
    fn each_class<F>(&self, mut callback: F)
    where
        F: FnMut(&AtomIdent),
    {
        for class in &self.sty().classes {
            callback(AtomIdent::cast(class));
        }
    }
    fn each_attr_name<F>(&self, mut callback: F)
    where
        F: FnMut(&style::LocalName),
    {
        for (name, _) in &self.sty().attrs {
            callback(GenericAtomIdent::cast(name));
        }
    }
    fn has_dirty_descendants(&self) -> bool {
        self.sty().dirty_descendants.load(Ordering::Relaxed)
    }
    fn has_snapshot(&self) -> bool {
        self.sty().has_snapshot.load(Ordering::Relaxed)
    }
    fn handled_snapshot(&self) -> bool {
        self.sty().snapshot_handled.load(Ordering::Relaxed)
    }
    unsafe fn set_handled_snapshot(&self) {
        self.sty().snapshot_handled.store(true, Ordering::Relaxed);
    }
    unsafe fn set_dirty_descendants(&self) {
        self.sty().dirty_descendants.store(true, Ordering::Relaxed);
    }
    unsafe fn unset_dirty_descendants(&self) {
        self.sty().dirty_descendants.store(false, Ordering::Relaxed);
    }
    fn store_children_to_process(&self, _n: isize) {
        unimplemented!("parallel traversal is not used")
    }
    fn did_process_child(&self) -> isize {
        unimplemented!("parallel traversal is not used")
    }
    unsafe fn ensure_data(&self) -> ElementDataMut<'_> {
        let slot = unsafe { &mut *self.sty().data.get() };
        if slot.is_none() {
            *slot = Some(ElementDataWrapper::default());
        }
        slot.as_mut().unwrap().borrow_mut()
    }
    unsafe fn clear_data(&self) {
        unsafe { *self.sty().data.get() = None };
    }
    fn has_data(&self) -> bool {
        unsafe { &*self.sty().data.get() }.is_some()
    }
    fn borrow_data(&self) -> Option<ElementDataRef<'_>> {
        self.sty().element_data()
    }
    fn mutate_data(&self) -> Option<ElementDataMut<'_>> {
        self.sty().element_data_mut()
    }
    fn skip_item_display_fixup(&self) -> bool {
        false
    }
    fn may_have_animations(&self) -> bool {
        self.sty().may_have_animations.load(Ordering::Relaxed) || self.sty().web_effects.is_some()
    }
    fn set_may_have_animations(&self) {
        self.sty()
            .may_have_animations
            .store(true, Ordering::Relaxed);
    }
    fn has_animations(&self, context: &SharedStyleContext) -> bool {
        // The style sharing cache asks this of candidates and targets. Servo's version
        // checks only the element's own CSS animations, so an element animated through
        // ::before, ::after or Web Animations would hand its animated styles to a sibling.
        if self.sty().web_effects.is_some() {
            return true;
        }
        let node = TNode::opaque(self);
        self.may_have_animations()
            && [
                None,
                Some(PseudoElement::Before),
                Some(PseudoElement::After),
            ]
            .into_iter()
            .any(|pseudo| {
                context
                    .animations
                    .has_active_animations_or_transitions(&AnimationSetKey::new(node, pseudo))
            })
    }
    fn has_css_animations(
        &self,
        context: &SharedStyleContext,
        pseudo_element: Option<PseudoElement>,
    ) -> bool {
        self.may_have_animations()
            && context
                .animations
                .has_active_animations(&AnimationSetKey::new(TNode::opaque(self), pseudo_element))
    }
    fn has_css_transitions(
        &self,
        context: &SharedStyleContext,
        pseudo_element: Option<PseudoElement>,
    ) -> bool {
        self.may_have_animations()
            && context
                .animations
                .has_active_transitions(&AnimationSetKey::new(TNode::opaque(self), pseudo_element))
    }
    fn animation_rule(
        &self,
        context: &SharedStyleContext,
    ) -> Option<Arc<Locked<PropertyDeclarationBlock>>> {
        // An ended animation without fill stays in its set (engine/animation.rs) with
        // no values: no empty block for it.
        let css = if self.sty().may_have_animations.load(Ordering::Relaxed) {
            context
                .animations
                .sets
                .read()
                .get(&AnimationSetKey::new_for_non_pseudo(TNode::opaque(self)))
                .and_then(|set| {
                    set.get_value_map_for_active_animations(context.current_time_for_animations)
                })
                .filter(|map| !map.is_empty())
                .map(|map| {
                    Arc::new(
                        self.shared()
                            .lock
                            .wrap(PropertyDeclarationBlock::from_animation_value_map(&map)),
                    )
                })
        } else {
            None
        };
        // Script animations apply over CSS animations, as in Chromium's composite order.
        match (css, &self.sty().web_effects) {
            (css, None) => css,
            (None, Some(web)) => Some(web.clone()),
            (Some(css), Some(web)) => {
                let lock = &self.shared().lock;
                let guard = lock.read();
                let mut block = css.read_with(&guard).clone();
                for declaration in web.read_with(&guard).normal_declaration_iter() {
                    block.push(declaration.clone(), style::properties::Importance::Normal);
                }
                drop(guard);
                Some(Arc::new(lock.wrap(block)))
            }
        }
    }
    fn transition_rule(
        &self,
        context: &SharedStyleContext,
    ) -> Option<Arc<Locked<PropertyDeclarationBlock>>> {
        if !self.sty().may_have_animations.load(Ordering::Relaxed) {
            return None;
        }
        context.animations.get_transition_declarations(
            &AnimationSetKey::new_for_non_pseudo(TNode::opaque(self)),
            context.current_time_for_animations,
            &self.shared().lock,
        )
    }
    fn shadow_root(&self) -> Option<<Self::ConcreteNode as TNode>::ConcreteShadowRoot> {
        self.lookup(self.store().shadow_root_of(self.0.id))
    }
    fn containing_shadow(&self) -> Option<<Self::ConcreteNode as TNode>::ConcreteShadowRoot> {
        self.lookup(self.sty().containing_shadow)
    }
    fn get_attr(&self, attr: &style::LocalName, ns: &style::Namespace) -> Option<String> {
        if ns.0 != ns!() {
            return None;
        }
        self.sty().attr(&attr.0).map(str::to_owned)
    }
    fn lang_attr(&self) -> Option<style::selector_parser::AttrValue> {
        self.attr(&local_name!("lang")).map(Into::into)
    }
    fn match_element_lang(
        &self,
        override_lang: Option<Option<style::selector_parser::AttrValue>>,
        value: &style::selector_parser::Lang,
    ) -> bool {
        // The language of the nearest element with a lang attribute.
        let own = match override_lang {
            Some(lang) => lang.map(|l| Cow::Owned(l.to_string())),
            None => {
                let mut found = None;
                let mut current = Some(*self);
                while let Some(el) = current {
                    if let Some(lang) = el.attr(&local_name!("lang")) {
                        found = Some(Cow::Borrowed(lang));
                        break;
                    }
                    current = TElement::traversal_parent(&el);
                }
                // Without a lang attribute, the meta-set language of the document.
                if found.is_none() && self.store().content_language.is_some() {
                    found = self.store().element_language(self.0.id).map(Cow::Borrowed);
                }
                found
            }
        };
        let Some(own) = own else { return false };
        // An empty language or range matches nothing, as in `element_matches_lang`: Chromium
        // doesn't match `lang=""` (it rejects `:lang("")` as a parse error).
        if own.is_empty() || value.is_empty() {
            return false;
        }
        // `own` is `value` or starts with it and `-`, ignoring ASCII case.
        let (own, wanted) = (own.as_bytes(), value.as_bytes());
        own.len() >= wanted.len()
            && own[..wanted.len()].eq_ignore_ascii_case(wanted)
            && own.get(wanted.len()).is_none_or(|b| *b == b'-')
    }
    fn is_html_document_body_element(&self) -> bool {
        self.html_local_name() == Some(&local_name!("body"))
            && self.node().parent == Some(self.store().document_element())
    }
    fn synthesize_presentational_hints_for_legacy_attributes<'h, V>(
        &self,
        _visited_handling: VisitedHandlingMode,
        hints: &mut V,
    ) where
        V: Push<ApplicableDeclarationBlock<'h>>,
        Self: 'h,
    {
        use style::rule_tree::{CascadeLevel, CascadeOrigin, StyleSourceBorrow};
        use style::stylesheets::layer_rule::LayerOrder;
        let mut push = |block: &'h Arc<Locked<PropertyDeclarationBlock>>| {
            hints.push(ApplicableDeclarationBlock::from_declarations(
                StyleSourceBorrow::from_declarations(block.borrow_arc()),
                CascadeLevel::new(CascadeOrigin::PresHints),
                LayerOrder::root(),
            ));
        };
        let sty = self.sty();
        if let Some(block) = &sty.hints {
            push(block);
        }
        // A table's cellpadding, border and rules style its cells.
        if matches!(
            self.html_local_name(),
            Some(&local_name!("td") | &local_name!("th"))
        ) {
            let mut ancestor = self.parent_element();
            while let Some(element) = ancestor {
                let table = element.sty();
                if element.html_local_name() == Some(&local_name!("table")) {
                    if let Some(block) = &table.cell_style {
                        push(block);
                    }
                    break;
                }
                ancestor = element.parent_element();
            }
        }
    }
    fn local_name(&self) -> &LocalName {
        &self.sty().local
    }
    fn namespace(&self) -> &Namespace {
        &self.sty().ns
    }
    fn query_container_size(
        &self,
        display: &style::values::specified::Display,
    ) -> euclid::default::Size2D<Option<app_units::Au>> {
        if !super::supports_size_containment(display) {
            return Default::default();
        }
        // Layout consumes computed styles. Never re-enter it from the cascade.
        *self
            .shared()
            .containers
            .borrow_mut()
            .entry(self.0.id)
            .or_default()
    }
    fn each_custom_state<F>(&self, mut callback: F)
    where
        F: FnMut(&AtomIdent),
    {
        for state in &self.sty().custom_states {
            callback(AtomIdent::cast(state));
        }
    }
    fn has_selector_flags(&self, flags: ElementSelectorFlags) -> bool {
        self.sty().selector_flags().contains(flags)
    }
    fn relative_selector_search_direction(&self) -> ElementSelectorFlags {
        let flags = self.sty().selector_flags();
        // An element on an ancestor search path also reports the sibling direction.
        // Stylo 0.24's `AncestorEarlierSibling` walk gives up at the first earlier
        // sibling that is not on a sibling search path, which misses the anchor of
        // `.a:has(~ div .b)` when `.b` sits after another child of the `div`. Firefox
        // fixed the walk to move up to the next ancestor instead; reporting both
        // directions here makes 0.24 walk at least as far. Drop this with a Stylo that
        // has the fix.
        if flags.intersects(ElementSelectorFlags::RELATIVE_SELECTOR_SEARCH_DIRECTION_ANCESTOR) {
            ElementSelectorFlags::RELATIVE_SELECTOR_SEARCH_DIRECTION_ANCESTOR_SIBLING
        } else if flags.contains(ElementSelectorFlags::RELATIVE_SELECTOR_SEARCH_DIRECTION_SIBLING) {
            ElementSelectorFlags::RELATIVE_SELECTOR_SEARCH_DIRECTION_SIBLING
        } else {
            ElementSelectorFlags::empty()
        }
    }
    fn compute_layout_damage(_old: &ComputedValues, _new: &ComputedValues) -> RestyleDamage {
        RestyleDamage::empty()
    }
}
