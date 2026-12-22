use crate::node::{
    string_heap_bytes, DocumentTypeData, ElementData, ElementNamespace, NodeData, NodeId, NodeKind,
};
use compact_str::CompactString;
use html5ever::LocalName;
use rustc_hash::{FxHashMap, FxHashSet};
use std::cell::{Cell, RefCell};
use std::fmt;

/// Element ids per key (an `id`, class name, or lowercase tag name), in insertion order.
/// Keys up to 24 bytes and lists of up to two ids are inline, so most ids and many class
/// names, which name one or two elements, allocate nothing beyond their table entry.
pub(crate) type NodeIndex = FxHashMap<CompactString, IndexList>;
pub(crate) type IndexList = smallvec::SmallVec<[NodeId; 2]>;

mod active;
mod attributes;
mod focus;
mod language;
mod lifetime;
pub(crate) mod link_mirror;
use link_mirror::LinkMirror;
mod mutation;
mod node_iterators;
mod ranges;
mod sheet_owners;
mod slots;
mod traversal;
pub(crate) use traversal::{InsertedNodes, TreeOrder};
mod window_names;

pub(crate) use link_mirror::LinkChunk;
pub use node_iterators::{IteratorPointer, NodeIterators};
pub use ranges::{BoundaryPoint, LiveRanges};

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum StoreError {
    InvalidNode(NodeId),
    InvalidParent(NodeId),
    HierarchyRequest,
    InvalidLiveRange(u32),
    InvalidNodeIterator(u32),
}

impl fmt::Display for StoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidNode(id) => write!(f, "invalid node id {id:?}"),
            Self::InvalidParent(id) => write!(f, "invalid parent node id {id:?}"),
            Self::HierarchyRequest => write!(f, "operation would create an invalid DOM hierarchy"),
            Self::InvalidLiveRange(handle) => write!(f, "invalid live range handle {handle}"),
            Self::InvalidNodeIterator(handle) => write!(f, "invalid node iterator handle {handle}"),
        }
    }
}

impl std::error::Error for StoreError {}

#[derive(Clone, Debug)]
struct NodeSlot {
    generation: u32,
    child_count: u32,
    node: Option<NodeData>,
}

/// The live node for `id`, borrowing only the node list so other store fields stay mutable.
fn node_in(nodes: &[NodeSlot], id: NodeId) -> Option<&NodeData> {
    nodes
        .get(id.index())
        .filter(|slot| slot.generation == id.generation())
        .and_then(|slot| slot.node.as_ref())
}

/// Whether `name` looks like an event handler content attribute such as `onclick`.
fn is_event_handler_attribute(name: &str) -> bool {
    name.len() > 2 && name.as_bytes()[..2].eq_ignore_ascii_case(b"on")
}

#[derive(Clone, Debug, Default)]
pub struct StoreStats {
    pub mutation_version: u64,
    pub nodes_created: u64,
}

const DOCUMENT_POSITION_DISCONNECTED: i32 = 1;
const DOCUMENT_POSITION_PRECEDING: i32 = 2;
const DOCUMENT_POSITION_FOLLOWING: i32 = 4;
const DOCUMENT_POSITION_CONTAINS: i32 = 8;
const DOCUMENT_POSITION_CONTAINED_BY: i32 = 16;
const DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: i32 = 32;

/// The runtime's explicit form state; absent overrides fall back to attributes.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub(crate) struct SelectorFormState {
    pub(crate) checked: Option<bool>,
    pub(crate) selected: Option<bool>,
    pub(crate) no_selected_option: bool,
}

/// Form-control state only the runtime knows, mirrored for selector matching.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub(crate) struct ControlState {
    /// The control's current value when it differs from its default (`None` follows the
    /// `value` attribute or, for textarea, its text).
    pub(crate) value: Option<String>,
    pub(crate) indeterminate: bool,
    pub(crate) custom_error: bool,
    /// The user edited the value (an `input` event reached the control), which arms
    /// `tooLong` and `tooShort`.
    pub(crate) edited: bool,
    pub(crate) bad_input: bool,
    /// A media element is playing (`:playing`, `:paused`).
    pub(crate) playing: bool,
}

/// An element in the top layer: a modal dialog, or a showing popover.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct TopLayerEntry {
    pub(crate) id: NodeId,
    pub(crate) modal: bool,
}

/// The natural size of an available image, in CSS pixels. A raster image has a width and a
/// height; an SVG image may lack either (its `width` or `height` is missing or a
/// percentage) and may have a natural ratio without them (its `viewBox`'s).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct NaturalSize {
    pub(crate) width: Option<f32>,
    pub(crate) height: Option<f32>,
    pub(crate) ratio: Option<f32>,
}

