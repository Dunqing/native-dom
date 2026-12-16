/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

//! Specified @page at-rule properties and named-page style properties

use crate::derives::*;
use crate::parser::{Parse, ParserContext};
use crate::values::generics::size::Size2D;
use crate::values::specified::length::NonNegativeLength;
use crate::values::{CustomIdent, generics};
use cssparser::{Parser, match_ignore_ascii_case};
use std::fmt::{self, Write};
use style_traits::{CssWriter, ParseError, ToCss};

pub use generics::page::PageOrientation;
pub use generics::page::PageSizeOrientation;
pub use generics::page::PaperSize;
/// Specified value of the @page size descriptor
pub type PageSize = generics::page::PageSize<PageDimensions>;

/// native-dom: the `<length>{1,2}` of `size` and whether it was written with two
/// lengths. Chromium 158 keeps `size: 10px 10px` as written in style rules, where
/// `Size2D` folds it to `10px`; see docs/design/stylo-servo-gaps.md.
#[derive(Clone, Debug, MallocSizeOf, PartialEq, SpecifiedValueInfo, ToShmem)]
pub struct PageDimensions {
    /// The width and height; one length gives both.
    pub size: Size2D<NonNegativeLength>,
    /// Whether the value had two lengths.
    pub two: bool,
}

impl ToCss for PageDimensions {
    fn to_css<W: Write>(&self, dest: &mut CssWriter<W>) -> fmt::Result {
        if !self.two || !crate::is_chromium() {
            return self.size.to_css(dest);
        }
        self.size.width.to_css(dest)?;
        dest.write_char(' ')?;
        self.size.height.to_css(dest)
    }
}

impl Parse for PageSize {
    fn parse(context: &ParserContext, input: &mut Parser) -> Result<Self, ParseError> {
        // Try to parse as <page-size> [ <orientation> ]
        if let Ok(paper_size) = input.try_parse(PaperSize::parse) {
            let orientation = input
                .try_parse(PageSizeOrientation::parse)
                .unwrap_or(PageSizeOrientation::Portrait);
            return Ok(PageSize::PaperSize(paper_size, orientation));
        }
        // Try to parse as <orientation> [ <page-size> ]
        if let Ok(orientation) = input.try_parse(PageSizeOrientation::parse) {
            if let Ok(paper_size) = input.try_parse(PaperSize::parse) {
                return Ok(PageSize::PaperSize(paper_size, orientation));
            }
            return Ok(PageSize::Orientation(orientation));
        }
        // Try to parse dimensions
        if let Ok(width) = input.try_parse(|i| NonNegativeLength::parse(context, i)) {
            let height = input.try_parse(|i| NonNegativeLength::parse(context, i)).ok();
            let two = height.is_some();
            let height = height.unwrap_or_else(|| width.clone());
            return Ok(PageSize::Size(PageDimensions {
                size: Size2D::new(width, height),
                two,
            }));
        }
        // auto value
        input.expect_ident_matching("auto")?;
        Ok(PageSize::Auto)
    }
}

/// Page name value.
///
/// https://drafts.csswg.org/css-page-3/#using-named-pages
#[derive(
    Clone,
    Debug,
    MallocSizeOf,
    PartialEq,
    SpecifiedValueInfo,
    ToCss,
    ToComputedValue,
    ToResolvedValue,
    ToShmem,
    ToTyped,
)]
#[repr(C, u8)]
pub enum PageName {
    /// `auto` value.
    Auto,
    /// Page name value
    PageName(CustomIdent),
}

impl Parse for PageName {
    fn parse(_context: &ParserContext, input: &mut Parser) -> Result<Self, ParseError> {
        let ident = input.expect_ident()?;
        Ok(match_ignore_ascii_case! { ident,
            "auto" => PageName::auto(),
            _ => PageName::PageName(CustomIdent::from_ident(ident, &[])?),
        })
    }
}

impl PageName {
    /// `auto` value.
    #[inline]
    pub fn auto() -> Self {
        PageName::Auto
    }

    /// Whether this is the `auto` value.
    #[inline]
    pub fn is_auto(&self) -> bool {
        matches!(*self, PageName::Auto)
    }
}
