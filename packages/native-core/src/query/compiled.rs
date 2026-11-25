use super::{parse_selector_list, ParsedSelector, SelectorError};

const INDEX_BITS: u32 = 20;
const INDEX_MASK: u64 = (1 << INDEX_BITS) - 1;

/// A numeric handle for a compiled selector: `generation << 20 | slot`.
///
/// Generations start at 1 and change when a slot is released, so a released or
/// reused handle never names another selector; a slot whose generations run out
/// is retired rather than reused. The largest handle is below 2^52,
/// so handles round-trip through JavaScript numbers.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct SelectorHandle(u64);

impl SelectorHandle {
    pub fn from_raw(raw: u64) -> Self {
        Self(raw)
    }

    pub fn to_raw(self) -> u64 {
        self.0
    }

    fn new(generation: u32, index: usize) -> Self {
        Self((u64::from(generation) << INDEX_BITS) | index as u64)
    }

    fn generation(self) -> u64 {
        self.0 >> INDEX_BITS
    }

    fn index(self) -> usize {
        (self.0 & INDEX_MASK) as usize
    }
}

#[derive(Debug)]
struct SelectorSlot {
    generation: u32,
    selector: Option<ParsedSelector>,
}

/// Compiled selectors addressed by [`SelectorHandle`]. Looking a selector up
/// borrows it without allocating; compiling and releasing may allocate.
#[derive(Debug, Default)]
pub struct SelectorRegistry {
    slots: Vec<SelectorSlot>,
    free: Vec<usize>,
    /// Slots released at the last generation, never handed out again.
    retired: usize,
}

impl SelectorRegistry {
    pub const fn new() -> Self {
        Self {
            slots: Vec::new(),
            free: Vec::new(),
            retired: 0,
        }
    }

    /// Parses `selector` and stores it, reporting the same errors as a query.
    pub fn compile(&mut self, selector: &str) -> Result<SelectorHandle, SelectorError> {
        let parsed = parse_selector_list(selector)?;
        if let Some(index) = self.free.pop() {
            let slot = &mut self.slots[index];
            slot.selector = Some(parsed);
            return Ok(SelectorHandle::new(slot.generation, index));
        }
        let index = self.slots.len();
        if index as u64 > INDEX_MASK {
            return Err(SelectorError::TooManyCompiledSelectors);
        }
        self.slots.push(SelectorSlot {
            generation: 1,
            selector: Some(parsed),
        });
        Ok(SelectorHandle::new(1, index))
    }

    pub fn get(&self, handle: SelectorHandle) -> Option<&ParsedSelector> {
        self.slots
            .get(handle.index())
            .filter(|slot| u64::from(slot.generation) == handle.generation())
            .and_then(|slot| slot.selector.as_ref())
    }

    /// Frees the selector. Returns false for a handle that is already released or unknown.
    pub fn release(&mut self, handle: SelectorHandle) -> bool {
        if self.get(handle).is_none() {
            return false;
        }
        let index = handle.index();
        let slot = &mut self.slots[index];
        slot.selector = None;
        if let Some(generation) = slot.generation.checked_add(1) {
            slot.generation = generation;
            self.free.push(index);
        } else {
            self.retired += 1;
        }
        true
    }

    /// The number of selectors currently compiled.
    pub fn len(&self) -> usize {
        self.slots.len() - self.free.len() - self.retired
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn released_handles_are_rejected_after_slot_reuse() {
        let mut registry = SelectorRegistry::new();
        let first = registry.compile("li").unwrap();
        assert!(registry.get(first).is_some());
        assert!(registry.release(first));
        assert!(!registry.release(first));
        assert!(registry.get(first).is_none());

        let second = registry.compile("button").unwrap();
        assert_ne!(first, second);
        assert_eq!(first.index(), second.index());
        assert!(registry.get(first).is_none());
        assert!(registry.get(second).is_some());
        assert_eq!(registry.len(), 1);
    }

    #[test]
    fn slots_are_retired_when_generations_run_out() {
        let mut registry = SelectorRegistry::new();
        let first = registry.compile("li").unwrap();
        registry.slots[first.index()].generation = u32::MAX;
        let last = SelectorHandle::new(u32::MAX, first.index());
        assert!(registry.get(last).is_some());
        assert!(registry.release(last));
        assert!(registry.is_empty());

        let next = registry.compile("button").unwrap();
        assert_ne!(next.index(), first.index());
        assert!(registry.get(first).is_none());
        assert!(registry.get(last).is_none());
        assert_eq!(registry.len(), 1);
    }

    #[test]
    fn invalid_selectors_are_not_stored() {
        let mut registry = SelectorRegistry::new();
        assert_eq!(registry.compile("  "), Err(SelectorError::Empty));
        assert!(matches!(
            registry.compile("[1"),
            Err(SelectorError::Unsupported(_))
        ));
        assert!(registry.is_empty());
        assert!(registry.get(SelectorHandle::from_raw(0)).is_none());
    }
}
