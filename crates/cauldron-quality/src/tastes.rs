//! Taste rules, contrast/focus judgement, side-stripe bans, SEO summary, and quality report types.

use cauldron_catalogue::{
    BUTTON_CONTRAST, FOCUS_CONTRAST, LARGE_TEXT_CONTRAST, TEXT_CONTRAST, contrast_ratio,
    parse_colour, round1,
};
use serde::{Deserialize, Serialize};

/// Whether a quality finding passed, failed, could not run, or is a design opinion.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FindingStatus {
    /// Measured check passed.
    Pass,
    /// Measured check failed.
    Fail,
    /// Check could not run cleanly.
    Unknown,
    /// Subjective design opinion (never a measurement).
    Info,
}

/// Separation between measured results, execution failures, and opinions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FindingKind {
    /// Objective measured pass or fail.
    Measured,
    /// Execution failure or missing precondition.
    Failure,
    /// Subjective design guidance.
    Opinion,
}

/// Whether a finding covers the whole site or only recent agent changes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FindingScope {
    /// Whole-site diagnostic.
    Site,
    /// Agent-change-only judgement.
    Change,
}

/// A single item in a [`QualityReport`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    /// Stable finding ID (e.g. `"contrast-/-1280"`, `"taste-side-stripes-/-1280"`).
    pub id: String,
    /// Short human-readable label.
    pub label: String,
    /// Pass/fail/unknown/info status.
    pub status: FindingStatus,
    /// Measured, failure, or opinion.
    pub kind: FindingKind,
    /// Detailed explanation.
    pub detail: String,
    /// Optional page route (e.g. `"/"`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
    /// Optional viewport width in CSS pixels.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    /// Optional scope (`site` or `change`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scope: Option<FindingScope>,
}

/// Key-value performance or page telemetry measurement.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MeasuredMetric {
    /// Metric name (e.g. `"Load"`, `"Scripts"`, `"HTML size"`).
    pub label: String,
    /// Formatted value string.
    pub value: String,
}

/// Full quality report returned to the UI and agent runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityReport {
    /// Whether `astro build` succeeded.
    pub built: bool,
    /// ISO-8601 timestamp when the report ran.
    pub built_at: String,
    /// All structured findings.
    pub findings: Vec<Finding>,
    /// Performance/size telemetry.
    pub measured: Vec<MeasuredMetric>,
    /// Tail of the build output log.
    pub build_log: String,
}

/// Canonical design-taste rule injected into agent guidance.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct TasteRule {
    /// Rule identifier.
    pub id: &'static str,
    /// Short rule title.
    pub title: &'static str,
    /// Plain-English rule text.
    pub rule: &'static str,
}

/// The 15 canonical taste rules (including the permanent side-stripe & busy-chip bans).
pub const TASTE_RULES: &[TasteRule] = &[
    TasteRule {
        id: "no-side-stripes",
        title: "No coloured side stripes on cards",
        rule: "Never put a 2px+ solid coloured left or right accent bar on cards, callouts, or blocks.",
    },
    TasteRule {
        id: "no-busy-chips",
        title: "No busy chips or unnecessary button clutter",
        rule: "Avoid pill/tag bloat, decorative status chips, or redundant buttons; every control must earn its place.",
    },
    TasteRule {
        id: "no-nested-cards",
        title: "No cards inside cards",
        rule: "Never nest a bordered or shadowed panel inside another bordered or shadowed panel.",
    },
    TasteRule {
        id: "use-direction-tokens",
        title: "Use design direction tokens",
        rule: "Keep colours, spacing, radii, and type sizes on var(--cauldron-*) tokens rather than hard-coded hex/px values.",
    },
    TasteRule {
        id: "no-default-fonts",
        title: "No unchosen system/default fonts",
        rule: "Use the active design direction's display and body font families instead of unchosen Inter, Roboto, Arial, or system-ui.",
    },
    TasteRule {
        id: "no-pure-black",
        title: "No raw pure black unless named",
        rule: "Use the direction's ink token rather than raw #000000 unless the direction explicitly names #000000.",
    },
    TasteRule {
        id: "no-saas-gradients",
        title: "No tired blue-purple gradients",
        rule: "Avoid generic blue-to-purple hero/button gradients unless the chosen direction specifies those hues.",
    },
    TasteRule {
        id: "no-generic-saas-accents",
        title: "No generic SaaS blue/indigo accents",
        rule: "Do not introduce #2563eb, #3b82f6, #7c3aed, #6366f1, or #4f46e5 unless present in the direction palette.",
    },
    TasteRule {
        id: "contrast-text-and-buttons",
        title: "Readable text and button contrast",
        rule: "Hold normal text and all buttons to at least 4.5:1 contrast, and large text (>=24px or >=18.66px bold) to at least 3:1.",
    },
    TasteRule {
        id: "clear-heading-hierarchy",
        title: "Clear heading hierarchy",
        rule: "Use one H1 per page, avoid skipped heading levels, and keep heading sizes strictly stepping down above body copy.",
    },
    TasteRule {
        id: "keyboard-and-focus",
        title: "Keyboard reachability and 3:1 focus rings",
        rule: "Every interactive control must be reachable by Tab with a visible >=3:1 focus indicator.",
    },
    TasteRule {
        id: "hover-and-disabled-states",
        title: "Distinct hover and disabled states",
        rule: "Interactive controls must visually respond to hover and disabled states.",
    },
    TasteRule {
        id: "respect-reduced-motion",
        title: "Respect prefers-reduced-motion",
        rule: "Animations and transitions must collapse cleanly when prefers-reduced-motion: reduce is active.",
    },
    TasteRule {
        id: "no-emoji-icons",
        title: "No emoji as interface icons",
        rule: "Use clean SVG icons instead of pictographic emoji inside buttons, nav items, or UI labels.",
    },
    TasteRule {
        id: "no-truncated-labels",
        title: "No truncated navigation or button labels",
        rule: "Keep navigation links and button labels readable without horizontal overflow or ellipsis clipping.",
    },
];

