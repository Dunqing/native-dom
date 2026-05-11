#[derive(Clone, Copy, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
pub struct NodeId {
    index: usize,
    generation: u32,
}

impl NodeId {
    pub(crate) fn new(index: usize, generation: u32) -> Self {
        Self { index, generation }
    }

    pub fn from_parts(index: usize, generation: u32) -> Self {
        Self { index, generation }
    }

    pub fn index(self) -> usize {
        self.index
    }

    pub fn generation(self) -> u32 {
        self.generation
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Attribute {
    pub name: String,
    pub value: String,
}

#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct AttributeList {
    entries: Vec<Attribute>,
}

impl AttributeList {
    pub(crate) fn new() -> Self {
        Self::default()
    }

    pub(crate) fn insert(&mut self, name: String, value: String) -> Option<String> {
        if let Some(attribute) = self
            .entries
            .iter_mut()
            .find(|attribute| attribute.name == name)
        {
            return Some(std::mem::replace(&mut attribute.value, value));
        }
        self.entries.push(Attribute { name, value });
        None
    }

    pub(crate) fn get(&self, name: impl AsRef<str>) -> Option<&String> {
        let name = name.as_ref();
        self.entries
            .iter()
            .find(|attribute| attribute.name == name)
            .map(|attribute| &attribute.value)
    }

    pub(crate) fn contains_key(&self, name: impl AsRef<str>) -> bool {
        self.get(name).is_some()
    }

    pub(crate) fn remove(&mut self, name: impl AsRef<str>) -> Option<String> {
        let name = name.as_ref();
        let index = self
            .entries
            .iter()
            .position(|attribute| attribute.name == name)?;
        Some(self.entries.remove(index).value)
    }

    pub(crate) fn keys(&self) -> impl Iterator<Item = &String> {
        self.entries.iter().map(|attribute| &attribute.name)
    }

    pub(crate) fn iter(&self) -> impl Iterator<Item = (&str, &str)> {
        self.entries
            .iter()
            .map(|attribute| (attribute.name.as_str(), attribute.value.as_str()))
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ElementData {
    pub local_name: String,
    pub tag_name: String,
    pub attributes: AttributeList,
    pub template_content: Option<NodeId>,
}

impl ElementData {
    pub(crate) fn new(local_name: impl Into<String>) -> Self {
        let local_name = local_name.into().to_ascii_lowercase();
        Self {
            tag_name: local_name.to_ascii_uppercase(),
            local_name,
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
    DocumentType(DocumentTypeData),
    DocumentFragment,
    Element(ElementData),
    Text(String),
    Comment(String),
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
