use compact_str::CompactString;
use html5ever::LocalName;
use std::num::NonZeroU32;
use thin_vec::ThinVec;

/// The atom for `name` ASCII-lowercased, without building a lowercase copy on the heap
/// for names up to 64 bytes.
pub(crate) fn lowercase_atom(name: &str) -> LocalName {
    if name.bytes().any(|b| b.is_ascii_uppercase()) {
        let mut buffer = [0u8; 64];
        if let Some(prefix) = buffer.get_mut(..name.len()) {
            prefix.copy_from_slice(name.as_bytes());
            prefix.make_ascii_lowercase();
            // Lowercasing ASCII bytes keeps the string valid UTF-8.
            return LocalName::from(std::str::from_utf8(prefix).unwrap());
        }
        return LocalName::from(name.to_ascii_lowercase());
    }
    LocalName::from(name)
}

/// `name` ASCII-lowercased, reusing the atom when it already is lowercase.
pub(crate) fn lowercase_local_name(name: LocalName) -> LocalName {
    if name.bytes().any(|b| b.is_ascii_uppercase()) {
        lowercase_atom(&name)
    } else {
        name
    }
}

/// A node's slot and the slot's generation. Eight bytes, and `Option<NodeId>` too: the
/// slot is stored as `index + 1`, so zero is the `None` niche. Slots are `u32`-indexed,
/// which caps a document at about four billion nodes.
#[derive(Clone, Copy, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
pub struct NodeId {
    /// The slot index plus one.
    slot: NonZeroU32,
    generation: u32,
}

impl NodeId {
    pub(crate) fn new(index: usize, generation: u32) -> Self {
        let slot = u32::try_from(index)
            .ok()
            .and_then(|index| NonZeroU32::new(index.wrapping_add(1)))
            .expect("node slot index out of range");
        Self { slot, generation }
    }

    pub fn index(self) -> usize {
        (self.slot.get() - 1) as usize
    }

    pub fn generation(self) -> u32 {
        self.generation
    }

    /// The number JavaScript sees for this id: a small integer (a Smi) that V8 keeps
    /// unboxed, so returning one allocates nothing and wrapper tables key on it cheaply.
    /// The low [`JS_INDEX_BITS`] bits are `index + 1` and the bits above them
    /// `generation - 1`, so a node at generation 1 is `index + 1` and the value stays below
    /// 2^31 up to [`MAX_SMI_GENERATION`]. Zero stays unused. Slots past the Smi range keep
    /// `generation * 2^32 + index`, which is never below 2^32.
    pub fn to_js_number(self) -> u64 {
        let slot = u64::from(self.slot.get());
        if slot < JS_INDEX_LIMIT && (1..=MAX_SMI_GENERATION).contains(&self.generation) {
            (u64::from(self.generation - 1) << JS_INDEX_BITS) | slot
        } else {
            (u64::from(self.generation) << 32) | self.index() as u64
        }
    }

    /// The id for a number from [`NodeId::to_js_number`]. Numbers it never returns decode
    /// to an id no slot matches.
    pub fn from_js_number(value: u64) -> Self {
        if value == 0 || (1 << 31..1 << 32).contains(&value) {
            Self::new(0, 0)
        } else if value < 1 << 31 {
            let slot = (value & (JS_INDEX_LIMIT - 1)) as u32;
            match NonZeroU32::new(slot) {
                Some(slot) => Self {
                    slot,
                    generation: (value >> JS_INDEX_BITS) as u32 + 1,
                },
                None => Self::new(0, 0),
            }
        } else if (value & 0xffff_ffff) == u64::from(u32::MAX) {
            // Slot index u32::MAX is never handed out.
            Self::new(0, 0)
        } else {
            Self::new((value & 0xffff_ffff) as usize, (value >> 32) as u32)
        }
    }

    /// Whether JavaScript sees this id as a Smi, the form the link mirror can hold.
    pub(crate) fn is_small(self) -> bool {
        u64::from(self.slot.get()) < JS_INDEX_LIMIT
            && (1..=MAX_SMI_GENERATION).contains(&self.generation)
    }
}

