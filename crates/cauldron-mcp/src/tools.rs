//! MCP tool catalogue and strict parameter translation into `cauldron_edit::ActionRequest`.

use std::collections::BTreeMap;

use cauldron_edit::{ActionRequest, Location};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// JSON Schema definition of a single MCP tool returned by `tools/list`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolDefinition {
    /// Tool identifier (e.g. `"edit_element_text"`).
    pub name: String,
    /// Human-readable description shown to agents.
    pub description: String,
    /// JSON Schema for tool arguments.
    pub input_schema: Value,
}

/// Short summary entry shown in the brief and UI action catalogue.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActionCatalogueEntry {
    /// Action / tool name.
    pub name: String,
    /// One-line explanation.
    pub what: String,
}

fn target_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "file": { "type": "string", "description": "File, relative to the site root." },
            "line": { "type": "number" },
            "column": { "type": "number" },
            "name": { "type": "string", "description": "Element tag name, e.g. h1." }
        },
        "required": ["file", "line", "column", "name"]
    })
}

/// Returns all 12 MCP tool definitions exposed for `site_name`.
#[allow(clippy::too_many_lines)]
pub fn tools_for(site_name: &str) -> Vec<ToolDefinition> {
    let target = target_schema();
    vec![
        ToolDefinition {
            name: "list_pages".to_string(),
            description: format!("List the pages in {site_name} with their routes and source files."),
            input_schema: json!({
                "type": "object",
                "properties": {},
                "required": []
            }),
        },
        ToolDefinition {
            name: "read_page_outline".to_string(),
            description: "Read the heading outline and file hash of a page.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "page": { "type": "string", "description": "Page route, e.g. / or /about." }
                },
                "required": ["page"]
            }),
        },
        ToolDefinition {
            name: "run_quality".to_string(),
            description: "Build the site and run Cauldron's contrast, taste, and SEO checks.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "pages": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "Optional routes to check (defaults to [\"/\"])."
                    }
                },
                "required": []
            }),
        },
        ToolDefinition {
            name: "read_selection".to_string(),
            description: "Read the currently selected element in Cauldron's live preview, including its baseHash.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {},
                "required": []
            }),
        },
        ToolDefinition {
            name: "read_design".to_string(),
            description: "Read the site's active design direction, tokens.css, and DESIGN.md rules.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {},
                "required": []
            }),
        },
        ToolDefinition {
            name: "edit_element_text".to_string(),
            description: "Replace the text inside a plain text element using its baseHash.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "target": target,
                    "value": { "type": "string" },
                    "baseHash": { "type": "string" }
                },
                "required": ["target", "value", "baseHash"]
            }),
        },
        ToolDefinition {
            name: "edit_element_attribute".to_string(),
            description: "Set or remove an HTML attribute on a target element using its baseHash.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "target": target,
                    "attribute": { "type": "string" },
                    "value": { "type": "string" },
                    "baseHash": { "type": "string" }
                },
                "required": ["target", "attribute", "value", "baseHash"]
            }),
        },
        ToolDefinition {
            name: "edit_element_style".to_string(),
            description: "Update inline CSS properties on a target element using its baseHash.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "target": target,
                    "properties": {
                        "type": "object",
                        "additionalProperties": { "type": "string" }
                    },
                    "baseHash": { "type": "string" }
                },
                "required": ["target", "properties", "baseHash"]
            }),
        },
        ToolDefinition {
            name: "edit_css_rule".to_string(),
            description: "Update a CSS declaration inside a .css file or Astro <style> block.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "file": { "type": "string" },
                    "selector": { "type": "string" },
                    "property": { "type": "string" },
                    "value": { "type": "string" },
                    "baseHash": { "type": "string" }
                },
                "required": ["file", "selector", "property", "value", "baseHash"]
            }),
        },
        ToolDefinition {
            name: "create_page".to_string(),
            description: "Create a new Astro page under src/pages/.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "page": { "type": "string" },
                    "title": { "type": "string" }
                },
                "required": ["page", "title"]
            }),
        },
        ToolDefinition {
            name: "read_source".to_string(),
            description: "Read a gated source file under src/pages, src/layouts, src/components, or src/styles with its SHA-256 hash.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "file": { "type": "string" }
                },
                "required": ["file"]
            }),
        },
        ToolDefinition {
            name: "write_source".to_string(),
            description: "Create (baseHash: null) or hash-checked overwrite a gated source file under src/.".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "file": { "type": "string" },
                    "content": { "type": "string" },
                    "baseHash": { "type": ["string", "null"] }
                },
                "required": ["file", "content", "baseHash"]
            }),
        },
    ]
}