/// Formats [`TASTE_RULES`] as concise plain text for agent prompts.
pub fn taste_rules_text() -> String {
    TASTE_RULES
        .iter()
        .map(|r| format!("- {}: {}", r.title, r.rule))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Sampled text node for WCAG contrast evaluation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContrastNode {
    /// Human-readable selector or element location.
    pub where_desc: String,
    /// Computed CSS foreground color.
    pub color: String,
    /// Computed CSS background color.
    pub background: String,
    /// Computed font size in CSS px.
    pub font_size: f64,
    /// Computed numeric font weight.
    pub font_weight: u32,
}

/// Sampled button node for 4.5:1 contrast evaluation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButtonNode {
    /// Human-readable selector or element location.
    pub where_desc: String,
    /// Button accessible name or label.
    pub name: String,
    /// Computed foreground color.
    pub color: String,
    /// Computed background color.
    pub background: String,
}

/// Contrast failure item.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ContrastFailure {
    /// Element description.
    pub where_desc: String,
    /// Measured contrast ratio rounded to 1 decimal.
    pub ratio: f64,
    /// Required minimum contrast ratio.
    pub required: f64,
}

/// Summary of a text or button contrast sweep.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ContrastSummary {
    /// Total nodes evaluated.
    pub checked: usize,
    /// Failing nodes.
    pub failures: Vec<ContrastFailure>,
    /// Lowest measured contrast ratio across checked nodes (`21.0` if empty).
    pub lowest: f64,
}

/// Returns WCAG required text contrast (`3.0` for large text, `4.5` otherwise).
pub fn text_contrast_required(font_size: f64, font_weight: u32) -> f64 {
    if font_size >= 24.0 || (font_weight >= 700 && font_size >= 18.66) {
        LARGE_TEXT_CONTRAST
    } else {
        TEXT_CONTRAST
    }
}

/// Evaluates text contrast across sampled nodes.
pub fn summarise_text_contrast(nodes: &[ContrastNode]) -> ContrastSummary {
    let mut failures = Vec::new();
    let mut lowest = 21.0_f64;

    for node in nodes {
        if parse_colour(&node.color).is_none() || parse_colour(&node.background).is_none() {
            continue;
        }
        let ratio = round1(contrast_ratio(&node.color, &node.background));
        let required = text_contrast_required(node.font_size, node.font_weight);
        if ratio < lowest {
            lowest = ratio;
        }
        if ratio < required {
            failures.push(ContrastFailure {
                where_desc: node.where_desc.clone(),
                ratio,
                required,
            });
        }
    }

    ContrastSummary {
        checked: nodes.len(),
        failures,
        lowest,
    }
}