/// Bits of a JavaScript node id that hold `index + 1` (see [`NodeId::to_js_number`]).
pub(crate) const JS_INDEX_BITS: u32 = 24;
const JS_INDEX_LIMIT: u64 = 1 << JS_INDEX_BITS;
/// The last generation a slot inside the Smi range reaches. A freed slot at this generation
/// is retired instead of reused, so its ids never repeat.
pub(crate) const MAX_SMI_GENERATION: u32 = 128;
/// Slots below this index have Smi ids.
pub(crate) const SMALL_SLOTS: usize = (JS_INDEX_LIMIT - 1) as usize;

/// An attribute: its qualified name as an atom, shared by every element that has it
/// (`class`, `aria-*`, a component's `data-v-*`), and its value inline up to 24 bytes.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Attribute {
    pub name: LocalName,
    pub value: CompactString,
}

/// An element's attributes in order. One pointer wide: an element without attributes
/// allocates nothing, and one with attributes has a single block holding the length and
/// the entries.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct AttributeList {
    entries: ThinVec<Attribute>,
}

/// The heap bytes `value` holds: none while it is inline (up to 24 bytes).
pub(crate) fn string_heap_bytes(value: &CompactString) -> usize {
    if value.is_heap_allocated() {
        value.capacity()
    } else {
        0
    }
}

impl AttributeList {
    /// The heap bytes the values hold (`string_heap_bytes`).
    pub(crate) fn string_heap_bytes(&self) -> usize {
        self.entries
            .iter()
            .map(|attribute| string_heap_bytes(&attribute.value))
            .sum()
    }

    pub(crate) fn new() -> Self {
        Self::default()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    #[cfg(test)]
    pub(crate) fn capacity(&self) -> usize {
        self.entries.capacity()
    }

    /// Makes room for exactly `additional` more attributes. A parsed element's
    /// attribute count is known up front.
    pub(crate) fn reserve_exact(&mut self, additional: usize) {
        self.entries.reserve_exact(additional);
    }

    fn position(&self, name: &str) -> Option<usize> {
        self.entries
            .iter()
            .position(|attribute| &*attribute.name == name)
    }

    pub(crate) fn insert(
        &mut self,
        name: LocalName,
        value: CompactString,
    ) -> Option<CompactString> {
        if let Some(attribute) = self
            .entries
            .iter_mut()
            .find(|attribute| attribute.name == name)
        {
            return Some(std::mem::replace(&mut attribute.value, value));
        }
        // ThinVec grows an empty list to four entries (144 B). Most elements script gives
        // attributes have one or two, so the first takes exactly one (48 B) and later
        // ones double from there.
        if self.entries.capacity() == 0 {
            self.entries.reserve_exact(1);
        }
        self.entries.push(Attribute { name, value });
        None
    }

    pub(crate) fn get(&self, name: impl AsRef<str>) -> Option<&str> {
        self.position(name.as_ref())
            .map(|index| self.entries[index].value.as_str())
    }

    pub(crate) fn get_mut(&mut self, name: &str) -> Option<&mut CompactString> {
        self.position(name)
            .map(|index| &mut self.entries[index].value)
    }

    pub(crate) fn remove(&mut self, name: impl AsRef<str>) -> Option<CompactString> {
        let index = self.position(name.as_ref())?;
        Some(self.entries.remove(index).value)
    }

    /// Moves `name` after every other attribute, keeping their order.
    pub(crate) fn move_to_end(&mut self, name: &str) {
        if let Some(index) = self.position(name) {
            if index + 1 < self.entries.len() {
                let attribute = self.entries.remove(index);
                self.entries.push(attribute);
            }
        }
    }

    pub(crate) fn keys(&self) -> impl Iterator<Item = &str> {
        self.entries.iter().map(|attribute| &*attribute.name)
    }

    pub(crate) fn len(&self) -> usize {
        self.entries.len()
    }

    pub(crate) fn iter(&self) -> impl Iterator<Item = (&str, &str)> {
        self.entries
            .iter()
            .map(|attribute| (&*attribute.name, attribute.value.as_str()))
    }

    /// The attributes with their name atoms, for Stylo.
    pub(crate) fn entries(&self) -> &[Attribute] {
        &self.entries
    }
}

/// The namespace of an element. HTML serialization treats raw-text and void
/// elements specially only in the HTML namespace.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum ElementNamespace {
    #[default]
    Html,
    Svg,
    MathMl,
    /// No namespace, or any namespace other than HTML, SVG, and MathML.
    Other,
}