#[derive(Clone, Debug)]
pub struct DocumentStore {
    nodes: Vec<NodeSlot>,
    document_node: NodeId,
    document_element: NodeId,
    head: NodeId,
    body: NodeId,
    id_index: NodeIndex,
    class_index: NodeIndex,
    tag_index: NodeIndex,
    selector_form_states: FxHashMap<NodeId, SelectorFormState>,
    control_states: FxHashMap<NodeId, ControlState>,
    /// The natural size of the image each `<img>` or `<input type=image>` has available
    /// (the runtime loads images; see `set_image_natural_size`).
    image_natural_sizes: FxHashMap<NodeId, NaturalSize>,
    selector_focus: Vec<NodeId>,
    /// The elements `:active` matches, as the runtime sets them (document/active.rs).
    selector_active: Vec<NodeId>,
    selector_hover: Vec<NodeId>,
    /// Whether the focused element matches `:focus-visible` (the runtime decides, as
    /// Chromium's heuristics do).
    selector_focus_visible: bool,
    /// The element `:target` matches, as resolved by the runtime from the URL fragment.
    selector_target: Option<NodeId>,
    /// `document.designMode` is "on": the document's elements are editable.
    design_mode: bool,
    /// Shadow roots by host, and hosts by shadow root. A shadow root is a document
    /// fragment the runtime attached with `attach_shadow_root`.
    shadow_roots: FxHashMap<NodeId, NodeId>,
    shadow_hosts: FxHashMap<NodeId, NodeId>,
    /// The signal slots list for `slotchange` and what it keeps of shadow trees' slots.
    slot_changes: slots::SlotChanges,
    /// Custom element names defined in the registry of this document's window.
    defined_custom_elements: FxHashSet<String>,
    /// The defined names whose definition is form-associated (`static formAssociated`).
    form_associated_custom_elements: FxHashSet<String>,
    /// Elements whose custom element state is "undefined" or "failed", which
    /// `:defined` does not match: custom element candidates created while
    /// their name had no definition, until a constructor runs for them.
    pub(crate) undefined_custom_elements: FxHashSet<NodeId>,
    /// Custom states from `ElementInternals.states`, which `:state()` matches.
    custom_states: FxHashMap<NodeId, Vec<String>>,
    /// The top layer, in the order elements entered it: dialogs whose "is
    /// modal" flag is set (`showModal()`), which `:modal` matches, and showing
    /// popovers, which `:popover-open` matches. Empty until a test uses either,
    /// and few at once, so a list.
    pub(crate) top_layer: Vec<TopLayerEntry>,
    /// Document fragments that are a template element's contents.
    /// Template contents fragments, each with its template element.
    template_contents: FxHashMap<NodeId, NodeId>,
    /// Custom elements a constructor ran for.
    constructed_custom_elements: FxHashSet<NodeId>,
    /// The `is` value of customized built-in elements, which serialization
    /// writes as an `is` attribute when the element has none.
    pub(crate) is_values: FxHashMap<NodeId, String>,
    /// The qualified name of an element whose name the stored lowercase local name doesn't
    /// spell: a `createElementNS` name with uppercase letters (`fooBar`), or an SVG name the
    /// parser would camel-case given in lowercase (`clippath`). Serialization writes it.
    /// HTML elements, parsed elements and most created ones have none.
    pub(crate) element_names: FxHashMap<NodeId, CompactString>,
    /// Text nodes that are CDATA sections. They are text in every algorithm
    /// but report node type 4 and the name `#cdata-section`.
    pub(crate) cdata_sections: FxHashSet<NodeId>,
    /// Comment nodes that are processing instructions, with their targets. They hold
    /// their data as comments do, but report node type 7, their target as their name,
    /// and serialize as `<?target data?>`.
    pub(crate) processing_instructions: FxHashMap<NodeId, CompactString>,
    /// HTML elements of an HTML document whose `xml:lang` attribute is in the
    /// XML namespace (`setAttributeNS`), which `:lang()` reads; see
    /// `xml_lang_is_namespaced`. Empty unless a script sets one.
    pub(crate) namespaced_xml_lang: FxHashSet<NodeId>,
    /// Conservative `FLAG_MAY_AFFECT_*` bits accumulated by deferred inline `style` writes
    /// whose `"style"` attribute string has not been serialized yet. Preserved across
    /// `compute_node_flags()` rebuilds and cleared on sync, overwrite, removal, or free.
    pub(crate) deferred_style_flags: FxHashMap<NodeId, u32>,
    /// Elements whose `"style"` attribute an inline `CSSStyleDeclaration` write created and
    /// that script hasn't read in attribute order yet. Chromium adds the attribute to the
    /// element's list only when something first reads it (Element::SynchronizeAttribute), so
    /// until then an attribute added later goes before it: `"style"` stays last. Cleared when
    /// the attribute is set, removed or read (serialization, `getAttribute("style")`, the
    /// attribute names, cloning), or the element is freed.
    pub(crate) unsynced_style_attributes: RefCell<FxHashSet<NodeId>>,
    pub(crate) is_html_document: bool,
    /// Whether the document is in quirks mode, as the HTML parser decides from
    /// its doctype; `document.compatMode` reports it. Limited quirks counts as
    /// no-quirks there.
    pub(crate) quirks_mode: bool,
    /// Whether scripting is enabled for the document, as the HTML Standard has it: false
    /// for documents without a browsing context (`DOMParser`, `createHTMLDocument()`).
    /// The parser reads `<noscript>` contents as text and the serializer writes them
    /// unescaped only when it's true, and never inside template contents.
    pub(crate) scripting: bool,
    /// Whether a whole-document parse attaches declarative shadow roots without scripting:
    /// `Document.parseHTMLUnsafe()`'s document allows them, `DOMParser`'s does not.
    pub(crate) allows_declarative_shadow_roots: bool,
    /// Form owners the parser set that aren't the control's nearest form ancestor (a
    /// `<form>` in a table, or misnested end tags), by control. Each entry holds until a
    /// removal separates the control from the form or the control's `form` attribute
    /// changes; see `parser_form_owner`.
    pub(crate) parser_form_owners: FxHashMap<NodeId, NodeId>,
    /// Shadow roots the parser attached from `<template shadowrootmode>` (declarative
    /// shadow DOM) that the runtime hasn't wrapped yet: host, root and
    /// `DECLARATIVE_SHADOW_*` flags. `take_declarative_shadow_roots` empties it.
    pub(crate) declarative_shadow_roots: Vec<(NodeId, NodeId, u32)>,
    /// The pragma-set default language: the content of the first
    /// `<meta http-equiv=content-language>` inserted into the document, as
    /// Chromium takes it. Removing the element doesn't reset it.
    pub(crate) content_language: Option<String>,
    /// Whether the page's color scheme, from `<meta name=color-scheme>`, is dark: the
    /// used color scheme of elements whose `color-scheme` is `normal`.
    pub(crate) page_color_scheme_dark: bool,
    /// Upper bound on the `on*` attributes in the store; decremented on remove and free,
    /// so zero means none exist anywhere.
    event_handler_attributes: usize,
    /// Number of `disabled` attributes across live elements; zero means none exist anywhere.
    disabled_attributes: usize,
    /// Number of `contenteditable` attributes across live elements; zero means none exist anywhere.
    contenteditable_attributes: usize,
    /// Number of live `<fieldset>` elements; zero means no disabled-fieldset ancestor exists.
    fieldset_count: usize,
    /// Number of live `<form>` elements; zero means no control has a form owner.
    form_count: usize,
    /// Number of live sheet owner elements (`style`, `link`, `base`, `meta`).
    sheet_owner_elements: usize,
    /// Whether any stylesheet or inline `style` attribute in this store mentioned a CSS
    /// animation or transition (`STATUS_MAY_ANIMATE`).
    may_animate: bool,
    /// Capability bitmask of the active author stylesheets pushed to Stylo (`STATUS_SHEET_CAPABILITIES`).
    sheet_capabilities: u32,
    /// Heap bytes held by the nodes' text, comment and attribute values: the part of
    /// a node's cost that its count doesn't predict (`string_bytes`).
    string_bytes: usize,
    /// `string_bytes` at the runtime's last wrapper sweep, or its lowest since
    /// (`wrapper_sweep_due`).
    sweep_string_bytes: usize,
    /// `live_slot_count()` at the runtime's last wrapper sweep, or its lowest since.
    sweep_live_slots: usize,
    /// The elements with a `checked` content attribute or a checked selector state: every
    /// checked element, so insertion finds inserted checked radios without walking the
    /// inserted subtree.
    checked_candidates: FxHashSet<NodeId>,
    stats: StoreStats,
    /// Tree links JavaScript reads directly; see `link_mirror`.
    link_mirror: LinkMirror,
    /// Ranges the runtime keeps live, updated by every mutation.
    live_ranges: LiveRanges,
    /// NodeIterator positions, updated when nodes are removed.
    node_iterators: NodeIterators,
    /// For nodes the runtime watches (`children_stamp`), the value of
    /// `children_stamp_counter` when their child list or a child text's data last
    /// changed. Style elements use it to skip re-reading their text.
    children_stamps: FxHashMap<NodeId, u64>,
    children_stamp_counter: u64,
    /// Sheet owners as the runtime's sheet collection last saw them (`sheet_owners`).
    sheet_owners: sheet_owners::SheetOwners,
    /// How many times a `slot` or `name` attribute changed, which slot assignment reads.
    slot_attribute_changes: u64,
    /// Window names that may have lost their last element; see `window_names`.
    removed_window_names: window_names::RemovedWindowNames,
    /// Advances on changes layout reads outside computed styles: child lists and text
    /// data in connected trees, control values, element namespaces and the attributes in
    /// `layout_reads_attribute`. Attribute writes no style or layout reads (`aria-*`,
    /// `data-*`) and child-list changes in detached trees leave it, so they keep the
    /// last layout; so does any change while layout hasn't read it since it last
    /// advanced (`layout_version_read`).
    layout_version: u64,
    /// Whether layout read `layout_version` since it last advanced. Until it does, the
    /// version already differs from the one layout keyed its last layout on, so a child-list
    /// change needs neither another advance nor the connectedness walk.
    layout_version_read: Cell<bool>,
    /// Advances on the style log's changes except child-list changes in detached trees,
    /// which change no rendered style: while it stays, layout keeps the style version it
    /// last laid out with (`NativeDocument::layout_flush`), although the runtime's style
    /// version also advances for those changes.
    rendered_style_changes: u64,
    /// Whether layout read `rendered_style_changes` since it last advanced (see
    /// `layout_version_read`).
    rendered_style_changes_read: Cell<bool>,
    /// Style-relevant changes since Stylo last flushed.
    pub(crate) style_log: StyleLog,
    /// Freed slots a new node can take, most recently freed last (`lifetime`).
    free_slots: Vec<u32>,
    /// Slots freed since the engines last dropped their entries for them.
    freed_slots: Vec<u32>,
    /// Roots of subtrees removed since the last `reclaim_detached`.
    detached_roots: Vec<NodeId>,
    /// Nodes that may be wrapped roots of detached trees: removed while held, or created
    /// by script, since the runtime last asked (`detached_wrapper_trees`).
    wrapped_detached: Vec<NodeId>,
    reclaim_scratch: Vec<NodeId>,
    reclaim_keys: Option<Box<lifetime::FreedIndexKeys>>,
    /// The generations of the slots `release_free_tail` dropped, which slots appended at
    /// their indexes continue from.
    released_generations: lifetime::ReleasedGenerations,
    /// Scratch for class index updates: each token of the old and new values, as its
    /// range in its value and whether it is in the new one (`update_class_index`).
    class_tokens: Vec<attributes::ClassToken>,
    /// Whether the runtime marks the nodes it holds, so removed ones can be freed. A
    /// clone starts without the runtime's marks, so it starts off.
    node_freeing: FreeingSwitch,
}

/// `false` in a clone: see [`DocumentStore::node_freeing`].
#[derive(Debug, Default)]
struct FreeingSwitch(bool);

impl Clone for FreeingSwitch {
    fn clone(&self) -> Self {
        Self(false)
    }
}

impl std::ops::Deref for FreeingSwitch {
    type Target = bool;
    fn deref(&self) -> &bool {
        &self.0
    }
}