/// Evaluates button contrast against the strict `4.5:1` threshold regardless of font size.
pub fn summarise_button_contrast(nodes: &[ButtonNode]) -> ContrastSummary {
    let mut failures = Vec::new();
    let mut lowest = 21.0_f64;

    for node in nodes {
        if parse_colour(&node.color).is_none() || parse_colour(&node.background).is_none() {
            continue;
        }
        let ratio = round1(contrast_ratio(&node.color, &node.background));
        if ratio < lowest {
            lowest = ratio;
        }
        if ratio < BUTTON_CONTRAST {
            failures.push(ContrastFailure {
                where_desc: if node.name.is_empty() {
                    node.where_desc.clone()
                } else {
                    format!("{} ({})", node.where_desc, node.name)
                },
                ratio,
                required: BUTTON_CONTRAST,
            });
        }
    }

    ContrastSummary {
        checked: nodes.len(),
        failures,
        lowest,
    }
}

/// Sampled focus state for keyboard focus-ring evaluation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusSample {
    /// Element description.
    pub where_desc: String,
    /// Computed `outline-style`.
    pub outline_style: String,
    /// Computed `outline-width` in px.
    pub outline_width: f64,
    /// Computed `outline-color`.
    pub outline_color: String,
    /// Computed `outline-offset` in px.
    pub outline_offset: f64,
    /// Computed `box-shadow`.
    pub box_shadow: String,
    /// Focused `background-color`.
    pub background: String,
    /// Parent `background-color`.
    pub parent_background: String,
    /// Resting (unfocused) `background-color`.
    pub before_background: String,
}

/// Result status for a keyboard focus indicator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FocusState {
    /// No visible focus indicator found.
    Missing,
    /// Visible indicator present, but contrast `< 3.0:1`.
    LowContrast,
    /// Visible indicator meeting `>= 3.0:1`.
    Ok,
}

/// Judgement returned by [`judge_focus`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FocusVerdict {
    /// Missing, low-contrast, or ok.
    pub state: FocusState,
    /// Measured contrast ratio rounded to 1 decimal.
    pub ratio: f64,
    /// Which visual cue was evaluated (`"outline"`, `"box-shadow"`, `"background"`).
    pub indicator: Option<String>,
}

/// Evaluates whether a focused control has a visible `>= 3:1` indicator.
pub fn judge_focus(sample: &FocusSample) -> FocusVerdict {
    let has_parent = parse_colour(&sample.parent_background).is_some();
    let has_own = parse_colour(&sample.background).is_some();

    if sample.outline_style != "none"
        && sample.outline_width >= 1.0
        && let Some(outline_col) = parse_colour(&sample.outline_color)
        && outline_col.a >= 0.5
    {
        let ratio = match (sample.outline_offset > 0.0, has_own, has_parent) {
            (true, _, true) | (false, false, true) => {
                contrast_ratio(&sample.outline_color, &sample.parent_background)
            }
            (false, true, true) => contrast_ratio(&sample.outline_color, &sample.background).min(
                contrast_ratio(&sample.outline_color, &sample.parent_background),
            ),
            (_, true, false) => contrast_ratio(&sample.outline_color, &sample.background),
            _ => 0.0,
        };
        let rounded = round1(ratio);
        return FocusVerdict {
            state: if rounded >= FOCUS_CONTRAST {
                FocusState::Ok
            } else {
                FocusState::LowContrast
            },
            ratio: rounded,
            indicator: Some("outline".to_string()),
        };
    }

    if sample.box_shadow != "none"
        && !sample.box_shadow.trim().is_empty()
        && let Some((shadow_str, shadow_col)) = extract_first_colour(&sample.box_shadow)
        && shadow_col.a >= 0.5
    {
        let target_bg = if has_parent {
            Some(sample.parent_background.as_str())
        } else if has_own {
            Some(sample.background.as_str())
        } else {
            None
        };
        if let Some(bg) = target_bg {
            let rounded = round1(contrast_ratio(&shadow_str, bg));
            return FocusVerdict {
                state: if rounded >= FOCUS_CONTRAST {
                    FocusState::Ok
                } else {
                    FocusState::LowContrast
                },
                ratio: rounded,
                indicator: Some("box-shadow".to_string()),
            };
        }
    }

    if sample.background != sample.before_background
        && has_own
        && parse_colour(&sample.before_background).is_some()
    {
        let rounded = round1(contrast_ratio(
            &sample.background,
            &sample.before_background,
        ));
        return FocusVerdict {
            state: if rounded >= FOCUS_CONTRAST {
                FocusState::Ok
            } else {
                FocusState::LowContrast
            },
            ratio: rounded,
            indicator: Some("background".to_string()),
        };
    }

    FocusVerdict {
        state: FocusState::Missing,
        ratio: 0.0,
        indicator: None,
    }
}

