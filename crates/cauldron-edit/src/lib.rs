//! AST-backed CSS (`lightningcss`) and span-accurate Astro/HTML editing engine
//! for Cauldron: element editing, responsive stylesheets, page sections, SEO,
//! content collections, and the unified checked `actions` boundary.

pub mod actions;
pub mod content;
pub mod css;
pub mod error;
pub mod html;
pub mod sections;
pub mod seo;

pub use actions::{
    ActionClash, ActionRequest, ActionResult, ActionWriteRecord, MAX_SOURCE_BYTES,
    is_read_only_action, run_action, source_at, validate_page_slug,
};
pub use content::{
    ContentCollection, ContentEntry, ContentEntryRef, ContentField, ContentFieldType,
    compute_schema_hash, is_iso_date, list_collections, read_entry, save_entry_fields,
};
pub use css::{
    ParsedResponsiveCss, RESPONSIVE_END, RESPONSIVE_START, ResponsiveBreakpoint, ResponsiveRuleSet,
    edit_css_rule_in_text, format_css_ast, is_safe_responsive_value, is_valid_css_property,
    is_valid_responsive_id, normalize_css_property, parse_responsive_css, serialize_responsive_css,
    validate_css, wire_responsive_import,
};
pub use error::EditError;
pub use html::{
    Attribute, EditOperation, EditResult, ElementSnapshot, Location, NamedAttr, Tag, apply_edit,
    find_closing_tag, find_expression_block_end, find_tag, frontmatter_end, is_valid_attr_name,
    is_valid_tag_name, line_col_to_offset, offset_to_line_col, parse_tag, snapshot_element,
    split_style_declarations,
};
pub use sections::{
    PageSection, SectionSpan, delete_section_in_text, duplicate_section_in_text,
    find_section_blocks, insert_section_in_text, is_valid_anchor_id, reorder_sections_in_text,
    set_section_anchor_in_text,
};
pub use seo::{
    SEO_DESCRIPTION_MAX, SEO_TITLE_MAX, SeoBooleanFieldState, SeoChanges, SeoEntryDetail,
    SeoEntrySummary, SeoFieldsDetail, SeoStorage, SeoStringFieldState, SeoValues,
    evaluate_seo_issues, is_safe_image_ref, list_public_images, list_seo_pages, read_page_seo,
    sanitize_single_line, write_page_head_seo, write_page_seo, write_page_seo_changes,
};