/// What changed since the style engine's last flush, recorded as mutations happen so
/// the engine can re-sync only those nodes. A clone gets a new epoch, so an engine
/// that sees a different store falls back to a full sync.
#[derive(Debug)]
pub(crate) struct StyleLog {
    pub(crate) epoch: u64,
    pub(crate) changes: Vec<StyleChange>,
    pub(crate) overflowed: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StyleChange {
    /// An element's attributes or namespace changed.
    Attributes(NodeId),
    /// A node's child list (or a child text's data) changed.
    Children(NodeId),
    /// Element state that only the element's own selectors read (focus, `:active`,
    /// `:target`, the top layer, custom states) changed.
    State(NodeId),
    /// Element state that other elements' form states can depend on (checkedness, a
    /// control's value or validity, `:defined` of a form-associated custom element)
    /// changed: the flush recomputes every form state, as for a form attribute change.
    FormState(NodeId),
    /// A control's mirrored state (value, indeterminate, custom error, edits, playback)
    /// changed: its own states, and the validity of its form owner and fieldset
    /// ancestors, which read it.
    Control(NodeId),
}

impl StyleLog {
    const LIMIT: usize = 16 * 1024;

    fn new() -> Self {
        static NEXT_EPOCH: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        Self {
            epoch: NEXT_EPOCH.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
            changes: Vec::new(),
            overflowed: false,
        }
    }

    /// Gives up on the log: the next flush restyles the whole document.
    pub(crate) fn overflow(&mut self) {
        self.overflowed = true;
        self.changes = Vec::new();
    }

    pub(crate) fn push(&mut self, change: StyleChange) {
        if self.overflowed {
            return;
        }
        if self.changes.len() >= Self::LIMIT {
            self.overflow();
            return;
        }
        if self.changes.last() != Some(&change) {
            self.changes.push(change);
        }
    }
}

impl Clone for StyleLog {
    fn clone(&self) -> Self {
        Self::new()
    }
}

impl Default for DocumentStore {
    fn default() -> Self {
        Self::new()
    }
}

impl DocumentStore {
    pub fn new() -> Self {
        let mut store = Self::without_nodes();

        let document = store.insert_node(NodeKind::Document);
        let html = store.create_element("html");
        let head = store.create_element("head");
        let body = store.create_element("body");

        store
            .append_child(document, html)
            .expect("document accepts html");
        store.append_child(html, head).expect("html accepts head");
        store.append_child(html, body).expect("html accepts body");

        store.document_node = document;
        store.document_element = html;
        store.head = head;
        store.body = body;
        store
    }

    pub(crate) fn new_empty_document() -> Self {
        let mut store = Self::without_nodes();
        let document = store.insert_node(NodeKind::Document);
        store.document_node = document;
        store.document_element = document;
        store.head = document;
        store.body = document;
        store
    }

    /// A store with no nodes yet; the document pointers are placeholders until
    /// the caller inserts the document node.
    fn without_nodes() -> Self {
        Self {
            nodes: Vec::new(),
            document_node: NodeId::new(0, 0),
            document_element: NodeId::new(0, 0),
            head: NodeId::new(0, 0),
            body: NodeId::new(0, 0),
            id_index: NodeIndex::default(),
            class_index: NodeIndex::default(),
            tag_index: NodeIndex::default(),
            selector_form_states: FxHashMap::default(),
            control_states: FxHashMap::default(),
            image_natural_sizes: FxHashMap::default(),
            selector_focus: Vec::new(),
            selector_active: Vec::new(),
            selector_hover: Vec::new(),
            selector_focus_visible: true,
            selector_target: None,
            design_mode: false,
            shadow_roots: FxHashMap::default(),
            shadow_hosts: FxHashMap::default(),
            slot_changes: slots::SlotChanges::default(),
            defined_custom_elements: FxHashSet::default(),
            form_associated_custom_elements: FxHashSet::default(),
            undefined_custom_elements: FxHashSet::default(),
            custom_states: FxHashMap::default(),
            top_layer: Vec::new(),
            template_contents: FxHashMap::default(),
            constructed_custom_elements: FxHashSet::default(),
            is_values: FxHashMap::default(),
            element_names: FxHashMap::default(),
            cdata_sections: FxHashSet::default(),
            processing_instructions: FxHashMap::default(),
            namespaced_xml_lang: FxHashSet::default(),
            deferred_style_flags: FxHashMap::default(),
            unsynced_style_attributes: RefCell::default(),
            is_html_document: true,
            quirks_mode: false,
            scripting: true,
            allows_declarative_shadow_roots: false,
            parser_form_owners: FxHashMap::default(),
            declarative_shadow_roots: Vec::new(),
            content_language: None,
            page_color_scheme_dark: false,
            event_handler_attributes: 0,
            disabled_attributes: 0,
            contenteditable_attributes: 0,
            fieldset_count: 0,
            form_count: 0,
            sheet_owner_elements: 0,
            may_animate: false,
            sheet_capabilities: 0,
            string_bytes: 0,
            sweep_string_bytes: 0,
            sweep_live_slots: 0,
            checked_candidates: FxHashSet::default(),
            stats: StoreStats::default(),
            link_mirror: LinkMirror::default(),
            live_ranges: LiveRanges::default(),
            node_iterators: NodeIterators::default(),
            children_stamps: FxHashMap::default(),
            children_stamp_counter: 0,
            sheet_owners: sheet_owners::SheetOwners::default(),
            slot_attribute_changes: 0,
            removed_window_names: window_names::RemovedWindowNames::default(),
            layout_version: 0,
            layout_version_read: Cell::new(false),
            rendered_style_changes: 0,
            rendered_style_changes_read: Cell::new(false),
            style_log: StyleLog::new(),
            free_slots: Vec::new(),
            freed_slots: Vec::new(),
            detached_roots: Vec::new(),
            wrapped_detached: Vec::new(),
            reclaim_scratch: Vec::new(),
            reclaim_keys: None,
            released_generations: lifetime::ReleasedGenerations::default(),
            class_tokens: Vec::new(),
            node_freeing: FreeingSwitch(false),
        }
    }

    /// Number of node slots ever allocated, live or not. Every node created
    /// from now on gets an arena index at or past it.
    pub(crate) fn arena_len(&self) -> usize {
        self.nodes.len()
    }

    pub fn document_node(&self) -> NodeId {
        self.document_node
    }

    pub fn document_element(&self) -> NodeId {
        self.document_element
    }

    pub fn document_type(&self) -> Option<NodeId> {
        let mut child = self.node(self.document_node).ok()?.first_child;
        while let Some(child_id) = child {
            let node = self.node(child_id).ok()?;
            if matches!(node.kind, NodeKind::DocumentType(_)) {
                return Some(child_id);
            }
            child = node.next_sibling;
        }
        None
    }

    pub fn head(&self) -> NodeId {
        self.head
    }

    pub fn body(&self) -> NodeId {
        self.body
    }

    /// Whether any element may have an `on*` event handler content attribute.
    pub fn may_have_event_handler_attributes(&self) -> bool {
        self.event_handler_attributes != 0
    }

    /// Whether any element may be checked, by its `checked` attribute or its state.
    pub fn may_have_checked_elements(&self) -> bool {
        !self.checked_candidates.is_empty()
    }

    /// The elements that may be checked: see `checked_candidates`.
    pub(crate) fn checked_candidates(&self) -> impl Iterator<Item = NodeId> + '_ {
        self.checked_candidates.iter().copied()
    }

    /// Heap bytes the nodes' text, comment and attribute values hold, for the external
    /// memory report.
    pub fn string_bytes(&self) -> usize {
        self.string_bytes
    }

    /// The memory the arena's free slots keep: a slot costs its full record whether or not
    /// a node is in it.
    pub fn free_slot_bytes(&self) -> usize {
        (self.nodes.len() - self.live_slot_count()) * std::mem::size_of::<NodeSlot>()
    }

    /// About what the store holds on the heap: its arena, its strings, and an average for a
    /// node's index entries and attributes. The parse cache bounds itself by it.
    pub(crate) fn approximate_heap_bytes(&self) -> usize {
        const PER_NODE_BEYOND_SLOT: usize = 64;
        self.nodes.capacity() * std::mem::size_of::<NodeSlot>()
            + self.nodes.len() * PER_NODE_BEYOND_SLOT
            + self.released_generations.capacity()
            + self.string_bytes
    }

    /// Drops the growth slack a parse left in the arena and the index lists (up to half of
    /// each when it ends just past a doubling), so a parsed document is the size of its
    /// clone. The parser calls it once a whole document is built.
    pub(crate) fn shrink_after_parse(&mut self) {
        let slack = |len: usize, capacity: usize| capacity - len > len / 8;
        if slack(self.nodes.len(), self.nodes.capacity()) {
            self.nodes.shrink_to_fit();
        }
        for index in [
            &mut self.tag_index,
            &mut self.id_index,
            &mut self.class_index,
        ] {
            for ids in index.values_mut() {
                if ids.spilled() && slack(ids.len(), ids.capacity()) {
                    ids.shrink_to_fit();
                }
            }
        }
    }