fn extract_first_colour(value: &str) -> Option<(String, cauldron_catalogue::Rgba)> {
    for token in value.split_whitespace() {
        let trimmed = token.trim_end_matches(',');
        if let Some(col) = parse_colour(trimmed) {
            return Some((trimmed.to_string(), col));
        }
    }
    if let Some(start) = value.find("rgb")
        && let Some(end) = value[start..].find(')')
    {
        let slice = &value[start..=start + end];
        return parse_colour(slice).map(|col| (slice.to_string(), col));
    }
    None
}

/// Geometry and border inputs used to detect banned solid side accent stripes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoxBorderSample {
    /// Rendered element width in CSS px.
    pub width: f64,
    /// Rendered element height in CSS px.
    pub height: f64,
    /// Border widths (`top`, `right`, `bottom`, `left`).
    pub border_top_width: f64,
    /// Right border width.
    pub border_right_width: f64,
    /// Bottom border width.
    pub border_bottom_width: f64,
    /// Left border width.
    pub border_left_width: f64,
    /// Left border style (e.g. `"solid"`).
    pub border_left_style: String,
    /// Right border style.
    pub border_right_style: String,
    /// Left border color.
    pub border_left_color: String,
    /// Right border color.
    pub border_right_color: String,
    /// Computed `box-shadow`.
    pub box_shadow: String,
}

fn is_solid_bar_style(style: &str) -> bool {
    matches!(
        style.to_ascii_lowercase().as_str(),
        "solid" | "double" | "groove" | "ridge" | "inset" | "outset"
    )
}

/// Returns `true` if a box displays a banned 2px+ solid left/right accent stripe
/// via border or inset box-shadow.
pub fn has_side_stripe(sample: &BoxBorderSample) -> bool {
    let check_side = |w: f64, opp: f64, style: &str, color: &str| -> bool {
        if w < 2.0 || !is_solid_bar_style(style) {
            return false;
        }
        let visible = parse_colour(color).is_some_and(|c| c.a > 0.0);
        if !visible {
            return false;
        }
        w > opp
            && w > sample.border_top_width
            && w > sample.border_bottom_width
            && sample.width >= (w * 4.0).max(16.0)
            && sample.height >= 16.0
    };

    if check_side(
        sample.border_left_width,
        sample.border_right_width,
        &sample.border_left_style,
        &sample.border_left_color,
    ) || check_side(
        sample.border_right_width,
        sample.border_left_width,
        &sample.border_right_style,
        &sample.border_right_color,
    ) {
        return true;
    }

    let lower = sample.box_shadow.to_ascii_lowercase();
    if lower.contains("inset") {
        let px_vals: Vec<f64> = lower
            .split_whitespace()
            .filter_map(|tok| tok.strip_suffix("px").and_then(|n| n.parse::<f64>().ok()))
            .collect();
        if px_vals.len() >= 3 {
            let x = px_vals[0].abs();
            let y = px_vals[1];
            let blur = px_vals[2];
            let spread = px_vals.get(3).copied().unwrap_or(0.0);
            if x >= 2.0
                && y == 0.0
                && blur == 0.0
                && spread <= 0.0
                && sample.width >= (x * 4.0).max(16.0)
                && sample.height >= 16.0
            {
                return true;
            }
        }
    }

    false
}

/// Returns `true` if a UI label contains pictographic emoji (ignoring plain Unicode arrows `U+2190..=U+21FF`).
pub fn uses_emoji_as_icon(text: &str) -> bool {
    text.chars().any(|ch| {
        let cp = ch as u32;
        if (0x2190..=0x21FF).contains(&cp) {
            return false;
        }
        (0x1F300..=0x1FAFF).contains(&cp)
            || (0x2600..=0x27BF).contains(&cp)
            || (0x1F1E6..=0x1F1FF).contains(&cp)
    })
}