/// Returns concise `{ name, what }` catalogue summaries for agent prompts and UI.
pub fn action_catalogue() -> Vec<ActionCatalogueEntry> {
    tools_for("this site")
        .into_iter()
        .map(|tool| ActionCatalogueEntry {
            name: tool.name,
            what: tool.description,
        })
        .collect()
}

fn parse_location(args: &Value) -> Result<Location, String> {
    let target = args
        .get("target")
        .ok_or_else(|| "Missing `target` object.".to_string())?;
    let file = target
        .get("file")
        .and_then(Value::as_str)
        .ok_or_else(|| "Missing `target.file`.".to_string())?
        .to_string();
    let line = target
        .get("line")
        .and_then(Value::as_u64)
        .and_then(|v| usize::try_from(v).ok())
        .ok_or_else(|| "Missing `target.line`.".to_string())?;
    let column = target
        .get("column")
        .and_then(Value::as_u64)
        .and_then(|v| usize::try_from(v).ok())
        .ok_or_else(|| "Missing `target.column`.".to_string())?;
    let name = target
        .get("name")
        .and_then(Value::as_str)
        .ok_or_else(|| "Missing `target.name`.".to_string())?
        .to_string();
    Ok(Location {
        file,
        line,
        column,
        name,
    })
}

fn req_str(args: &Value, key: &str) -> Result<String, String> {
    args.get(key)
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .ok_or_else(|| format!("Missing required string `{key}`."))
}

/// Translates an MCP action tool call (`name` + `args`) into a [`cauldron_edit::ActionRequest`].
/// Returns `Ok(None)` if `name` is not one of the 9 `ActionRequest`-backed tools.
///
/// # Errors
/// Returns an error string if required arguments for a known tool are missing or invalid.
pub fn to_action_request(name: &str, args: &Value) -> Result<Option<ActionRequest>, String> {
    match name {
        "list_pages" => Ok(Some(ActionRequest::ListPages)),
        "read_page_outline" => Ok(Some(ActionRequest::ReadPageOutline {
            page: req_str(args, "page")?,
        })),
        "edit_element_text" => Ok(Some(ActionRequest::EditElementText {
            target: parse_location(args)?,
            value: req_str(args, "value")?,
            base_hash: req_str(args, "baseHash")?,
        })),
        "edit_element_attribute" => {
            let value = args.get("value").and_then(|v| {
                if v.is_null() {
                    None
                } else if let Some(s) = v.as_str() {
                    Some(s.to_string())
                } else {
                    Some(v.to_string())
                }
            });
            Ok(Some(ActionRequest::EditElementAttribute {
                target: parse_location(args)?,
                name: req_str(args, "attribute")?,
                value,
                base_hash: req_str(args, "baseHash")?,
            }))
        }
        "edit_element_style" => {
            let mut properties = BTreeMap::new();
            let props = args
                .get("properties")
                .and_then(Value::as_object)
                .ok_or_else(|| "Missing required object `properties`.".to_string())?;
            for (k, v) in props {
                if let Some(s) = v.as_str() {
                    properties.insert(k.clone(), s.to_string());
                }
            }
            Ok(Some(ActionRequest::EditElementStyle {
                target: parse_location(args)?,
                properties,
                base_hash: req_str(args, "baseHash")?,
            }))
        }
        "edit_css_rule" => Ok(Some(ActionRequest::EditCssRule {
            file: req_str(args, "file")?,
            selector: req_str(args, "selector")?,
            property: req_str(args, "property")?,
            value: req_str(args, "value")?,
            base_hash: req_str(args, "baseHash")?,
        })),
        "create_page" => Ok(Some(ActionRequest::CreatePage {
            page: req_str(args, "page")?,
            title: req_str(args, "title")?,
        })),
        "read_source" => Ok(Some(ActionRequest::ReadSource {
            file: req_str(args, "file")?,
        })),
        "write_source" => {
            let base_hash = match args.get("baseHash") {
                None | Some(Value::Null) => None,
                Some(Value::String(s)) => Some(s.clone()),
                Some(_) => return Err("`baseHash` must be a string or null.".to_string()),
            };
            Ok(Some(ActionRequest::WriteSource {
                file: req_str(args, "file")?,
                content: req_str(args, "content")?,
                base_hash,
            }))
        }
        _ => Ok(None),
    }
}