impl ElementNamespace {
    pub const HTML_URI: &'static str = "http://www.w3.org/1999/xhtml";
    pub const SVG_URI: &'static str = "http://www.w3.org/2000/svg";
    pub const MATHML_URI: &'static str = "http://www.w3.org/1998/Math/MathML";

    /// The code the runtime reads: 0 HTML, 1 SVG, 2 MathML, 3 another namespace or none.
    pub(crate) fn code(self) -> u32 {
        match self {
            Self::Html => 0,
            Self::Svg => 1,
            Self::MathMl => 2,
            Self::Other => 3,
        }
    }

    pub fn from_uri(uri: Option<&str>) -> Self {
        match uri {
            Some(Self::HTML_URI) => Self::Html,
            Some(Self::SVG_URI) => Self::Svg,
            Some(Self::MATHML_URI) => Self::MathMl,
            _ => Self::Other,
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ElementData {
    /// The ASCII-lowercase local name, interned: HTML, SVG, and MathML names are static
    /// atoms (no allocation), and Stylo matches on the same atom.
    pub local_name: LocalName,
    pub namespace: ElementNamespace,
    pub attributes: AttributeList,
    pub template_content: Option<NodeId>,
}

impl ElementData {
    pub(crate) fn new(local_name: &str) -> Self {
        Self::with_atom(lowercase_atom(local_name))
    }

    /// An element named `local_name`, which must already be ASCII-lowercase.
    pub(crate) fn with_atom(local_name: LocalName) -> Self {
        debug_assert!(!local_name.bytes().any(|b| b.is_ascii_uppercase()));
        Self {
            local_name,
            namespace: ElementNamespace::Html,
            attributes: AttributeList::new(),
            template_content: None,
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DocumentTypeData {
    pub name: String,
    pub public_id: String,
    pub system_id: String,
}

impl DocumentTypeData {
    pub(crate) fn new(
        name: impl Into<String>,
        public_id: impl Into<String>,
        system_id: impl Into<String>,
    ) -> Self {
        Self {
            name: name.into(),
            public_id: public_id.into(),
            system_id: system_id.into(),
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum NodeKind {
    Document,
    /// Boxed: doctypes are rare, and inline they would size every node record.
    DocumentType(Box<DocumentTypeData>),
    DocumentFragment,
    Element(ElementData),
    /// Character data inline up to 24 bytes, as most text nodes in a component tree are.
    Text(CompactString),
    Comment(CompactString),
}

impl NodeKind {
    /// The heap bytes the node's text, comment or attribute values hold.
    pub(crate) fn string_heap_bytes(&self) -> usize {
        match self {
            Self::Text(data) | Self::Comment(data) => string_heap_bytes(data),
            Self::Element(element) => element.attributes.string_heap_bytes(),
            Self::Document | Self::DocumentType(_) | Self::DocumentFragment => 0,
        }
    }

    pub(crate) fn node_type(&self) -> i32 {
        match self {
            Self::Element(_) => 1,
            Self::Text(_) => 3,
            Self::Comment(_) => 8,
            Self::Document => 9,
            Self::DocumentType(_) => 10,
            Self::DocumentFragment => 11,
        }
    }

    /// The node name as a borrowed string and whether it is to be ASCII-uppercased, so a
    /// caller can build it without allocating.
    pub(crate) fn node_name_parts(&self) -> (&str, bool) {
        match self {
            Self::Document => ("#document", false),
            Self::DocumentType(doctype) => (&doctype.name, false),
            Self::DocumentFragment => ("#document-fragment", false),
            Self::Element(element) => (&element.local_name, true),
            Self::Text(_) => ("#text", false),
            Self::Comment(_) => ("#comment", false),
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NodeData {
    pub parent: Option<NodeId>,
    pub first_child: Option<NodeId>,
    pub last_child: Option<NodeId>,
    pub previous_sibling: Option<NodeId>,
    pub next_sibling: Option<NodeId>,
    pub kind: NodeKind,
}

impl NodeData {
    pub(crate) fn new(kind: NodeKind) -> Self {
        Self {
            parent: None,
            first_child: None,
            last_child: None,
            previous_sibling: None,
            next_sibling: None,
            kind,
        }
    }
}