    /// Records a string that went from `before` to `after` heap bytes in place.
    pub(crate) fn adjust_string_bytes(&mut self, before: usize, after: usize) {
        self.string_bytes = (self.string_bytes + after).saturating_sub(before);
        self.sync_sweep_due_status();
    }

    pub(crate) fn sync_all_status_words(&mut self) {
        self.link_mirror.write_status(
            link_mirror::STATUS_MAY_HAVE_CHECKED,
            u32::from(!self.checked_candidates.is_empty()),
        );
        self.link_mirror.write_status(
            link_mirror::STATUS_MAY_HAVE_EVENT_HANDLERS,
            u32::from(self.event_handler_attributes != 0),
        );
        self.link_mirror.write_status(
            link_mirror::STATUS_MAY_HAVE_DISABLED,
            u32::from(self.disabled_attributes != 0),
        );
        self.link_mirror.write_status(
            link_mirror::STATUS_MAY_HAVE_FIELDSET,
            u32::from(self.fieldset_count != 0),
        );
        self.link_mirror.write_status(
            link_mirror::STATUS_MAY_HAVE_FORM,
            u32::from(self.form_count != 0),
        );
        self.sync_sheet_owner_status();
        self.sync_sweep_due_status();
        self.link_mirror
            .write_status(link_mirror::STATUS_MAY_ANIMATE, u32::from(self.may_animate));
        self.link_mirror.write_status(
            link_mirror::STATUS_SHEET_CAPABILITIES,
            self.sheet_capabilities,
        );
        self.link_mirror.write_status(
            link_mirror::STATUS_MAY_HAVE_CONTENTEDITABLE,
            u32::from(self.contenteditable_attributes != 0),
        );
    }

    pub(crate) fn set_sheet_capabilities(&mut self, caps: u32) {
        if self.sheet_capabilities != caps {
            self.sheet_capabilities = caps;
            self.link_mirror
                .write_status(link_mirror::STATUS_SHEET_CAPABILITIES, caps);
        }
    }

    pub(crate) fn may_animate(&self) -> bool {
        self.may_animate
    }

    pub(crate) fn note_may_animate(&mut self) {
        if !self.may_animate {
            self.may_animate = true;
            self.link_mirror
                .write_status(link_mirror::STATUS_MAY_ANIMATE, 1);
        }
    }

    pub(crate) fn sync_sheet_owner_status(&self) {
        self.link_mirror.write_status(
            link_mirror::STATUS_SHEET_OWNER_ATTRIBUTES,
            self.sheet_owners.attributes() as u32,
        );
        self.link_mirror.write_status(
            link_mirror::STATUS_HAS_SHEET_OWNERS,
            u32::from(self.sheet_owner_elements != 0 || !self.sheet_owners.last_is_empty()),
        );
        self.link_mirror.write_status(
            link_mirror::STATUS_SHEET_OWNER_TREE_EPOCH,
            self.sheet_owners.tree_epoch(),
        );
    }

    pub(crate) fn sync_sweep_due_status(&mut self) {
        let due = self.wrapper_sweep_due();
        self.link_mirror
            .write_status(link_mirror::STATUS_SWEEP_DUE, u32::from(due));
    }

    pub(crate) fn adjust_child_count(&mut self, parent: NodeId, delta: i32) {
        let index = parent.index();
        let slot = &mut self.nodes[index];
        slot.child_count = slot.child_count.saturating_add_signed(delta);
        self.link_mirror.write_child_count(index, slot.child_count);
    }

    pub(crate) fn set_child_count(&mut self, parent: NodeId, count: u32) {
        let index = parent.index();
        let slot = &mut self.nodes[index];
        slot.child_count = count;
        self.link_mirror.write_child_count(index, count);
    }

    pub fn stats(&self) -> &StoreStats {
        &self.stats
    }

    pub(crate) fn selector_form_state(&self, id: NodeId) -> SelectorFormState {
        self.selector_form_states
            .get(&id)
            .copied()
            .unwrap_or_default()
    }

    pub(crate) fn set_selector_form_state(
        &mut self,
        id: NodeId,
        state: SelectorFormState,
    ) -> Result<bool, StoreError> {
        if !matches!(self.node(id)?.kind, NodeKind::Element(_)) {
            return Err(StoreError::InvalidNode(id));
        }
        let previous = self.selector_form_state(id);
        if previous == state {
            return Ok(false);
        }
        if state.checked == Some(true) {
            let was_empty = self.checked_candidates.is_empty();
            self.checked_candidates.insert(id);
            if was_empty {
                self.link_mirror
                    .write_status(link_mirror::STATUS_MAY_HAVE_CHECKED, 1);
            }
        } else if previous.checked == Some(true)
            && !matches!(&self.node(id)?.kind, NodeKind::Element(e) if e.attributes.get("checked").is_some())
        {
            self.checked_candidates.remove(&id);
            if self.checked_candidates.is_empty() {
                self.link_mirror
                    .write_status(link_mirror::STATUS_MAY_HAVE_CHECKED, 0);
            }
        }
        if state == SelectorFormState::default() {
            self.selector_form_states.remove(&id);
        } else {
            self.selector_form_states.insert(id, state);
        }
        self.note_form_style_state(id);
        Ok(true)
    }

    pub(crate) fn control_state(&self, id: NodeId) -> Option<&ControlState> {
        self.control_states.get(&id)
    }

    /// Whether the runtime is playing the media element `id`.
    pub(crate) fn media_playing(&self, id: NodeId) -> bool {
        self.control_states.get(&id).is_some_and(|s| s.playing)
    }

    /// Mirrors runtime-only control state; returns whether it changed.
    pub(crate) fn set_control_state(
        &mut self,
        id: NodeId,
        state: ControlState,
    ) -> Result<bool, StoreError> {
        if !matches!(self.node(id)?.kind, NodeKind::Element(_)) {
            return Err(StoreError::InvalidNode(id));
        }
        let unchanged = match self.control_states.get(&id) {
            Some(current) => *current == state,
            None => state == ControlState::default(),
        };
        if unchanged {
            return Ok(false);
        }
        if state == ControlState::default() {
            self.control_states.remove(&id);
        } else {
            self.control_states.insert(id, state);
        }
        self.advance_layout_version();
        self.note_control_style_state(id);
        Ok(true)
    }

    /// The natural size of the image the element `id` has available, if one is.
    pub(crate) fn image_natural_size(&self, id: NodeId) -> Option<NaturalSize> {
        self.image_natural_sizes.get(&id).copied()
    }

    /// Mirrors the natural size of the image the runtime loaded for the element `id`
    /// (`None` while none is available), which layout sizes it by; returns whether it
    /// changed.
    pub(crate) fn set_image_natural_size(
        &mut self,
        id: NodeId,
        size: Option<NaturalSize>,
    ) -> Result<bool, StoreError> {
        if !matches!(self.node(id)?.kind, NodeKind::Element(_)) {
            return Err(StoreError::InvalidNode(id));
        }
        if self.image_natural_sizes.get(&id).copied() == size {
            return Ok(false);
        }
        match size {
            Some(size) => self.image_natural_sizes.insert(id, size),
            None => self.image_natural_sizes.remove(&id),
        };
        self.advance_layout_version();
        // Records the element for incremental layout, which builds its box again.
        self.note_control_style_state(id);
        Ok(true)
    }

    /// Sets or clears a dialog's "is modal" flag, which `:modal` matches. A
    /// modal dialog enters the top layer, above everything already in it.
    pub(crate) fn set_dialog_modal(&mut self, id: NodeId, modal: bool) {
        self.set_top_layer(id, TopLayerEntry { id, modal: true }, modal);
    }

    /// Sets or clears a popover's showing state, which `:popover-open` matches.
    pub(crate) fn set_popover_open(&mut self, id: NodeId, open: bool) {
        self.set_top_layer(id, TopLayerEntry { id, modal: false }, open);
    }

    fn set_top_layer(&mut self, id: NodeId, entry: TopLayerEntry, add: bool) {
        let position = self.top_layer.iter().position(|e| *e == entry);
        match (position, add) {
            (None, true) => self.top_layer.push(entry),
            (Some(position), false) => {
                self.top_layer.remove(position);
            }
            _ => return,
        }
        self.note_style_state(id);
    }

    /// Whether `:modal` matches: a dialog shown with `showModal()` that has
    /// not been closed or removed since. native-dom has no fullscreen.
    pub(crate) fn is_modal(&self, id: NodeId) -> bool {
        self.top_layer.contains(&TopLayerEntry { id, modal: true })
    }

    /// Whether `:popover-open` matches: a popover in the showing state.
    pub(crate) fn is_popover_open(&self, id: NodeId) -> bool {
        self.top_layer.contains(&TopLayerEntry { id, modal: false })
    }

