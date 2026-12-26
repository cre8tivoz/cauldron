//! Agent brief/prompt builder preserving all generated-site standards, MCP tool guidance,
//! Codex tool-discovery instructions, and hard visual bans.

use std::fmt::Write as _;

use cauldron_catalogue::{DesignDirection, GENERATED_SITE_STANDARDS};
use cauldron_mcp::{ActionCatalogueEntry, action_catalogue};
use cauldron_quality::taste_rules_text;

use crate::events::AgentTool;

/// Context inputs for constructing an agent prompt.
#[derive(Debug, Clone)]
pub struct PromptContext<'a> {
    /// User's prompt text.
    pub request: &'a str,
    /// Target agent tool (controls Codex-specific `ALL_TOOLS` guidance).
    pub tool: AgentTool,
    /// Human-readable site name.
    pub site_name: &'a str,
    /// Optional active design direction.
    pub direction: Option<&'a DesignDirection>,
    /// Optional selected element summary (file, line, column, tag, text).
    pub selection_summary: Option<&'a str>,
    /// Optional custom action catalogue (defaults to [`action_catalogue`]).
    pub catalogue: Option<&'a [ActionCatalogueEntry]>,
}

/// Builds the full system+task brief handed to CLI agents and the native `OpenRouter` client.
pub fn build_prompt(ctx: &PromptContext<'_>) -> String {
    let default_cat;
    let cat = if let Some(c) = ctx.catalogue {
        c
    } else {
        default_cat = action_catalogue();
        &default_cat
    };

    let mut out = String::with_capacity(2048);
    let _ = writeln!(
        out,
        "You are editing the Astro website \"{}\" inside Cauldron.",
        ctx.site_name
    );
    out.push_str(
        "Do not open, click or otherwise drive the Cauldron desktop app UI itself — edit only the website files using Cauldron's actions.\n\n",
    );

    out.push_str("## Cauldron connection (MCP server called cauldron)\n");
    out.push_str(
        "You have a local MCP server called cauldron connected for this site. Use these checked actions so every edit joins an undoable run:\n",
    );
    for entry in cat {
        let _ = writeln!(out, "- {}: {}", entry.name, entry.what);
    }
    out.push('\n');

    if ctx.tool == AgentTool::Codex {
        out.push_str(
            "In Codex, your Cauldron actions are listed under tools.mcp__cauldron__* inside ALL_TOOLS. Look there before you conclude the connection is unavailable; only once you have looked and confirmed no cauldron tools exist, say plainly that Cauldron's connection is missing.\n\n",
        );
    } else {
        out.push_str(
            "If the actions are not offered to you, say plainly that Cauldron's connection is missing rather than guessing.\n\n",
        );
    }

    if let Some(dir) = ctx.direction {
        let _ = writeln!(out, "## Active design direction: {}", dir.name);
        let _ = writeln!(out, "Character: {}", dir.character);
        let _ = writeln!(out, "Watch out for: {}\n", dir.watch);
    }

    out.push_str("## Taste rules\n");
    out.push_str(&taste_rules_text());
    out.push_str("\n\n");

    out.push_str(GENERATED_SITE_STANDARDS);
    out.push_str(
        "\n- Interactive controls must have at least a 44px touch target, clear focus states, Escape to close overlays, and wait for document.fonts.ready before layout measurements.\n",
    );
    out.push_str(
        "- Elements must not collide at any viewport width; every toolbar or navigation control must earn its place as a contextual option (zero side stripes on cards, zero busy chip bloat).\n\n",
    );

    if let Some(sel) = ctx.selection_summary {
        let _ = writeln!(out, "## Currently selected element\n{sel}\n");
    }

    let _ = writeln!(out, "## Request\n{}", ctx.request.trim());
    out
}