/// Measured `<head>` SEO metadata for one built page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeoMeasuredPage {
    /// Route (e.g. `"/"`).
    pub page: String,
    /// `<title>` content.
    pub title: String,
    /// `<meta name="description">` content.
    pub description: String,
    /// `og:image` content.
    pub og_image: String,
    /// `og:image:alt` content.
    pub og_image_alt: String,
}

/// Produces site-wide `seo-title`, `seo-description`, and `seo-share-image-alt` findings.
pub fn summarise_seo_checks(pages: &[SeoMeasuredPage]) -> Vec<Finding> {
    let missing_title: Vec<&str> = pages
        .iter()
        .filter(|p| p.title.trim().is_empty())
        .map(|p| p.page.as_str())
        .collect();
    let bad_desc: Vec<&str> = pages
        .iter()
        .filter(|p| {
            let len = p.description.trim().chars().count();
            len == 0 || len > 160
        })
        .map(|p| p.page.as_str())
        .collect();
    let missing_og_alt: Vec<&str> = pages
        .iter()
        .filter(|p| !p.og_image.trim().is_empty() && p.og_image_alt.trim().is_empty())
        .map(|p| p.page.as_str())
        .collect();

    vec![
        Finding {
            id: "seo-title".to_string(),
            label: "Page titles".to_string(),
            status: if missing_title.is_empty() {
                FindingStatus::Pass
            } else {
                FindingStatus::Fail
            },
            kind: FindingKind::Measured,
            detail: if missing_title.is_empty() {
                format!("All {} built pages have a <title>.", pages.len())
            } else {
                format!("Missing <title> on: {}", missing_title.join(", "))
            },
            page: None,
            width: None,
            scope: Some(FindingScope::Site),
        },
        Finding {
            id: "seo-description".to_string(),
            label: "Meta descriptions".to_string(),
            status: if bad_desc.is_empty() {
                FindingStatus::Pass
            } else {
                FindingStatus::Fail
            },
            kind: FindingKind::Measured,
            detail: if bad_desc.is_empty() {
                format!(
                    "All {} pages have 1–160 character descriptions.",
                    pages.len()
                )
            } else {
                format!(
                    "Missing or >160 char description on: {}",
                    bad_desc.join(", ")
                )
            },
            page: None,
            width: None,
            scope: Some(FindingScope::Site),
        },
        Finding {
            id: "seo-share-image-alt".to_string(),
            label: "Share image alt text".to_string(),
            status: if missing_og_alt.is_empty() {
                FindingStatus::Pass
            } else {
                FindingStatus::Fail
            },
            kind: FindingKind::Measured,
            detail: if missing_og_alt.is_empty() {
                "Every page with a share image provides og:image:alt.".to_string()
            } else {
                format!("Missing og:image:alt on: {}", missing_og_alt.join(", "))
            },
            page: None,
            width: None,
            scope: Some(FindingScope::Site),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_side_stripe_ban_on_border_and_inset_shadow() {
        let striped = BoxBorderSample {
            width: 320.0,
            height: 120.0,
            border_top_width: 0.0,
            border_right_width: 0.0,
            border_bottom_width: 0.0,
            border_left_width: 4.0,
            border_left_style: "solid".to_string(),
            border_right_style: "none".to_string(),
            border_left_color: "#5b3cc4".to_string(),
            border_right_color: "transparent".to_string(),
            box_shadow: "none".to_string(),
        };
        assert!(has_side_stripe(&striped));

        let clean = BoxBorderSample {
            border_left_width: 1.0,
            border_right_width: 1.0,
            border_top_width: 1.0,
            border_bottom_width: 1.0,
            ..striped
        };
        assert!(!has_side_stripe(&clean));
    }

    #[test]
    fn distinguishes_emoji_icons_from_unicode_arrows() {
        assert!(uses_emoji_as_icon("🚀 Launch"));
        assert!(!uses_emoji_as_icon("Learn more →"));
    }

    #[test]
    fn judges_focus_rings_and_contrast_thresholds() {
        let ok = judge_focus(&FocusSample {
            where_desc: "button.cta".to_string(),
            outline_style: "solid".to_string(),
            outline_width: 2.0,
            outline_color: "#5b3cc4".to_string(),
            outline_offset: 2.0,
            box_shadow: "none".to_string(),
            background: "#111111".to_string(),
            parent_background: "#ffffff".to_string(),
            before_background: "#111111".to_string(),
        });
        assert_eq!(ok.state, FocusState::Ok);
        assert!(ok.ratio >= FOCUS_CONTRAST);
    }
}