    /// The dialog and popover removing steps: a modal dialog or showing popover
    /// inside a removed subtree, shadow trees included, leaves the top layer
    /// (hidden without events). As hiding an auto popover hides the auto
    /// popovers above it, those leave too.
    pub(super) fn top_layer_before_remove(&mut self, removed: NodeId) {
        let mut index = 0;
        let mut hide_auto_above = false;
        while index < self.top_layer.len() {
            let entry = self.top_layer[index];
            let auto = !entry.modal && self.popover_is_auto(entry.id);
            let inside = self
                .host_including_contains(removed, entry.id)
                .unwrap_or(true);
            if inside || (hide_auto_above && auto) {
                hide_auto_above |= auto;
                self.top_layer.remove(index);
                self.note_style_state(entry.id);
            } else {
                index += 1;
            }
        }
    }

    /// Whether an element's popover attribute is in the auto state.
    fn popover_is_auto(&self, id: NodeId) -> bool {
        self.attribute(id, "popover")
            .ok()
            .flatten()
            .is_some_and(|value| value.is_empty() || value.eq_ignore_ascii_case("auto"))
    }

    pub(crate) fn set_selector_focus(&mut self, focus: Vec<NodeId>) {
        if self.selector_focus != focus {
            // :focus and :focus-within change on the old and new focus chains.
            let old = std::mem::take(&mut self.selector_focus);
            for &id in old.iter().chain(&focus) {
                let mut current = Some(id);
                while let Some(node) = current {
                    self.note_style_state(node);
                    current = self.node(node).ok().and_then(|n| n.parent);
                }
            }
        }
        self.selector_focus = focus;
    }

    pub(crate) fn note_style_state(&mut self, id: NodeId) {
        self.advance_rendered_style_changes();
        self.style_log.push(StyleChange::State(id));
    }

    /// `note_style_state` for a control's mirrored state (`StyleChange::Control`).
    pub(crate) fn note_control_style_state(&mut self, id: NodeId) {
        self.advance_rendered_style_changes();
        self.style_log.push(StyleChange::Control(id));
    }

    /// `note_style_state` for a state other elements' form states can read.
    pub(crate) fn note_form_style_state(&mut self, id: NodeId) {
        self.advance_rendered_style_changes();
        self.style_log.push(StyleChange::FormState(id));
    }

    /// Records that `parent`'s child list changed.
    pub(crate) fn note_children_changed(&mut self, parent: NodeId) {
        self.note_child_data_changed(parent);
        self.note_slot_fallback_changed(parent);
    }

    /// Records that the data of one of `parent`'s child texts changed, which `:empty`,
    /// style elements and layout read as they read its child list.
    pub(crate) fn note_child_data_changed(&mut self, parent: NodeId) {
        if parent == self.document_node || parent == self.document_element {
            self.refresh_document_pointers();
        }
        // Layout and styles read only the document's trees, so a change in a detached tree
        // keeps the last layout; inserting that tree advances the versions then. A version
        // layout hasn't read since it last advanced needs no walk.
        let layout_read = self.layout_version_read.get();
        let styles_read = self.rendered_style_changes_read.get();
        if (layout_read || styles_read) && self.is_connected(parent).unwrap_or(true) {
            if layout_read {
                self.advance_layout_version();
            }
            if styles_read {
                self.advance_rendered_style_changes();
            }
        }
        self.note_style_children(parent);
        if self.sheet_owner_elements != 0
            && matches!(
                self.node(parent).map(|node| &node.kind),
                Ok(NodeKind::Element(element)) if element.local_name == html5ever::local_name!("style")
            )
        {
            self.bump_sheet_owner_tree_epoch();
        }
        if !self.children_stamps.is_empty() {
            if let Some(stamp) = self.children_stamps.get_mut(&parent) {
                self.children_stamp_counter += 1;
                *stamp = self.children_stamp_counter;
            }
        }
    }

    /// The version layout keys its cache on, with the style version (see the field). Only
    /// layout reads it: the read is what `layout_version_read` records.
    pub fn layout_version(&self) -> u64 {
        self.layout_version_read.set(true);
        self.layout_version
    }

    fn advance_layout_version(&mut self) {
        self.layout_version += 1;
        self.layout_version_read.set(false);
    }

    /// See the field. Only layout reads it, as it reads `layout_version`.
    pub fn rendered_style_changes(&self) -> u64 {
        self.rendered_style_changes_read.set(true);
        self.rendered_style_changes
    }

    fn advance_rendered_style_changes(&mut self) {
        self.rendered_style_changes += 1;
        self.rendered_style_changes_read.set(false);
    }

    /// Records an attribute change, which layout sees only through styles unless it
    /// reads the attribute itself.
    pub(crate) fn note_attribute_changed(&mut self, id: NodeId, name: &str) {
        // Custom elements often take a `label`; layout reads only an option's and an
        // optgroup's.
        let read = if name == "label" {
            self.is_html_element_named(id, "option") || self.is_html_element_named(id, "optgroup")
        } else if name == "alt" || name == "title" {
            // An image input's fallback text (`layout/replaced.rs`).
            self.is_html_element_named(id, "input")
        } else {
            layout_reads_attribute(name)
        };
        if read {
            self.advance_layout_version();
        }
    }

    /// A value that changes whenever `id`'s child list or one of its child texts'
    /// data changes, from the first call for `id` on.
    pub fn children_stamp(&mut self, id: NodeId) -> u64 {
        if let Some(stamp) = self.children_stamps.get(&id) {
            return *stamp;
        }
        self.children_stamp_counter += 1;
        self.children_stamps.insert(id, self.children_stamp_counter);
        self.children_stamp_counter
    }

    pub(crate) fn note_style_children(&mut self, parent: NodeId) {
        self.style_log.push(StyleChange::Children(parent));
    }

    pub(crate) fn note_style_attributes(&mut self, id: NodeId) {
        self.advance_rendered_style_changes();
        self.style_log.push(StyleChange::Attributes(id));
    }

    pub(crate) fn selector_focus_ids(&self) -> Vec<NodeId> {
        self.selector_focus.clone()
    }

    pub(crate) fn set_selector_focus_visible(&mut self, visible: bool) {
        if self.selector_focus_visible != visible {
            // :focus-visible changes on the focused element without a focus move (a key
            // pressed after a pointer press focused it).
            let focus = std::mem::take(&mut self.selector_focus);
            for &id in &focus {
                self.note_style_state(id);
            }
            self.selector_focus = focus;
        }
        self.selector_focus_visible = visible;
    }

    /// `:focus-visible`: the focused element (or a host it is retargeted to) when its
    /// focus should be shown; nothing when nothing is focused.
    pub(crate) fn selector_focus_visible_matches(&self, id: NodeId) -> bool {
        self.selector_focus_visible && self.selector_focus.contains(&id)
    }

    /// `:focus`: the focused element and each shadow host it is retargeted to. Nothing
    /// matches when nothing is focused: the body `activeElement` falls back to is not
    /// focused, as in Chromium.
    pub(crate) fn selector_focus_matches(&self, id: NodeId) -> bool {
        self.selector_focus.contains(&id)
    }

    /// Whether `id` is the focused element or a shadow-including ancestor of
    /// it. The focus list holds the focused element and each shadow host
    /// above it, so walking parents from each entry covers the flat tree.
    /// Unlike `:focus`, nothing matches when nothing is focused.
    pub(crate) fn selector_focus_within_matches(&self, id: NodeId) -> bool {
        self.selector_focus.iter().any(|&focused| {
            let mut current = Some(focused);
            while let Some(node) = current {
                if node == id {
                    return true;
                }
                current = self.node(node).ok().and_then(|node| node.parent);
            }
            false
        })
    }

    pub(crate) fn set_is_value(&mut self, id: NodeId, value: String) {
        // An element created with an `is` value looks that value up.
        self.note_custom_element_candidate(id, &value);
        self.is_values.insert(id, value);
    }

    pub(crate) fn is_value(&self, id: NodeId) -> Option<&str> {
        self.is_values.get(&id).map(String::as_str)
    }

    /// Records `qualified_name` as `id`'s name, as given to `createElementNS`, when the
    /// stored lowercase name doesn't spell it, or when it has a colon: the store can't tell
    /// a created `s:desc` (prefix `s`) from a parsed `<s:desc>` (no prefix) otherwise.
    pub(crate) fn set_element_name(&mut self, id: NodeId, qualified_name: &str) {
        let Ok(NodeKind::Element(element)) = self.node(id).map(|node| &node.kind) else {
            return;
        };
        if qualified_name.contains(':')
            || crate::serializer::default_tag_name(element) != qualified_name
        {
            self.element_names
                .insert(id, CompactString::from(qualified_name));
        }
    }

