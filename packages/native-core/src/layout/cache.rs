//! An exact layout cache per box.
//!
//! Taffy's own `Cache` answers a size request from an entry computed for different but
//! compatible inputs, and keeps only the size of measurements, dropping their baselines.
//! Its answers then depend on which requests came first, which is fine within one layout
//! pass but not for entries carried over to the next one ([`super::reuse`]): an incremental
//! layout would differ from a full one. This cache answers only a request whose inputs are
//! bit for bit those of a stored one, with the whole output it stored, so a box's result is
//! a function of its inputs and its subtree alone, whichever requests came first.

use taffy::{AvailableSpace, LayoutInput, LayoutOutput, RunMode};

/// Measurements per box, as in Taffy's cache.
const MEASUREMENTS: usize = 8;

#[derive(Default)]
pub(crate) struct ExactCache {
    /// The last full layout: the one the layouts of the box's descendants come from, so a
    /// box answers only the last full layout request from the cache.
    layout: Option<(LayoutInput, LayoutOutput)>,
    measurements: Vec<(LayoutInput, LayoutOutput)>,
    /// The measurement the next store replaces once the cache is full.
    next: usize,
}

impl ExactCache {
    pub(crate) fn get(&self, input: &LayoutInput) -> Option<LayoutOutput> {
        match input.run_mode {
            RunMode::PerformLayout => self.layout.as_ref(),
            RunMode::ComputeSize => self
                .measurements
                .iter()
                .find(|(key, _)| same_input(key, input)),
            RunMode::PerformHiddenLayout => None,
        }
        .filter(|(key, _)| same_input(key, input))
        .map(|(_, output)| output.clone())
    }

    /// The inputs of the last full layout.
    pub(crate) fn layout_input(&self) -> Option<LayoutInput> {
        self.layout.as_ref().map(|(input, _)| *input)
    }

    /// The size of the last full layout's output.
    pub(crate) fn layout_size(&self) -> Option<taffy::Size<f32>> {
        self.layout.as_ref().map(|(_, output)| output.size)
    }

    pub(crate) fn store(&mut self, input: &LayoutInput, output: LayoutOutput) {
        match input.run_mode {
            RunMode::PerformLayout => self.layout = Some((*input, output)),
            RunMode::ComputeSize => {
                if let Some(entry) = self
                    .measurements
                    .iter_mut()
                    .find(|(key, _)| same_input(key, input))
                {
                    entry.1 = output;
                } else if self.measurements.len() < MEASUREMENTS {
                    // Most boxes are measured once or twice: grow by one entry up to two,
                    // where a first push would reserve four (576 B), then double.
                    if self.measurements.len() < 2 {
                        self.measurements.reserve_exact(1);
                    }
                    self.measurements.push((*input, output));
                } else {
                    self.measurements[self.next] = (*input, output);
                    self.next = (self.next + 1) % MEASUREMENTS;
                }
            }
            RunMode::PerformHiddenLayout => {}
        }
    }

    /// The stored measurements and the room reserved for them.
    #[cfg(test)]
    pub(crate) fn measurement_room(&self) -> (usize, usize) {
        (self.measurements.len(), self.measurements.capacity())
    }

    /// Renumbers the boxes the stored outputs name as out-of-flow candidates, which bubble
    /// up from the box's subtree: `map` gives each one's index in the new box tree.
    pub(crate) fn renumber_candidates(&mut self, map: impl Fn(u32) -> u32) {
        let outputs = self
            .layout
            .iter_mut()
            .chain(self.measurements.iter_mut())
            .map(|(_, output)| output);
        for output in outputs {
            for candidate in output.oof_candidates.as_mut_slice() {
                let index = map(u64::from(candidate.node) as u32);
                candidate.node = taffy::NodeId::from(index as usize);
            }
        }
    }

    /// Drops the last full layout, keeping the measurements.
    pub(crate) fn clear_layout(&mut self) {
        self.layout = None;
    }

    pub(crate) fn clear(&mut self) {
        self.layout = None;
        self.measurements.clear();
        self.next = 0;
    }
}

fn same_input(a: &LayoutInput, b: &LayoutInput) -> bool {
    let f = |x: Option<f32>, y: Option<f32>| x.map(f32::to_bits) == y.map(f32::to_bits);
    let space = |x: AvailableSpace, y: AvailableSpace| match (x, y) {
        (AvailableSpace::Definite(x), AvailableSpace::Definite(y)) => x.to_bits() == y.to_bits(),
        (x, y) => x == y,
    };
    a.run_mode == b.run_mode
        && a.sizing_mode == b.sizing_mode
        && a.axis == b.axis
        && f(a.known_dimensions.width, b.known_dimensions.width)
        && f(a.known_dimensions.height, b.known_dimensions.height)
        && a.known_dimensions_are_definite == b.known_dimensions_are_definite
        && f(a.parent_size.width, b.parent_size.width)
        && f(a.parent_size.height, b.parent_size.height)
        && space(a.available_space.width, b.available_space.width)
        && space(a.available_space.height, b.available_space.height)
        && a.vertical_margins_are_collapsible == b.vertical_margins_are_collapsible
}