    /// The qualified name `id` (an element whose data is `element`) serializes with.
    pub(crate) fn element_tag_name<'a>(&'a self, id: NodeId, element: &'a ElementData) -> &'a str {
        if !self.element_names.is_empty() {
            if let Some(name) = self.element_names.get(&id) {
                return name;
            }
        }
        crate::serializer::default_tag_name(element)
    }

    /// Records a name defined in this document's registry. Elements created
    /// with it afterwards count as defined, since the runtime constructs them
    /// when it first wraps them; existing ones stay undefined until upgraded.
    pub(crate) fn define_custom_element(&mut self, name: String, form_associated: bool) {
        if form_associated {
            self.form_associated_custom_elements.insert(name.clone());
        }
        self.defined_custom_elements.insert(name);
    }

    /// Whether the HTML element `id` named `local_name` is a form-associated custom
    /// element: its definition is form-associated and it is defined (Chromium checks
    /// the "custom" state). Only autonomous custom elements can be form-associated.
    pub(crate) fn is_form_associated_custom_element(&self, id: NodeId, local_name: &str) -> bool {
        !self.form_associated_custom_elements.is_empty()
            && self.form_associated_custom_elements.contains(local_name)
            && self.element_is_defined(id)
    }

    /// Records that a custom element constructor ran for `id`, which moves it
    /// to the "custom" state. Returns whether `:defined` changed for it.
    pub(crate) fn set_custom_element_defined(&mut self, id: NodeId) -> bool {
        self.constructed_custom_elements.insert(id);
        let changed = self.undefined_custom_elements.remove(&id);
        if changed {
            self.note_form_style_state(id);
        }
        changed
    }

    /// Records that the element's constructor threw: its state is "failed",
    /// which `:defined` does not match. Returns whether that changed.
    pub(crate) fn set_custom_element_failed(&mut self, id: NodeId) -> bool {
        self.constructed_custom_elements.remove(&id);
        let changed = self.undefined_custom_elements.insert(id);
        if changed {
            self.note_form_style_state(id);
        }
        changed
    }

    /// Whether `:defined` matches the element `id`: every element but an HTML
    /// custom element candidate that has no definition or whose upgrade failed.
    /// A candidate in template contents, which has no registry, counts as
    /// undefined unless a constructor ran for it before it moved there.
    pub(crate) fn element_is_defined(&self, id: NodeId) -> bool {
        if self.undefined_custom_elements.contains(&id) {
            return false;
        }
        if self.template_contents.is_empty() || self.constructed_custom_elements.contains(&id) {
            return true;
        }
        let candidate = match self.node(id).map(|node| &node.kind) {
            Ok(NodeKind::Element(element)) => {
                element.namespace == ElementNamespace::Html
                    && (self.is_value(id).is_some()
                        || element.attributes.get("is").is_some()
                        || is_valid_custom_element_name(&element.local_name))
            }
            _ => false,
        };
        !(candidate && self.is_in_template_contents(id))
    }

    /// Marks a new HTML element whose definition name is `name` as undefined
    /// when no definition of that name exists yet.
    fn note_custom_element_candidate(&mut self, id: NodeId, name: &str) {
        if self.defined_custom_elements.contains(name) {
            self.undefined_custom_elements.remove(&id);
        } else {
            self.undefined_custom_elements.insert(id);
        }
    }

    /// Whether a new HTML element named `local_name` starts undefined: it is a
    /// custom element candidate (any `is` value, or a valid custom element
    /// name) whose name has no definition yet.
    pub(crate) fn starts_undefined(&self, local_name: &str, is: Option<&str>) -> bool {
        match is {
            Some(is) => !self.defined_custom_elements.contains(is),
            None => {
                is_valid_custom_element_name(local_name)
                    && !self.defined_custom_elements.contains(local_name)
            }
        }
    }

    pub(crate) fn set_selector_target(&mut self, target: Option<NodeId>) {
        for id in [self.selector_target, target].into_iter().flatten() {
            self.note_style_state(id);
        }
        self.selector_target = target;
    }

    /// Records `root`, a document fragment, as the shadow root of element `host`.
    pub fn attach_shadow_root(&mut self, host: NodeId, root: NodeId) -> Result<(), StoreError> {
        if !matches!(self.node(host)?.kind, NodeKind::Element(_)) {
            return Err(StoreError::InvalidNode(host));
        }
        if !matches!(self.node(root)?.kind, NodeKind::DocumentFragment) {
            return Err(StoreError::InvalidNode(root));
        }
        self.shadow_roots.insert(host, root);
        self.shadow_hosts.insert(root, host);
        self.mirror_shadow_host(root, Some(host));
        self.note_children_changed(host);
        self.note_sheet_owner_tree_maybe_changed();
        Ok(())
    }

    /// The shadow roots the parser attached since the last call, as host, root and
    /// `DECLARATIVE_SHADOW_*` flags, for the runtime to wrap.
    pub fn take_declarative_shadow_roots(&mut self) -> Vec<(NodeId, NodeId, u32)> {
        std::mem::take(&mut self.declarative_shadow_roots)
    }

    pub fn shadow_root_of(&self, host: NodeId) -> Option<NodeId> {
        if self.shadow_roots.is_empty() {
            return None;
        }
        self.shadow_roots.get(&host).copied()
    }

    pub fn shadow_host_of(&self, root: NodeId) -> Option<NodeId> {
        if self.shadow_hosts.is_empty() {
            return None;
        }
        self.shadow_hosts.get(&root).copied()
    }

    /// A value that changes whenever a `slot` or `name` attribute changes.
    pub(crate) fn slot_attribute_changes(&self) -> u64 {
        self.slot_attribute_changes
    }

    pub(crate) fn shadow_hosts(&self) -> impl Iterator<Item = (NodeId, NodeId)> + '_ {
        self.shadow_roots.iter().map(|(host, root)| (*host, *root))
    }

    /// Sets `document.designMode` ("on" is `true`). Every element's `:read-write` may change,
    /// so the next style flush restyles the whole document.
    pub(crate) fn set_design_mode(&mut self, on: bool) {
        if self.design_mode != on {
            self.design_mode = on;
            self.style_log.overflow();
        }
    }

    pub(crate) fn design_mode(&self) -> bool {
        self.design_mode
    }

    pub(crate) fn selector_target_matches(&self, id: NodeId) -> bool {
        self.selector_target == Some(id)
    }

    pub fn create_element(&mut self, local_name: &str) -> NodeId {
        // An element starts in the HTML namespace; set_element_namespace
        // clears the mark for any other. Validity is checked on the name as
        // given: an uppercase name (from createElementNS) is no custom element name.
        let undefined = self.starts_undefined(local_name, None);
        self.insert_element(ElementData::new(local_name), undefined)
    }

    /// Inserts a new element and adds it to the indexes and side tables.
    fn insert_element(&mut self, element: ElementData, undefined: bool) -> NodeId {
        let id = self.insert_node(NodeKind::Element(element));
        if undefined {
            self.undefined_custom_elements.insert(id);
        }
        self.index_node(id);
        self.ensure_template_content(id);
        id
    }

    pub(crate) fn create_element_with_attributes<I, K, V>(
        &mut self,
        local_name: LocalName,
        namespace: ElementNamespace,
        attributes: I,
    ) -> NodeId
    where
        I: IntoIterator<Item = (K, V)>,
        K: Into<LocalName>,
        V: Into<compact_str::CompactString>,
    {
        let mut element = ElementData::with_atom(crate::node::lowercase_local_name(local_name));
        element.namespace = namespace;
        let attributes = attributes.into_iter();
        if let Some(count) = attributes.size_hint().1 {
            element.attributes.reserve_exact(count);
        }
        for (name, value) in attributes {
            element.attributes.insert(name.into(), value.into());
        }
        // The parser takes the is value from the token's `is` attribute.
        let undefined = namespace == ElementNamespace::Html
            && self.starts_undefined(&element.local_name, element.attributes.get("is"));
        self.insert_element(element, undefined)
    }

    pub fn create_text(&mut self, value: impl Into<CompactString>) -> NodeId {
        self.insert_node(NodeKind::Text(value.into()))
    }

    pub fn create_comment(&mut self, value: impl Into<CompactString>) -> NodeId {
        self.insert_node(NodeKind::Comment(value.into()))
    }

    pub fn create_document_type(
        &mut self,
        name: impl Into<String>,
        public_id: impl Into<String>,
        system_id: impl Into<String>,
    ) -> NodeId {
        self.insert_node(NodeKind::DocumentType(Box::new(DocumentTypeData::new(
            name, public_id, system_id,
        ))))
    }

    pub fn create_document_fragment(&mut self) -> NodeId {
        self.insert_node(NodeKind::DocumentFragment)
    }

    pub fn node(&self, id: NodeId) -> Result<&NodeData, StoreError> {
        node_in(&self.nodes, id).ok_or(StoreError::InvalidNode(id))
    }

    pub fn node_mut(&mut self, id: NodeId) -> Result<&mut NodeData, StoreError> {
        self.nodes
            .get_mut(id.index())
            .filter(|slot| slot.generation == id.generation())
            .and_then(|slot| slot.node.as_mut())
            .ok_or(StoreError::InvalidNode(id))
    }

    pub fn node_name(&self, id: NodeId) -> Result<String, StoreError> {
        let (name, uppercase) = self.node_name_parts(id)?;
        Ok(if uppercase {
            name.to_ascii_uppercase()
        } else {
            name.to_owned()
        })
    }

    /// [`Self::node_name`] as a borrowed string and whether it is to be ASCII-uppercased.
    pub fn node_name_parts(&self, id: NodeId) -> Result<(&str, bool), StoreError> {
        let kind = &self.node(id)?.kind;
        if self.is_cdata_section(id) {
            return Ok(("#cdata-section", false));
        }
        if let Some(target) = self.processing_instruction_target(id) {
            return Ok((target, false));
        }
        Ok(kind.node_name_parts())
    }

    /// The DOM node type, which is 4 for a CDATA section and 7 for a processing
    /// instruction.
    pub fn node_type(&self, id: NodeId) -> Result<i32, StoreError> {
        let kind = &self.node(id)?.kind;
        Ok(if self.is_cdata_section(id) {
            4
        } else if self.processing_instruction_target(id).is_some() {
            7
        } else {
            kind.node_type()
        })
    }

    pub fn create_processing_instruction(
        &mut self,
        target: impl Into<CompactString>,
        data: impl Into<CompactString>,
    ) -> NodeId {
        let id = self.create_comment(data);
        self.mark_processing_instruction(id, target.into());
        id
    }

    pub(crate) fn mark_processing_instruction(&mut self, id: NodeId, target: CompactString) {
        self.processing_instructions.insert(id, target);
        self.mirror_node_flags(id);
    }

    /// The target of `id` when it is a processing instruction.
    pub(crate) fn processing_instruction_target(&self, id: NodeId) -> Option<&str> {
        if self.processing_instructions.is_empty() {
            return None;
        }
        self.processing_instructions
            .get(&id)
            .map(CompactString::as_str)
    }

    pub fn create_cdata_section(&mut self, data: impl Into<CompactString>) -> NodeId {
        let id = self.create_text(data);
        self.mark_cdata_section(id);
        id
    }

    pub(crate) fn mark_cdata_section(&mut self, id: NodeId) {
        self.cdata_sections.insert(id);
        self.mirror_node_flags(id);
    }

    pub(crate) fn is_cdata_section(&self, id: NodeId) -> bool {
        !self.cdata_sections.is_empty() && self.cdata_sections.contains(&id)
    }

    pub fn node_value(&self, id: NodeId) -> Result<Option<String>, StoreError> {
        Ok(match &self.node(id)?.kind {
            NodeKind::Text(value) | NodeKind::Comment(value) => Some(value.to_string()),
            NodeKind::Document
            | NodeKind::DocumentType(_)
            | NodeKind::DocumentFragment
            | NodeKind::Element(_) => None,
        })
    }

    pub fn set_node_value(&mut self, id: NodeId, value: impl AsRef<str>) -> Result<(), StoreError> {
        // Setting the data replaces all of it.
        self.replace_node_data(id, value, 0, u32::MAX, 0)
    }

    /// Appends `data` to a text or comment node's data in place, as the parser
    /// does when html5ever delivers a text run in chunks. Appending at the end
    /// moves no live range boundary point (replace data at offset = length,
    /// count 0), so unlike `replace_node_data` this needs no UTF-16 length and
    /// costs only the amortized growth of the node's buffer.
    pub(crate) fn append_node_data(&mut self, id: NodeId, data: &str) -> Result<(), StoreError> {
        match &mut self.node_mut(id)?.kind {
            NodeKind::Text(text) | NodeKind::Comment(text) => {
                let before = string_heap_bytes(text);
                text.push_str(data);
                let after = string_heap_bytes(text);
                self.adjust_string_bytes(before, after);
            }
            NodeKind::Document
            | NodeKind::DocumentType(_)
            | NodeKind::DocumentFragment
            | NodeKind::Element(_) => return Ok(()),
        }
        self.bump_mutation();
        if let Some(parent) = self.node(id)?.parent {
            self.note_child_data_changed(parent);
        }
        Ok(())
    }

    /// Sets character data to `value`, the result of replacing `count` UTF-16
    /// code units at `offset` with `added` code units, and moves live range
    /// boundary points in the node as replace data does.
    pub fn replace_node_data(
        &mut self,
        id: NodeId,
        value: impl AsRef<str>,
        offset: u32,
        count: u32,
        added: u32,
    ) -> Result<(), StoreError> {
        if matches!(
            self.node(id)?.kind,
            NodeKind::Text(_) | NodeKind::Comment(_)
        ) {
            self.ranges_replace_data(id, offset, count, added);
        }
        match &mut self.node_mut(id)?.kind {
            NodeKind::Text(text) | NodeKind::Comment(text) => {
                // Copy into the existing buffer: no allocation when the data fits.
                let before = string_heap_bytes(text);
                text.clear();
                text.push_str(value.as_ref());
                let after = string_heap_bytes(text);
                self.adjust_string_bytes(before, after);
                self.bump_mutation();
                // :empty and style elements read child text.
                if let Some(parent) = self.node(id)?.parent {
                    self.note_child_data_changed(parent);
                }
                Ok(())
            }
            NodeKind::Document
            | NodeKind::DocumentType(_)
            | NodeKind::DocumentFragment
            | NodeKind::Element(_) => Ok(()),
        }
    }

    pub fn document_type_name(&self, id: NodeId) -> Result<String, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::DocumentType(document_type) => Ok(document_type.name.clone()),
            _ => Err(StoreError::InvalidNode(id)),
        }
    }

    pub fn document_type_public_id(&self, id: NodeId) -> Result<String, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::DocumentType(document_type) => Ok(document_type.public_id.clone()),
            _ => Err(StoreError::InvalidNode(id)),
        }
    }

    pub fn document_type_system_id(&self, id: NodeId) -> Result<String, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::DocumentType(document_type) => Ok(document_type.system_id.clone()),
            _ => Err(StoreError::InvalidNode(id)),
        }
    }

    /// Whether `id` is an HTML element named `local_name`.
    pub(crate) fn is_html_element_named(&self, id: NodeId, local_name: &str) -> bool {
        matches!(
            self.node(id).map(|node| &node.kind),
            Ok(NodeKind::Element(element))
                if element.namespace == ElementNamespace::Html && *element.local_name == *local_name
        )
    }

    pub fn is_element_named(&self, id: NodeId, local_name: impl AsRef<str>) -> bool {
        let Ok(node) = self.node(id) else {
            return false;
        };
        match &node.kind {
            NodeKind::Element(element) => *element.local_name == *local_name.as_ref(),
            _ => false,
        }
    }

    pub fn element_namespace(&self, id: NodeId) -> Result<ElementNamespace, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::Element(element) => Ok(element.namespace),
            _ => Err(StoreError::InvalidNode(id)),
        }
    }

    /// Records the namespace of an element created outside the parser, such as by
    /// `createElementNS`. Elements are in the HTML namespace by default.
    pub fn set_element_namespace(
        &mut self,
        id: NodeId,
        namespace: ElementNamespace,
    ) -> Result<(), StoreError> {
        match &mut self.node_mut(id)?.kind {
            NodeKind::Element(element) => {
                element.namespace = namespace;
                // Only an HTML template has template contents (createElementNS(svg,
                // "template") is an ordinary element); the empty contents go.
                let contents = if namespace != ElementNamespace::Html {
                    element.template_content.take()
                } else {
                    None
                };
                self.advance_layout_version();
                if namespace != ElementNamespace::Html {
                    self.undefined_custom_elements.remove(&id);
                }
                if let Some(contents) = contents {
                    self.template_contents.remove(&contents);
                    self.note_detached(contents);
                }
                self.note_style_attributes(id);
                self.mirror_node_flags(id);
                Ok(())
            }
            _ => Err(StoreError::InvalidNode(id)),
        }
    }

    pub fn template_content(&self, id: NodeId) -> Result<Option<NodeId>, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::Element(element) => Ok(element.template_content),
            _ => Err(StoreError::InvalidNode(id)),
        }
    }

    /// Whether `id` is inside a template element's contents, whose document
    /// has no browsing context: custom elements there are never upgraded.
    pub fn is_in_template_contents(&self, id: NodeId) -> bool {
        self.is_template_content(self.root_node(id).unwrap_or(id))
    }

    pub(crate) fn set_template_content(
        &mut self,
        element_id: NodeId,
        content_id: NodeId,
    ) -> Result<(), StoreError> {
        self.ensure_document_fragment(content_id)?;
        match &mut self.node_mut(element_id)?.kind {
            NodeKind::Element(element) => {
                element.template_content = Some(content_id);
                self.template_contents.insert(content_id, element_id);
                Ok(())
            }
            _ => Err(StoreError::InvalidNode(element_id)),
        }
    }

    fn insert_node(&mut self, kind: NodeKind) -> NodeId {
        let mut checked = false;
        let mut sheet_owner_added = false;
        if let NodeKind::Element(element) = &kind {
            if !element.attributes.is_empty() {
                let mut added_handlers = 0usize;
                let mut has_disabled = false;
                let mut has_contenteditable = false;
                let mut animates = false;
                for (name, value) in element.attributes.iter() {
                    if is_event_handler_attribute(name) {
                        added_handlers += 1;
                    } else if name == "disabled" {
                        has_disabled = true;
                    } else if name == "contenteditable" {
                        has_contenteditable = true;
                    } else if name == "checked" {
                        checked = true;
                    } else if !self.may_animate
                        && !animates
                        && name == "style"
                        && link_mirror::inline_style_may_animate(value)
                    {
                        animates = true;
                    }
                }
                if added_handlers != 0 {
                    let was_zero = self.event_handler_attributes == 0;
                    self.event_handler_attributes += added_handlers;
                    if was_zero {
                        self.link_mirror
                            .write_status(link_mirror::STATUS_MAY_HAVE_EVENT_HANDLERS, 1);
                    }
                }
                if has_disabled {
                    let was_zero = self.disabled_attributes == 0;
                    self.disabled_attributes += 1;
                    if was_zero {
                        self.link_mirror
                            .write_status(link_mirror::STATUS_MAY_HAVE_DISABLED, 1);
                    }
                }
                if has_contenteditable {
                    let was_zero = self.contenteditable_attributes == 0;
                    self.contenteditable_attributes += 1;
                    if was_zero {
                        self.link_mirror
                            .write_status(link_mirror::STATUS_MAY_HAVE_CONTENTEDITABLE, 1);
                    }
                }
                if animates {
                    self.note_may_animate();
                }
            }
            if element.local_name == html5ever::local_name!("fieldset") {
                let was_zero = self.fieldset_count == 0;
                self.fieldset_count += 1;
                if was_zero {
                    self.link_mirror
                        .write_status(link_mirror::STATUS_MAY_HAVE_FIELDSET, 1);
                }
            } else if element.local_name == html5ever::local_name!("form") {
                let was_zero = self.form_count == 0;
                self.form_count += 1;
                if was_zero {
                    self.link_mirror
                        .write_status(link_mirror::STATUS_MAY_HAVE_FORM, 1);
                }
            }
            if sheet_owners::is_sheet_owner(element) {
                self.sheet_owner_elements += 1;
                sheet_owner_added = true;
            }
        }
        let id = self.insert_node_slot(kind, sheet_owner_added);
        if checked {
            let was_empty = self.checked_candidates.is_empty();
            self.checked_candidates.insert(id);
            if was_empty {
                self.link_mirror
                    .write_status(link_mirror::STATUS_MAY_HAVE_CHECKED, 1);
            }
        }
        id
    }

    fn insert_node_slot(&mut self, kind: NodeKind, sheet_owner_added: bool) -> NodeId {
        self.stats.nodes_created += 1;
        self.string_bytes += kind.string_heap_bytes();
        let id = if let Some(index) = self.reusable_slot() {
            let slot = &mut self.nodes[index];
            slot.child_count = 0;
            slot.node = Some(NodeData::new(kind));
            NodeId::new(index, slot.generation)
        } else {
            let index = self.nodes.len();
            // A slot appended where a released tail was continues the released slot's
            // generations.
            let generation = self.released_generations.take(index);
            let id = NodeId::new(index, generation);
            self.nodes.push(NodeSlot {
                generation,
                child_count: 0,
                node: Some(NodeData::new(kind)),
            });
            id
        };
        if let Some(node) = self.nodes[id.index()].node.as_ref() {
            let flags = self.compute_node_flags(id, &node.kind);
            self.link_mirror.write_flags(id.index(), flags);
            self.link_mirror
                .write_name_code(id.index(), self.html_name_code_of(&node.kind));
            self.link_mirror.write_child_count(id.index(), 0);
        }
        if sheet_owner_added {
            self.sync_sheet_owner_status();
        }
        self.sync_sweep_due_status();
        id
    }

    fn first_child_by_tag(&self, root: NodeId, tag_name: &str) -> Option<NodeId> {
        let mut child = self.node(root).ok()?.first_child;
        while let Some(child_id) = child {
            if self.is_element_named(child_id, tag_name) {
                return Some(child_id);
            }
            child = self.node(child_id).ok()?.next_sibling;
        }
        None
    }

    fn collect_descendant_elements_matching(
        &self,
        root: NodeId,
        result: &mut Vec<NodeId>,
        predicate: &mut impl FnMut(NodeId, &ElementData) -> bool,
    ) -> Result<(), StoreError> {
        let mut child = self.node(root)?.first_child;
        while let Some(child_id) = child {
            let (next_child, matches) = {
                let node = self.node(child_id)?;
                let matches = match &node.kind {
                    NodeKind::Element(element) => predicate(child_id, element),
                    _ => false,
                };
                (node.next_sibling, matches)
            };
            if matches {
                result.push(child_id);
            }
            self.collect_descendant_elements_matching(child_id, result, predicate)?;
            child = next_child;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;

/// Whether `name` is a valid custom element name (whatwg/html#7991): a valid
/// element local name that starts with a lowercase ASCII letter, contains a
/// hyphen and no uppercase ASCII letter, and is not reserved. After an ASCII
/// letter, a local name may contain anything but NUL, ASCII whitespace, `/`
/// and `>`.
/// Flags of a declarative shadow root, from its template's attributes.
pub const DECLARATIVE_SHADOW_CLOSED: u32 = 1;
pub const DECLARATIVE_SHADOW_CLONABLE: u32 = 2;
pub const DECLARATIVE_SHADOW_SERIALIZABLE: u32 = 4;
pub const DECLARATIVE_SHADOW_DELEGATES_FOCUS: u32 = 8;
pub const DECLARATIVE_SHADOW_MANUAL_SLOTS: u32 = 16;

/// Whether `attachShadow()` accepts `element` as a host: an HTML element with one of the
/// HTML Standard's names, or a valid custom element name.
pub(crate) fn is_valid_shadow_host(element: &ElementData) -> bool {
    element.namespace == ElementNamespace::Html
        && (matches!(
            &*element.local_name,
            "article"
                | "aside"
                | "blockquote"
                | "body"
                | "div"
                | "footer"
                | "h1"
                | "h2"
                | "h3"
                | "h4"
                | "h5"
                | "h6"
                | "header"
                | "main"
                | "nav"
                | "p"
                | "section"
                | "span"
        ) || is_valid_custom_element_name(&element.local_name))
}

pub(crate) fn is_valid_custom_element_name(name: &str) -> bool {
    let mut chars = name.chars();
    if !chars.next().is_some_and(|c| c.is_ascii_lowercase()) || !name.contains('-') {
        return false;
    }
    if !chars.all(|c| {
        !c.is_ascii_uppercase()
            && !matches!(c, '\0' | '\t' | '\n' | '\u{C}' | '\r' | ' ' | '/' | '>')
    }) {
        return false;
    }
    !matches!(
        name,
        "annotation-xml"
            | "color-profile"
            | "font-face"
            | "font-face-src"
            | "font-face-uri"
            | "font-face-format"
            | "font-face-name"
            | "missing-glyph"
    )
}

/// The attributes `layout` reads directly rather than through computed styles: replaced
/// and form-control sizes and their text (`layout/replaced.rs`: a select's `multiple`, and
/// options' and optgroups' `label`, which `note_attribute_changed` checks), placeholders, editing hosts, table cell
/// spans and `<col>` and `<colgroup>` spans (`layout/build.rs`), slot assignment, which shapes the flat tree, and `hidden` and
/// `dir`, which layout also reads outside styles. Keep it in step with those reads.
fn layout_reads_attribute(name: &str) -> bool {
    matches!(
        name,
        "width"
            | "height"
            | "viewBox"
            | "cols"
            | "rows"
            | "size"
            | "type"
            | "value"
            | "colspan"
            | "rowspan"
            | "span"
            | "slot"
            | "name"
            | "hidden"
            | "dir"
            | "multiple"
            | "placeholder"
            | "contenteditable"
    )
}
