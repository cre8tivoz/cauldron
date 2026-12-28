//! Rebuilt portable Astro 7.4.7 starter sites (Penta Artist and Sunday Table Cafe
//! first, followed by Good Trade, The Desk, and Minimal).
//!
//! Every starter adapts cleanly to **all 10 design directions** through `--cauldron-*`
//! tokens, enforces zero solid card side stripes and zero busy pill/chip clutter, and
//! pairs expressive CSS motion with self-contained vanilla `<script>` interactivity
//! (with `prefers-reduced-motion` and no-JS fallbacks).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::directions::{DesignDirection, find_direction, tokens_css};

/// Tested Astro version pinned in scaffolded `package.json` files.
pub const ASTRO_VERSION_TESTED: &str = "7.4.7";

/// Metadata describing one starter template shown in Cauldron's New Project picker.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StarterTemplate {
    /// Stable starter identifier (`penta`, `sunday-table`, `good-trade`, `the-desk`, `minimal`).
    pub id: String,
    /// Display title.
    pub name: String,
    /// Concise category label.
    pub category: String,
    /// Short description of the site structure.
    pub description: String,
    /// Recommended default design direction display name.
    pub direction: String,
    /// Recommended default design direction ID (users can override with any of the 10 directions).
    pub direction_id: String,
    /// Short badge word retained for backwards-compatible payloads.
    pub badge: String,
    /// Representative hex swatches from the recommended direction.
    pub swatches: Vec<String>,
    /// Font pairing label.
    pub fonts: String,
    /// Route list created by this starter.
    pub pages: Vec<String>,
}

/// Ordered starter templates — Penta (artist) and Sunday Table (cafe) first.
pub fn starter_templates() -> Vec<StarterTemplate> {
    vec![
        StarterTemplate {
            id: "penta".to_string(),
            name: "Penta".to_string(),
            category: "Artist & Visual Practice".to_string(),
            description: "Asymmetric exhibition studio with interactive works ledger, medium filter, and studio inquiry.".to_string(),
            direction: "The Edit".to_string(),
            direction_id: "the-edit".to_string(),
            badge: "Artist".to_string(),
            swatches: vec![
                "#FFFFFF".to_string(),
                "#F7F7F5".to_string(),
                "#101820".to_string(),
                "#4A4AF4".to_string(),
            ],
            fonts: "Playfair Display · Jost".to_string(),
            pages: vec!["/".to_string(), "/work".to_string(), "/about".to_string()],
        },
        StarterTemplate {
            id: "sunday-table".to_string(),
            name: "Sunday Table".to_string(),
            category: "Cafe & Bakery".to_string(),
            description: "Warm neighborhood cafe with live service hours, interactive menu switcher, and table inquiry.".to_string(),
            direction: "Long Lunch".to_string(),
            direction_id: "long-lunch".to_string(),
            badge: "Cafe".to_string(),
            swatches: vec![
                "#FBF7F0".to_string(),
                "#FFFFFF".to_string(),
                "#1C1917".to_string(),
                "#B45309".to_string(),
            ],
            fonts: "Fraunces · Inter".to_string(),
            pages: vec!["/".to_string(), "/menu".to_string(), "/visit".to_string()],
        },
        StarterTemplate {
            id: "good-trade".to_string(),
            name: "Good Trade".to_string(),
            category: "Craft Trades & Joinery".to_string(),
            description: "Direct local tradesperson site with expandable service scopes, job ledger, and quote request.".to_string(),
            direction: "Solid Ground".to_string(),
            direction_id: "solid-ground".to_string(),
            badge: "Trades".to_string(),
            swatches: vec![
                "#F8F7F4".to_string(),
                "#FFFFFF".to_string(),
                "#141413".to_string(),
                "#0F766E".to_string(),
            ],
            fonts: "Plus Jakarta Sans · Inter".to_string(),
            pages: vec![
                "/".to_string(),
                "/services".to_string(),
                "/quote".to_string(),
            ],
        },
        StarterTemplate {
            id: "the-desk".to_string(),
            name: "The Desk".to_string(),
            category: "Independent Publication".to_string(),
            description: "Calm reading room with interactive section filter, expandable excerpts, and newsletter sign-up.".to_string(),
            direction: "Henry From Online".to_string(),
            direction_id: "henry-from-online".to_string(),
            badge: "Editorial".to_string(),
            swatches: vec![
                "#FAFAF8".to_string(),
                "#FFFFFF".to_string(),
                "#171717".to_string(),
                "#1D4ED8".to_string(),
            ],
            fonts: "Newsreader · Inter".to_string(),
            pages: vec!["/".to_string(), "/essays".to_string()],
        },
        StarterTemplate {
            id: "minimal".to_string(),
            name: "Blank Astro Site".to_string(),
            category: "Clean Foundation".to_string(),
            description: "Single minimal Astro page wired to your chosen design direction tokens, ready to build from scratch.".to_string(),
            direction: "Clear Ground".to_string(),
            direction_id: "clear-ground".to_string(),
            badge: "Blank".to_string(),
            swatches: vec![
                "#FFFFFF".to_string(),
                "#F8FAFC".to_string(),
                "#0F172A".to_string(),
                "#2563EB".to_string(),
            ],
            fonts: "Plus Jakarta Sans · Inter".to_string(),
            pages: vec!["/".to_string()],
        },
    ]
}

/// Finds a starter template by ID (case-insensitive, supporting legacy aliases like `blank`).
pub fn find_starter_template(id: &str) -> Option<StarterTemplate> {
    let lower = id.trim().to_ascii_lowercase();
    let norm = match lower.as_str() {
        "blank" => "minimal",
        "penta-studio" => "penta",
        other => other,
    };
    starter_templates().into_iter().find(|t| t.id == norm)
}

/// Resolves the design direction for a starter creation request:
/// - If `requested_direction_id` matches any of the 10 directions, uses it.
/// - Otherwise falls back to the starter's recommended `direction_id`, then `clear-ground`.
pub fn resolve_starter_direction(
    template_id: &str,
    requested_direction_id: Option<&str>,
) -> Option<DesignDirection> {
    if let Some(req) = requested_direction_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        && let Ok(Some(dir)) = find_direction(req)
    {
        return Some(dir);
    }
    let default_id = find_starter_template(template_id)
        .map_or_else(|| "clear-ground".to_string(), |t| t.direction_id);
    find_direction(&default_id)
        .ok()
        .flatten()
        .or_else(|| find_direction("clear-ground").ok().flatten())
}

fn escape_html(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('{', "&#123;")
        .replace('}', "&#125;")
}

/// Formats an Astro component string prop safely. Astro passes quoted component
/// attributes verbatim without decoding HTML entities, so values must not be
/// HTML-escaped; when a value contains `"`, `<`, `>`, or newlines, emit a JSON
/// string expression (`name={"..."}`) matching `cauldron_edit::seo`.
fn format_astro_prop_attr(attr: &str, value: &str) -> String {
    if value.contains(['"', '<', '>', '\r', '\n']) {
        let json = serde_json::to_string(value).unwrap_or_else(|_| "\"\"".to_string());
        format!("{attr}={{{json}}}")
    } else {
        format!("{attr}=\"{value}\"")
    }
}

fn escape_js_string(raw: &str) -> String {
    serde_json::to_string(raw).unwrap_or_else(|_| "\"\"".to_string())
}

struct BaseLayoutSpec<'a> {
    site_name: &'a str,
    nav_links: &'a [(&'a str, &'a str)],
    cta: Option<(&'a str, &'a str)>,
    footer_note: &'a str,
}

#[allow(clippy::too_many_lines)]
fn render_starter_base(spec: &BaseLayoutSpec<'_>) -> String {
    let nav_items: String = spec
        .nav_links
        .iter()
        .map(|(href, label)| {
            format!(
                "          <a href=\"{href}\" aria-current={{currentPath === '{href}' ? 'page' : undefined}}>{label}</a>"
            )
        })
        .collect::<Vec<_>>()
        .join("\n");

    let cta_markup = spec.cta.map_or_else(String::new, |(href, label)| {
        format!("\n          <a class=\"btn btn-primary nav-cta\" href=\"{href}\">{label}</a>")
    });

    let mobile_cta = spec.cta.map_or_else(String::new, |(href, label)| {
        format!("\n            <a href=\"{href}\" class=\"mobile-cta\">{label}</a>")
    });

    let site_escaped = escape_html(spec.site_name);
    let site_json = escape_js_string(spec.site_name);
    let footer_escaped = escape_html(spec.footer_note);

    format!(
        r##"---
import '../../cauldron/tokens.css';

interface Props {{
  title?: string;
  description?: string;
}}

const {{
  title = {site_json},
  description = {site_json},
}} = Astro.props;
const currentPath = Astro.url.pathname.replace(/\/+$/, '') || '/';
---
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{{title}}</title>
    <meta name="description" content={{description}} />
  </head>
  <body>
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="shell header-bar">
        <a class="brand" href="/">{site_escaped}</a>
        <nav class="site-nav" aria-label="Primary">
{nav_items}{cta_markup}
        </nav>
        <details class="mobile-nav">
          <summary class="mobile-nav-toggle" aria-label="Menu">Menu</summary>
          <div class="mobile-nav-panel">
{nav_items}{mobile_cta}
          </div>
        </details>
      </div>
    </header>
    <main id="main" class="shell page-main">
      <slot />
    </main>
    <footer class="site-footer">
      <div class="shell footer-bar">
        <p class="footer-brand">{site_escaped}</p>
        <p class="footer-note">{footer_escaped}</p>
      </div>
    </footer>
    <script>
      (() => {{
        const mobileNav = document.querySelector('details.mobile-nav');
        if (mobileNav) {{
          document.addEventListener('keydown', (event) => {{
            if (event.key === 'Escape' && mobileNav.hasAttribute('open')) {{
              mobileNav.removeAttribute('open');
              const summary = mobileNav.querySelector('summary');
              if (summary instanceof HTMLElement) summary.focus();
            }}
          }});
          document.addEventListener('click', (event) => {{
            if (
              mobileNav.hasAttribute('open') &&
              event.target instanceof Node &&
              !mobileNav.contains(event.target)
            ) {{
              mobileNav.removeAttribute('open');
            }}
          }});
        }}

        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const targets = Array.from(document.querySelectorAll('[data-reveal]'));
        if (!reduced && 'IntersectionObserver' in window && targets.length > 0) {{
          const io = new IntersectionObserver(
            (entries) => {{
              for (const entry of entries) {{
                if (entry.isIntersecting) {{
                  entry.target.classList.add('is-visible');
                  io.unobserve(entry.target);
                }}
              }}
            }},
            {{ rootMargin: '0px 0px -8% 0px', threshold: 0.08 }}
          );
          for (const el of targets) {{
            el.classList.add('reveal-ready');
            io.observe(el);
          }}
        }}
      }})();
    </script>
  </body>
</html>
<style is:global>
  *,
  *::before,
  *::after {{
    box-sizing: border-box;
  }}

  [hidden] {{
    display: none !important;
  }}

  html {{
    background: var(--cauldron-c-bg);
    color: var(--cauldron-c-ink);
    font-family: var(--cauldron-font-body);
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }}

  body {{
    margin: 0;
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--cauldron-c-bg);
    color: var(--cauldron-c-ink);
  }}

  img {{
    display: block;
    max-width: 100%;
    height: auto;
  }}

  a {{
    color: inherit;
    text-decoration-thickness: 1px;
    text-underline-offset: 0.22em;
    transition: color 180ms ease, opacity 180ms ease, border-color 180ms ease;
  }}

  :focus-visible {{
    outline: 2px solid var(--cauldron-c-primary);
    outline-offset: 3px;
  }}

  button:disabled,
  input:disabled,
  textarea:disabled {{
    opacity: 0.52;
    cursor: not-allowed;
  }}

  .skip-link {{
    position: absolute;
    left: -9999px;
    top: 12px;
    z-index: 50;
    padding: var(--cauldron-space-3) var(--cauldron-space-5);
    background: var(--cauldron-c-primary);
    color: var(--cauldron-c-on-primary);
    border-radius: var(--cauldron-radius-control);
    text-decoration: none;
    font-weight: 600;
  }}

  .skip-link:focus {{
    left: 16px;
  }}

  .shell {{
    width: min(1120px, calc(100% - 40px));
    margin-inline: auto;
  }}

  .site-header {{
    position: sticky;
    top: 0;
    z-index: 20;
    background: color-mix(in srgb, var(--cauldron-c-bg) 92%, transparent);
    backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--cauldron-c-line);
  }}

  .header-bar {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--cauldron-space-6);
    min-height: 68px;
  }}

  .brand {{
    font-family: var(--cauldron-font-display);
    font-size: var(--cauldron-size-4);
    font-weight: 700;
    letter-spacing: -0.02em;
    text-decoration: none;
  }}

  .site-nav {{
    display: flex;
    align-items: center;
    gap: var(--cauldron-space-6);
    font-size: var(--cauldron-size-2);
  }}

  .site-nav a {{
    text-decoration: none;
    color: var(--cauldron-c-muted);
    padding-block: 6px;
  }}

  .site-nav a:hover,
  .site-nav a[aria-current='page'] {{
    color: var(--cauldron-c-ink);
  }}

  .site-nav a[aria-current='page'] {{
    border-bottom: 1.5px solid var(--cauldron-c-primary);
  }}

  .site-nav a.nav-cta {{
    color: var(--cauldron-c-on-primary);
    border-bottom: none;
  }}

  .mobile-nav {{
    display: none;
    position: relative;
  }}

  .mobile-nav-toggle {{
    list-style: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    min-width: 44px;
    padding: 0 var(--cauldron-space-5);
    border: 1px solid var(--cauldron-c-line);
    border-radius: var(--cauldron-radius-control);
    font-size: var(--cauldron-size-2);
    font-weight: 600;
    cursor: pointer;
    user-select: none;
  }}

  .mobile-nav-toggle::-webkit-details-marker {{
    display: none;
  }}

  .mobile-nav-panel {{
    position: absolute;
    right: 0;
    top: calc(100% + 8px);
    min-width: 210px;
    padding: var(--cauldron-space-4);
    display: flex;
    flex-direction: column;
    gap: var(--cauldron-space-2);
    background: var(--cauldron-c-surface);
    border: 1px solid var(--cauldron-c-line);
    border-radius: var(--cauldron-radius-card);
    box-shadow: 0 12px 32px color-mix(in srgb, var(--cauldron-c-ink) 12%, transparent);
  }}

  .mobile-nav-panel a {{
    padding: var(--cauldron-space-3) var(--cauldron-space-4);
    min-height: 44px;
    display: flex;
    align-items: center;
    text-decoration: none;
    border-radius: var(--cauldron-radius-control);
    color: var(--cauldron-c-ink);
  }}

  .mobile-nav-panel a:hover {{
    background: color-mix(in srgb, var(--cauldron-c-ink) 6%, transparent);
  }}

  .mobile-nav-panel a.mobile-cta {{
    margin-top: var(--cauldron-space-2);
    background: var(--cauldron-c-primary);
    color: var(--cauldron-c-on-primary);
    font-weight: 600;
  }}

  .page-main {{
    flex: 1;
    padding-block: clamp(44px, 6vw, 88px) clamp(56px, 8vw, 108px);
  }}

  .eyebrow {{
    margin: 0 0 var(--cauldron-space-4);
    font-size: var(--cauldron-size-1);
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--cauldron-c-muted);
  }}

  h1,
  h2,
  h3 {{
    font-family: var(--cauldron-font-display);
    letter-spacing: -0.025em;
    line-height: 1.1;
    margin: 0;
    color: var(--cauldron-c-ink);
  }}

  h1 {{
    font-size: clamp(var(--cauldron-size-7), 5.2vw, var(--cauldron-size-9));
  }}

  h2 {{
    font-size: clamp(var(--cauldron-size-5), 2.8vw, var(--cauldron-size-7));
  }}

  h3 {{
    font-size: var(--cauldron-size-4);
    line-height: 1.3;
  }}

  .lead {{
    margin: var(--cauldron-space-6) 0 0;
    font-size: var(--cauldron-size-4);
    color: var(--cauldron-c-muted);
    max-width: 58ch;
  }}

  .muted {{
    color: var(--cauldron-c-muted);
  }}

  .btn {{
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--cauldron-space-3);
    min-height: 44px;
    padding: 0 var(--cauldron-space-6);
    border-radius: var(--cauldron-radius-control);
    font: inherit;
    font-size: var(--cauldron-size-2);
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    border: 1px solid transparent;
    transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, background-color 180ms ease, border-color 180ms ease;
  }}

  .btn:hover {{
    transform: translateY(-1px);
  }}

  .btn-primary {{
    background: var(--cauldron-c-primary);
    color: var(--cauldron-c-on-primary);
  }}

  .btn-primary:hover {{
    opacity: 0.92;
  }}

  .btn-secondary {{
    background: transparent;
    color: var(--cauldron-c-ink);
    border-color: var(--cauldron-c-line);
  }}

  .btn-secondary:hover {{
    border-color: var(--cauldron-c-ink);
  }}

  .section {{
    margin-top: clamp(var(--cauldron-space-9), 8vw, var(--cauldron-space-10));
  }}

  .section-head {{
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--cauldron-space-5);
    padding-bottom: var(--cauldron-space-5);
    border-bottom: 1px solid var(--cauldron-c-line);
    margin-bottom: var(--cauldron-space-7);
  }}

  .surface {{
    background: var(--cauldron-c-surface);
    border: 1px solid var(--cauldron-c-line);
    border-radius: var(--cauldron-radius-card);
    padding: clamp(var(--cauldron-space-6), 3vw, var(--cauldron-space-7));
  }}

  .tab-bar {{
    display: flex;
    flex-wrap: wrap;
    gap: var(--cauldron-space-6);
    border-bottom: 1px solid var(--cauldron-c-line);
    margin-bottom: var(--cauldron-space-6);
  }}

  .tab-btn {{
    appearance: none;
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    padding: var(--cauldron-space-3) var(--cauldron-space-1);
    min-height: 44px;
    font: inherit;
    font-size: var(--cauldron-size-2);
    font-weight: 500;
    color: var(--cauldron-c-muted);
    cursor: pointer;
    transition: color 160ms ease, border-color 160ms ease;
  }}

  .tab-btn:hover,
  .tab-btn[aria-pressed='true'] {{
    color: var(--cauldron-c-ink);
  }}

  .tab-btn[aria-pressed='true'] {{
    border-bottom-color: var(--cauldron-c-primary);
    font-weight: 600;
  }}

  .ledger {{
    list-style: none;
    margin: 0;
    padding: 0;
  }}

  .ledger-row {{
    border-bottom: 1px solid var(--cauldron-c-line);
    padding: var(--cauldron-space-5) 0;
    transition: padding-inline-start 200ms cubic-bezier(0.22, 1, 0.36, 1), border-color 200ms ease;
  }}

  .ledger-row:hover {{
    border-bottom-color: var(--cauldron-c-ink);
  }}

  .form-grid {{
    display: grid;
    gap: var(--cauldron-space-5);
    max-width: 560px;
  }}

  .field {{
    display: grid;
    gap: var(--cauldron-space-3);
  }}

  .field label {{
    font-size: var(--cauldron-size-2);
    font-weight: 600;
    color: var(--cauldron-c-ink);
  }}

  .field input,
  .field textarea {{
    width: 100%;
    padding: var(--cauldron-space-4) var(--cauldron-space-5);
    border: 1px solid var(--cauldron-c-line);
    border-radius: var(--cauldron-radius-control);
    background: var(--cauldron-c-bg);
    color: var(--cauldron-c-ink);
    font: inherit;
    transition: border-color 160ms ease;
  }}

  .field input:focus,
  .field textarea:focus {{
    border-color: var(--cauldron-c-primary);
  }}

  .form-feedback {{
    margin: 0;
    padding: var(--cauldron-space-4) var(--cauldron-space-5);
    border: 1px solid var(--cauldron-c-line);
    border-radius: var(--cauldron-radius-control);
    background: var(--cauldron-c-surface);
    font-size: var(--cauldron-size-2);
  }}

  .hero-rise {{
    animation: cauldronRise 560ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }}

  .reveal-ready {{
    opacity: 0;
    transform: translateY(14px);
    transition: opacity 520ms cubic-bezier(0.22, 1, 0.36, 1), transform 520ms cubic-bezier(0.22, 1, 0.36, 1);
  }}

  .reveal-ready.is-visible {{
    opacity: 1;
    transform: translateY(0);
  }}

  @keyframes cauldronRise {{
    from {{
      opacity: 0;
      transform: translateY(16px);
    }}
    to {{
      opacity: 1;
      transform: translateY(0);
    }}
  }}

  .site-footer {{
    border-top: 1px solid var(--cauldron-c-line);
    padding-block: 28px;
    font-size: var(--cauldron-size-2);
    color: var(--cauldron-c-muted);
  }}

  .footer-bar {{
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--cauldron-space-4);
  }}

  .footer-brand {{
    margin: 0;
    font-weight: 600;
    color: var(--cauldron-c-ink);
  }}

  .footer-note {{
    margin: 0;
  }}

  @media (max-width: 760px) {{
    .site-nav {{
      display: none;
    }}

    .mobile-nav {{
      display: block;
    }}
  }}

  @media (prefers-reduced-motion: reduce) {{
    *,
    *::before,
    *::after {{
      animation: none !important;
      transition: none !important;
      scroll-behavior: auto !important;
    }}

    .reveal-ready {{
      opacity: 1;
      transform: none;
    }}
  }}
</style>
"##
    )
}

#[allow(clippy::too_many_lines)]
fn penta_files(name: &str) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    let esc = escape_html(name);
    let home_title = format_astro_prop_attr("title", &format!("{name} — Visual Practice"));
    let home_desc = format_astro_prop_attr(
        "description",
        &format!("Sculptural works, editions, and spatial commissions by {name}."),
    );
    let works_title = format_astro_prop_attr("title", &format!("Works — {name}"));
    let works_desc = format_astro_prop_attr(
        "description",
        &format!("Selected sculptures, linen works, prints, and spatial commissions by {name}."),
    );
    let about_title = format_astro_prop_attr("title", &format!("Practice — {name}"));
    let about_desc = format_astro_prop_attr(
        "description",
        &format!("Studio practice, exhibitions, and commission inquiries for {name}."),
    );
    let base = render_starter_base(&BaseLayoutSpec {
        site_name: name,
        nav_links: &[("/work", "Works"), ("/about", "Practice")],
        cta: None,
        footer_note: "Studio & exhibitions — visits by appointment.",
    });
    files.insert("src/layouts/Base.astro".to_string(), base);

    files.insert(
        "src/pages/index.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {home_title} {home_desc}>
  <section class="exhibition-hero hero-rise">
    <div class="hero-statement">
      <p class="eyebrow">Visual Practice · Editions &amp; Sculpture</p>
      <h1>Quiet forms cast in plaster, timber, and daylight.</h1>
      <p class="lead">
        {esc} works across cast relief, pigment on linen, and site-specific architectural studies.
        Every edition is made in small runs in the studio.
      </p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="/work">Browse works</a>
        <a class="btn btn-secondary" href="/about">Studio &amp; inquiries</a>
      </div>
    </div>
    <aside class="hero-schedule surface" aria-label="Current exhibition">
      <p class="eyebrow">Now Showing</p>
      <h2>Stillness in Two Planes</h2>
      <p class="muted">Gallery North · 14 May – 28 June</p>
      <dl class="schedule-meta">
        <div>
          <dt>Medium</dt>
          <dd>Lime plaster, raw cedar, mineral pigment</dd>
        </div>
        <div>
          <dt>Viewing</dt>
          <dd>Wed – Sat, 11:00 – 18:00</dd>
        </div>
      </dl>
    </aside>
  </section>

  <section class="section" data-reveal>
    <div class="section-head">
      <h2>Selected Works</h2>
      <a href="/work" class="muted">Full catalogue →</a>
    </div>
    <div class="works-stage">
      <ul class="ledger works-index" role="list">
        <li
          class="ledger-row work-trigger is-active"
          tabindex="0"
          data-work-title="Threshold IV"
          data-work-meta="2026 · Cast lime plaster · 120 × 85 cm"
          data-work-note="Shallow architectural relief poured in three consecutive washes to catch low afternoon light."
        >
          <span class="work-num">01</span>
          <span class="work-title">Threshold IV</span>
          <span class="work-medium muted">Sculpture</span>
          <span class="work-year muted">2026</span>
        </li>
        <li
          class="ledger-row work-trigger"
          tabindex="0"
          data-work-title="Study for a Courtyard"
          data-work-meta="2026 · Raw umber on Belgian linen · 90 × 110 cm"
          data-work-note="Unprimed linen stained with dry mineral wash, stretched over charred ash."
        >
          <span class="work-num">02</span>
          <span class="work-title">Study for a Courtyard</span>
          <span class="work-medium muted">Print &amp; Linen</span>
          <span class="work-year muted">2026</span>
        </li>
        <li
          class="ledger-row work-trigger"
          tabindex="0"
          data-work-title="Altar Bench (Edition of 6)"
          data-work-meta="2025 · Quarter-sawn cypress · 180 × 42 cm"
          data-work-note="Carved timber bench commissioned for a private listening room in Melbourne."
        >
          <span class="work-num">03</span>
          <span class="work-title">Altar Bench</span>
          <span class="work-medium muted">Commission</span>
          <span class="work-year muted">2025</span>
        </li>
        <li
          class="ledger-row work-trigger"
          tabindex="0"
          data-work-title="Noon Interval"
          data-work-meta="2025 · Archival pigment print · Edition of 15"
          data-work-note="Monochrome photogram exposed directly through handmade frosted glass."
        >
          <span class="work-num">04</span>
          <span class="work-title">Noon Interval</span>
          <span class="work-medium muted">Print &amp; Linen</span>
          <span class="work-year muted">2025</span>
        </li>
      </ul>
      <div class="work-plate surface" aria-live="polite">
        <p class="eyebrow">Exhibition Plate</p>
        <h3 data-plate-title>Threshold IV</h3>
        <p class="plate-meta muted" data-plate-meta>2026 · Cast lime plaster · 120 × 85 cm</p>
        <p class="plate-note" data-plate-note>
          Shallow architectural relief poured in three consecutive washes to catch low afternoon light.
        </p>
      </div>
    </div>
  </section>

  <section class="section manifesto-band" data-reveal>
    <p class="eyebrow">Approach</p>
    <blockquote class="manifesto-quote">
      Material honesty over ornament. Every joint, surface wash, and shadow line stays visible in the finished work.
    </blockquote>
  </section>

  <script>
    (() => {{
      const rows = Array.from(document.querySelectorAll('.work-trigger'));
      const titleEl = document.querySelector('[data-plate-title]');
      const metaEl = document.querySelector('[data-plate-meta]');
      const noteEl = document.querySelector('[data-plate-note]');
      if (!rows.length || !titleEl || !metaEl || !noteEl) return;

      const selectRow = (row) => {{
        for (const r of rows) r.classList.remove('is-active');
        row.classList.add('is-active');
        titleEl.textContent = row.getAttribute('data-work-title') || '';
        metaEl.textContent = row.getAttribute('data-work-meta') || '';
        noteEl.textContent = row.getAttribute('data-work-note') || '';
      }};

      for (const row of rows) {{
        row.addEventListener('mouseenter', () => selectRow(row));
        row.addEventListener('focus', () => selectRow(row));
        row.addEventListener('click', () => selectRow(row));
      }}
    }})();
  </script>
</Base>
<style>
  .exhibition-hero {{
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(260px, 0.85fr);
    gap: clamp(var(--cauldron-space-7), 4vw, var(--cauldron-space-8));
    align-items: end;
  }}

  .hero-actions {{
    display: flex;
    flex-wrap: wrap;
    gap: var(--cauldron-space-4);
    margin-top: var(--cauldron-space-7);
  }}

  .schedule-meta {{
    margin: var(--cauldron-space-6) 0 0;
    padding-top: var(--cauldron-space-5);
    border-top: 1px solid var(--cauldron-c-line);
    display: grid;
    gap: var(--cauldron-space-4);
  }}

  .schedule-meta dt {{
    font-size: var(--cauldron-size-1);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--cauldron-c-muted);
  }}

  .schedule-meta dd {{
    margin: var(--cauldron-space-2) 0 0;
    font-size: var(--cauldron-size-2);
  }}

  .works-stage {{
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(260px, 0.9fr);
    gap: clamp(var(--cauldron-space-6), 4vw, var(--cauldron-space-8));
    align-items: start;
  }}

  .work-trigger {{
    display: grid;
    grid-template-columns: 40px minmax(0, 1.4fr) minmax(0, 0.9fr) auto;
    gap: var(--cauldron-space-4);
    align-items: baseline;
    cursor: pointer;
  }}

  .work-trigger.is-active .work-title {{
    color: var(--cauldron-c-ink);
    text-decoration: underline;
    text-decoration-color: var(--cauldron-c-primary);
    text-underline-offset: 0.22em;
  }}

  .work-num {{
    font-size: var(--cauldron-size-1);
    color: var(--cauldron-c-muted);
    font-variant-numeric: tabular-nums;
  }}

  .work-title {{
    font-family: var(--cauldron-font-display);
    font-weight: 600;
    font-size: var(--cauldron-size-3);
  }}

  .work-plate {{
    position: sticky;
    top: 92px;
  }}

  .plate-meta {{
    margin: var(--cauldron-space-3) 0 0;
    font-size: var(--cauldron-size-2);
  }}

  .plate-note {{
    margin: var(--cauldron-space-5) 0 0;
  }}

  .manifesto-band {{
    padding-block: clamp(32px, 5vw, 52px);
    border-top: 1px solid var(--cauldron-c-line);
    border-bottom: 1px solid var(--cauldron-c-line);
  }}

  .manifesto-quote {{
    margin: 0;
    font-family: var(--cauldron-font-display);
    font-size: clamp(var(--cauldron-size-5), 2.6vw, var(--cauldron-size-6));
    line-height: 1.28;
    max-width: 34ch;
  }}

  @media (max-width: 820px) {{
    .exhibition-hero,
    .works-stage {{
      grid-template-columns: 1fr;
    }}

    .work-trigger {{
      grid-template-columns: 32px minmax(0, 1fr) auto;
    }}

    .work-medium {{
      display: none;
    }}
  }}
</style>
"#
        ),
    );

    files.insert(
        "src/pages/work.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {works_title} {works_desc}>
  <header class="hero-rise">
    <p class="eyebrow">Archive · 2023 – 2026</p>
    <h1>Works</h1>
    <p class="lead">
      Filter by discipline or open any work for exhibition notes, dimensions, and edition availability.
    </p>
  </header>

  <section class="section" data-reveal>
    <div class="tab-bar" role="group" aria-label="Filter works by medium" data-filter-bar hidden>
      <button type="button" class="tab-btn" data-filter="all" aria-pressed="true">All works</button>
      <button type="button" class="tab-btn" data-filter="sculpture" aria-pressed="false">Sculpture</button>
      <button type="button" class="tab-btn" data-filter="print" aria-pressed="false">Print &amp; Linen</button>
      <button type="button" class="tab-btn" data-filter="commission" aria-pressed="false">Commissions</button>
    </div>

    <ul class="ledger" role="list" data-work-list>
      <li class="ledger-row" data-medium="sculpture">
        <details class="work-detail" open>
          <summary class="work-summary">
            <span class="work-name">Threshold IV</span>
            <span class="muted">Sculpture · 2026</span>
          </summary>
          <p class="detail-body muted">
            Cast lime plaster and crushed limestone, 120 × 85 × 6 cm. Exhibited at Gallery North. Edition of 3.
          </p>
        </details>
      </li>
      <li class="ledger-row" data-medium="print">
        <details class="work-detail">
          <summary class="work-summary">
            <span class="work-name">Study for a Courtyard</span>
            <span class="muted">Print &amp; Linen · 2026</span>
          </summary>
          <p class="detail-body muted">
            Mineral umber wash on unprimed Belgian linen over charred ash stretcher, 90 × 110 cm. Unique work.
          </p>
        </details>
      </li>
      <li class="ledger-row" data-medium="commission">
        <details class="work-detail">
          <summary class="work-summary">
            <span class="work-name">Altar Bench</span>
            <span class="muted">Commission · 2025</span>
          </summary>
          <p class="detail-body muted">
            Quarter-sawn cypress with hand-planed edges, 180 × 42 × 44 cm. Made for a private listening room.
          </p>
        </details>
      </li>
      <li class="ledger-row" data-medium="print">
        <details class="work-detail">
          <summary class="work-summary">
            <span class="work-name">Noon Interval</span>
            <span class="muted">Print &amp; Linen · 2025</span>
          </summary>
          <p class="detail-body muted">
            Archival pigment photogram on 310 gsm cotton rag, 50 × 70 cm. Signed edition of 15.
          </p>
        </details>
      </li>
      <li class="ledger-row" data-medium="sculpture">
        <details class="work-detail">
          <summary class="work-summary">
            <span class="work-name">Vessel Pair II</span>
            <span class="muted">Sculpture · 2024</span>
          </summary>
          <p class="detail-body muted">
            Hand-coiled grogged stoneware fired unglazed in reduction. Private collection, Sydney.
          </p>
        </details>
      </li>
    </ul>
  </section>

  <script>
    (() => {{
      const bar = document.querySelector('[data-filter-bar]');
      const items = Array.from(document.querySelectorAll('[data-work-list] > li'));
      if (!(bar instanceof HTMLElement) || !items.length) return;
      bar.hidden = false;
      const buttons = Array.from(bar.querySelectorAll('[data-filter]'));
      for (const btn of buttons) {{
        btn.addEventListener('click', () => {{
          const target = btn.getAttribute('data-filter') || 'all';
          for (const b of buttons) {{
            b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
          }}
          for (const item of items) {{
            if (!(item instanceof HTMLElement)) continue;
            const med = item.getAttribute('data-medium');
            item.hidden = target !== 'all' && med !== target;
          }}
        }});
      }}
    }})();
  </script>
</Base>
<style>
  .work-summary {{
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--cauldron-space-4);
    cursor: pointer;
    min-height: 36px;
  }}

  .work-summary::-webkit-details-marker {{
    display: none;
  }}

  .work-name {{
    font-family: var(--cauldron-font-display);
    font-size: var(--cauldron-size-4);
    font-weight: 600;
  }}

  .detail-body {{
    margin: var(--cauldron-space-4) 0 var(--cauldron-space-2);
    max-width: 62ch;
  }}
</style>
"#
        ),
    );

    files.insert(
        "src/pages/about.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {about_title} {about_desc}>
  <header class="hero-rise">
    <p class="eyebrow">Practice &amp; Studio</p>
    <h1>Material study, built slowly.</h1>
    <p class="lead">
      {esc} operates between sculptural relief, editioned printmaking, and architectural commissions
      for galleries, homes, and public rooms.
    </p>
  </header>

  <section class="section practice-grid" data-reveal>
    <div>
      <h2>Selected Exhibitions</h2>
      <ul class="ledger" role="list">
        <li class="ledger-row exhibition-row">
          <span>Stillness in Two Planes — Gallery North</span>
          <span class="muted">2026</span>
        </li>
        <li class="ledger-row exhibition-row">
          <span>Dry Pigment &amp; Timber — Studio Annex</span>
          <span class="muted">2025</span>
        </li>
        <li class="ledger-row exhibition-row">
          <span>Surface Studies (Group) — Craft Pavilion</span>
          <span class="muted">2024</span>
        </li>
      </ul>
    </div>

    <div class="surface">
      <h2>Studio Inquiry</h2>
      <p class="muted">
        For viewing appointments, available editions, or site-specific commissions, write directly
        below or email <a href="mailto:studio@example.com">studio@example.com</a>.
      </p>
      <form class="form-grid" action="mailto:studio@example.com" method="post" enctype="text/plain" data-inquiry-form>
        <div class="field">
          <label for="studio-name">Your name</label>
          <input id="studio-name" name="name" type="text" required autocomplete="name" />
        </div>
        <div class="field">
          <label for="studio-email">Email address</label>
          <input id="studio-email" name="email" type="email" required autocomplete="email" />
        </div>
        <div class="field">
          <label for="studio-note">Project or work of interest</label>
          <textarea id="studio-note" name="note" rows="4" required></textarea>
        </div>
        <div>
          <button type="submit" class="btn btn-primary">Send inquiry</button>
        </div>
        <p class="form-feedback" data-inquiry-status aria-live="polite" hidden></p>
      </form>
    </div>
  </section>

  <script>
    (() => {{
      const form = document.querySelector('[data-inquiry-form]');
      const status = document.querySelector('[data-inquiry-status]');
      if (!(form instanceof HTMLFormElement) || !(status instanceof HTMLElement)) return;
      form.addEventListener('submit', (event) => {{
        event.preventDefault();
        const data = new FormData(form);
        const sender = String(data.get('name') || '').trim();
        if (!sender) return;
        status.textContent = `Thank you, ${{sender}}. Your studio note is recorded — connect a form endpoint before publishing.`;
        status.hidden = false;
        form.reset();
      }});
    }})();
  </script>
</Base>
<style>
  .practice-grid {{
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
    gap: clamp(var(--cauldron-space-7), 4vw, var(--cauldron-space-8));
    align-items: start;
  }}

  .exhibition-row {{
    display: flex;
    justify-content: space-between;
    gap: var(--cauldron-space-5);
  }}

  @media (max-width: 820px) {{
    .practice-grid {{
      grid-template-columns: 1fr;
    }}
  }}
</style>
"#
        ),
    );

    files
}

#[allow(clippy::too_many_lines)]
fn sunday_table_files(name: &str) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    let esc = escape_html(name);
    let home_title = format_astro_prop_attr("title", &format!("{name} — Cafe & Bakery"));
    let home_desc = format_astro_prop_attr(
        "description",
        &format!("Seasonal morning bake, espresso, and neighborhood lunch at {name}."),
    );
    let menu_title = format_astro_prop_attr("title", &format!("Menu — {name}"));
    let menu_desc = format_astro_prop_attr(
        "description",
        &format!("Morning bake, seasonal lunch plates, and pantry loaves at {name}."),
    );
    let visit_title = format_astro_prop_attr("title", &format!("Visit & Hours — {name}"));
    let visit_desc = format_astro_prop_attr(
        "description",
        &format!("Opening hours, directions, and table inquiries for {name}."),
    );
    let base = render_starter_base(&BaseLayoutSpec {
        site_name: name,
        nav_links: &[("/menu", "Menu"), ("/visit", "Visit & Hours")],
        cta: None,
        footer_note: "Morning bake from 07:30 · Seasonal lunch from 11:30.",
    });
    files.insert("src/layouts/Base.astro".to_string(), base);

    files.insert(
        "src/pages/index.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {home_title} {home_desc}>
  <section class="cafe-hero hero-rise">
    <div>
      <p class="eyebrow" data-service-status>Wed – Sun · 07:30 – 15:00</p>
      <h1>Country sourdough, warm pastry, and a short lunch menu.</h1>
      <p class="lead">
        {esc} bakes at dawn with stone-milled grain, pours seasonal filter coffee, and sets a calm
        table for long neighborhood mornings.
      </p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="/menu">Read today’s menu</a>
        <a class="btn btn-secondary" href="/visit">Hours &amp; table inquiry</a>
      </div>
    </div>

    <aside class="surface counter-note" aria-label="Today on the counter">
      <p class="eyebrow">Today on the Counter</p>
      <ul class="ledger" role="list">
        <li class="ledger-row counter-item">
          <span>Cardamom &amp; brown butter bun</span>
          <span class="muted">$7</span>
        </li>
        <li class="ledger-row counter-item">
          <span>Country loaf (milled spelt)</span>
          <span class="muted">$11</span>
        </li>
        <li class="ledger-row counter-item">
          <span>Roast leek &amp; gruyère tart</span>
          <span class="muted">$16</span>
        </li>
        <li class="ledger-row counter-item">
          <span>Batch brew · Washed Ethiopian</span>
          <span class="muted">$5.50</span>
        </li>
      </ul>
    </aside>
  </section>

  <section class="section story-split" data-reveal>
    <div>
      <p class="eyebrow">The Kitchen</p>
      <h2>Small producers, changed every week.</h2>
      <p class="lead">
        We buy whole-grain flour from regional mills, orchard fruit at peak ripeness, and single-origin
        coffees roasted two suburbs over.
      </p>
    </div>
    <div class="surface">
      <p class="eyebrow">Walk-ins Welcome</p>
      <h3>No rush at the counter</h3>
      <p class="muted">
        Half the dining room is held every morning for walk-ins. For groups of five or more, send a
        note via our visit page.
      </p>
      <p class="hours-line"><strong>42 Elmwood Lane</strong> · Open Wednesday to Sunday</p>
    </div>
  </section>

  <script>
    (() => {{
      const el = document.querySelector('[data-service-status]');
      if (!(el instanceof HTMLElement)) return;
      const now = new Date();
      const day = now.getDay(); // 0 Sun .. 6 Sat
      const mins = now.getHours() * 60 + now.getMinutes();
      const isWeekdayOpen = day >= 3 && day <= 5;
      const isWeekendOpen = day === 0 || day === 6;
      const openMins = isWeekendOpen ? 480 : 450;
      const closeMins = isWeekendOpen ? 930 : 900;
      const closeLabel = isWeekendOpen ? '15:30' : '15:00';
      if ((isWeekdayOpen || isWeekendOpen) && mins >= openMins && mins < 690) {{
        el.textContent = 'Open now · Morning bake & coffee until 11:30';
      }} else if ((isWeekdayOpen || isWeekendOpen) && mins >= 690 && mins < closeMins) {{
        el.textContent = `Open now · Lunch service until ${{closeLabel}}`;
      }} else {{
        el.textContent = 'Wed – Fri from 07:30 · Sat – Sun from 08:00';
      }}
    }})();
  </script>
</Base>
<style>
  .cafe-hero {{
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(280px, 0.95fr);
    gap: clamp(var(--cauldron-space-7), 4vw, var(--cauldron-space-8));
    align-items: start;
  }}

  .hero-actions {{
    display: flex;
    flex-wrap: wrap;
    gap: var(--cauldron-space-4);
    margin-top: var(--cauldron-space-7);
  }}

  .counter-item {{
    display: flex;
    justify-content: space-between;
    gap: var(--cauldron-space-5);
  }}

  .story-split {{
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
    gap: clamp(var(--cauldron-space-7), 4vw, var(--cauldron-space-8));
    align-items: start;
    padding-top: clamp(var(--cauldron-space-7), 5vw, var(--cauldron-space-8));
    border-top: 1px solid var(--cauldron-c-line);
  }}

  .hours-line {{
    margin: var(--cauldron-space-5) 0 0;
    font-size: var(--cauldron-size-2);
  }}

  @media (max-width: 820px) {{
    .cafe-hero,
    .story-split {{
      grid-template-columns: 1fr;
    }}
  }}
</style>
"#
        ),
    );

    files.insert(
        "src/pages/menu.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {menu_title} {menu_desc}>
  <header class="hero-rise">
    <p class="eyebrow">Seasonal Menu</p>
    <h1>From the oven &amp; kitchen</h1>
    <p class="lead">
      Dishes shift with the market each Thursday. Please let the counter know about any allergies.
    </p>
  </header>

  <section class="section" data-reveal>
    <div class="menu-controls" data-menu-controls hidden>
      <div class="tab-bar" role="group" aria-label="Menu service">
        <button type="button" class="tab-btn" data-course="all" aria-pressed="true">All day</button>
        <button type="button" class="tab-btn" data-course="morning" aria-pressed="false">Morning bake</button>
        <button type="button" class="tab-btn" data-course="lunch" aria-pressed="false">Lunch</button>
        <button type="button" class="tab-btn" data-course="pantry" aria-pressed="false">Pantry</button>
      </div>
      <div class="diet-row" role="group" aria-label="Dietary filter">
        <span class="muted diet-label">Show:</span>
        <button type="button" class="diet-link" data-diet="all" aria-pressed="true">Everything</button>
        <button type="button" class="diet-link" data-diet="plant" aria-pressed="false">Plant-based</button>
        <button type="button" class="diet-link" data-diet="gf" aria-pressed="false">Gluten-free</button>
      </div>
    </div>

    <ul class="ledger" role="list" data-menu-list>
      <li class="ledger-row menu-row" data-course="morning" data-diet="all">
        <div>
          <h3>Cardamom &amp; Brown Butter Bun</h3>
          <p class="muted dish-note">Freshly ground green cardamom, pearl sugar, laminated brioche.</p>
        </div>
        <span class="dish-price">$7</span>
      </li>
      <li class="ledger-row menu-row" data-course="morning" data-diet="plant gf">
        <div>
          <h3>Buckwheat Porridge with Poached Quince</h3>
          <p class="muted dish-note">Toasted buckwheat, oat milk, spiced orchard quince, roasted hazelnuts. Plant-based · Gluten-free.</p>
        </div>
        <span class="dish-price">$17</span>
      </li>
      <li class="ledger-row menu-row" data-course="morning" data-diet="all">
        <div>
          <h3>Soft-Folded Eggs on Country Toast</h3>
          <p class="muted dish-note">Pasture eggs, cultured butter, chives, house sourdough.</p>
        </div>
        <span class="dish-price">$18</span>
      </li>
      <li class="ledger-row menu-row" data-course="lunch" data-diet="plant gf">
        <div>
          <h3>Charred Fennel, White Bean &amp; Citrus Salad</h3>
          <p class="muted dish-note">Braised cannellini beans, blood orange, dill, cold-pressed olive oil. Plant-based · Gluten-free.</p>
        </div>
        <span class="dish-price">$22</span>
      </li>
      <li class="ledger-row menu-row" data-course="lunch" data-diet="all">
        <div>
          <h3>Roast Leek &amp; Gruyère Tart</h3>
          <p class="muted dish-note">Flaky spelt pastry, thyme, bitter leaves with shallot dressing.</p>
        </div>
        <span class="dish-price">$21</span>
      </li>
      <li class="ledger-row menu-row" data-course="pantry" data-diet="plant">
        <div>
          <h3>House Country Loaf (850g)</h3>
          <p class="muted dish-note">36-hour naturally leavened sourdough, stone-milled wheat and rye. Plant-based.</p>
        </div>
        <span class="dish-price">$11</span>
      </li>
      <li class="ledger-row menu-row" data-course="pantry" data-diet="plant gf">
        <div>
          <h3>Seasonal House Filter Beans (250g)</h3>
          <p class="muted dish-note">Whole bean or ground to order for pour-over or plunger.</p>
        </div>
        <span class="dish-price">$24</span>
      </li>
    </ul>
  </section>

  <script>
    (() => {{
      const controls = document.querySelector('[data-menu-controls]');
      const rows = Array.from(document.querySelectorAll('[data-menu-list] > li'));
      if (!(controls instanceof HTMLElement) || !rows.length) return;
      controls.hidden = false;

      let activeCourse = 'all';
      let activeDiet = 'all';

      const apply = () => {{
        for (const row of rows) {{
          if (!(row instanceof HTMLElement)) continue;
          const course = row.getAttribute('data-course') || '';
          const diets = (row.getAttribute('data-diet') || '').split(/\s+/);
          const okCourse = activeCourse === 'all' || course === activeCourse;
          const okDiet = activeDiet === 'all' || diets.includes(activeDiet);
          row.hidden = !(okCourse && okDiet);
        }}
      }};

      const courseBtns = Array.from(controls.querySelectorAll('[data-course]'));
      for (const btn of courseBtns) {{
        btn.addEventListener('click', () => {{
          activeCourse = btn.getAttribute('data-course') || 'all';
          for (const b of courseBtns) b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
          apply();
        }});
      }}

      const dietBtns = Array.from(controls.querySelectorAll('[data-diet]'));
      for (const btn of dietBtns) {{
        btn.addEventListener('click', () => {{
          activeDiet = btn.getAttribute('data-diet') || 'all';
          for (const b of dietBtns) b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
          apply();
        }});
      }}
    }})();
  </script>
</Base>
<style>
  .diet-row {{
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--cauldron-space-5);
    margin-bottom: var(--cauldron-space-6);
    font-size: var(--cauldron-size-2);
  }}

  .diet-link {{
    appearance: none;
    background: none;
    border: none;
    padding: var(--cauldron-space-3) 0;
    min-height: 36px;
    font: inherit;
    color: var(--cauldron-c-muted);
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: transparent;
    text-underline-offset: 0.25em;
  }}

  .diet-link[aria-pressed='true'] {{
    color: var(--cauldron-c-ink);
    font-weight: 600;
    text-decoration-color: var(--cauldron-c-primary);
  }}

  .menu-row {{
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--cauldron-space-6);
  }}

  .dish-note {{
    margin: var(--cauldron-space-3) 0 0;
    max-width: 56ch;
    font-size: var(--cauldron-size-2);
  }}

  .dish-price {{
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }}
</style>
"#
        ),
    );

    files.insert(
        "src/pages/visit.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {visit_title} {visit_desc}>
  <header class="hero-rise">
    <p class="eyebrow">42 Elmwood Lane</p>
    <h1>Visit {esc}</h1>
    <p class="lead">
      Walk in for coffee and pastry any morning, or request a table below for groups of five or more.
    </p>
  </header>

  <section class="section visit-grid" data-reveal>
    <div>
      <h2>Hours</h2>
      <ul class="ledger" role="list" data-hours-list>
        <li class="ledger-row hours-row" data-days="1,2">
          <span>Monday – Tuesday</span>
          <span class="muted">Closed for milling &amp; prep</span>
        </li>
        <li class="ledger-row hours-row" data-days="3,4,5">
          <span>Wednesday – Friday</span>
          <span class="muted">07:30 – 15:00</span>
        </li>
        <li class="ledger-row hours-row" data-days="6,0">
          <span>Saturday – Sunday</span>
          <span class="muted">08:00 – 15:30</span>
        </li>
      </ul>
      <p class="muted transit-note">
        Five minutes from Central Station, with step-free entry and courtyard seating.
      </p>
    </div>

    <div class="surface">
      <h2>Table Inquiry</h2>
      <p class="muted">
        Prefer email? Write to <a href="mailto:hello@example.com">hello@example.com</a>.
      </p>
      <form class="form-grid" action="mailto:hello@example.com" method="post" enctype="text/plain" data-booking-form>
        <div class="field">
          <label for="guest-name">Name</label>
          <input id="guest-name" name="name" type="text" required autocomplete="name" />
        </div>
        <div class="field">
          <label for="guest-date">Preferred day &amp; time</label>
          <input id="guest-date" name="date" type="text" placeholder="e.g. Sunday at 11:30 for 6" required />
        </div>
        <div class="field">
          <label for="guest-notes">Dietary notes</label>
          <textarea id="guest-notes" name="notes" rows="3"></textarea>
        </div>
        <div>
          <button type="submit" class="btn btn-primary">Request table</button>
        </div>
        <p class="form-feedback" data-booking-status aria-live="polite" hidden></p>
      </form>
    </div>
  </section>

  <script>
    (() => {{
      const today = String(new Date().getDay());
      for (const row of document.querySelectorAll('[data-hours-list] > li')) {{
        const days = (row.getAttribute('data-days') || '').split(',');
        if (days.includes(today)) {{
          row.classList.add('is-today');
        }}
      }}

      const form = document.querySelector('[data-booking-form]');
      const status = document.querySelector('[data-booking-status]');
      if (!(form instanceof HTMLFormElement) || !(status instanceof HTMLElement)) return;
      form.addEventListener('submit', (event) => {{
        event.preventDefault();
        const data = new FormData(form);
        const guest = String(data.get('name') || '').trim();
        const when = String(data.get('date') || '').trim();
        if (!guest) return;
        status.textContent = `Thanks, ${{guest}} — table request noted for ${{when || 'your chosen time'}}. Connect a booking endpoint before publishing.`;
        status.hidden = false;
        form.reset();
      }});
    }})();
  </script>
</Base>
<style>
  .visit-grid {{
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
    gap: clamp(var(--cauldron-space-7), 4vw, var(--cauldron-space-8));
    align-items: start;
  }}

  .hours-row {{
    display: flex;
    justify-content: space-between;
    gap: var(--cauldron-space-5);
  }}

  .hours-row.is-today {{
    font-weight: 700;
    color: var(--cauldron-c-primary);
  }}

  .transit-note {{
    margin-top: var(--cauldron-space-6);
  }}

  @media (max-width: 820px) {{
    .visit-grid {{
      grid-template-columns: 1fr;
    }}
  }}
</style>
"#
        ),
    );

    files
}

#[allow(clippy::too_many_lines)]
fn good_trade_files(name: &str) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    let esc = escape_html(name);
    let home_title = format_astro_prop_attr("title", &format!("{name} — Craft Trades & Joinery"));
    let home_desc = format_astro_prop_attr(
        "description",
        &format!("Reliable local carpentry, timber joinery, and renovation work by {name}."),
    );
    let services_title = format_astro_prop_attr("title", &format!("Services — {name}"));
    let services_desc = format_astro_prop_attr(
        "description",
        "Carpentry, joinery, and restoration services with typical turnaround times.",
    );
    let contact_title = format_astro_prop_attr("title", &format!("Request a Quote — {name}"));
    let contact_desc = format_astro_prop_attr(
        "description",
        &format!("Send rough dimensions and suburb for a written carpentry quote from {name}."),
    );
    let base = render_starter_base(&BaseLayoutSpec {
        site_name: name,
        nav_links: &[("/services", "Services")],
        cta: Some(("/quote", "Request a quote")),
        footer_note: "Licensed & insured local craft · Written quotes before work starts.",
    });
    files.insert("src/layouts/Base.astro".to_string(), base);

    files.insert(
        "src/pages/index.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {home_title} {home_desc}>
  <section class="trade-hero hero-rise">
    <p class="eyebrow">Licensed Carpentry &amp; Joinery</p>
    <h1>Straight work, clear quotes, tidy sites.</h1>
    <p class="lead">
      {esc} builds custom shelving, timber doors, and structural repairs across the inner suburbs.
      You get a written scope and fixed start date before a tool comes off the van.
    </p>
    <div class="hero-actions">
      <a class="btn btn-primary" href="/quote">Get a written quote</a>
      <a class="btn btn-secondary" href="/services">See scope &amp; turnaround</a>
    </div>
  </section>

  <section class="section proof-grid" data-reveal>
    <div>
      <div class="section-head">
        <h2>Recent Completed Jobs</h2>
      </div>
      <ul class="ledger" role="list">
        <li class="ledger-row job-row">
          <div>
            <h3>Floor-to-Ceiling Library Joinery</h3>
            <p class="muted job-detail">Victorian ash shelving with concealed scribed cornice.</p>
          </div>
          <span class="muted">4 days</span>
        </li>
        <li class="ledger-row job-row">
          <div>
            <h3>Heritage Verandah Restoration</h3>
            <p class="muted job-detail">Replaced rotted spotted-gum joists, decking, and handrails.</p>
          </div>
          <span class="muted">6 days</span>
        </li>
        <li class="ledger-row job-row">
          <div>
            <h3>Solid Core Acoustic Doors</h3>
            <p class="muted job-detail">Hung four flush-jamb doors with perimeter drop seals.</p>
          </div>
          <span class="muted">2 days</span>
        </li>
      </ul>
    </div>

    <aside class="surface">
      <p class="eyebrow">How We Work</p>
      <h2>No surprises on invoice day</h2>
      <p class="muted">
        Every quote lists materials, labour days, and disposal clearly. If hidden framing issues turn
        up mid-job, we pause and confirm in writing before proceeding.
      </p>
      <p class="trade-contact"><strong>Direct line:</strong> 0400 123 456 · Mon – Fri</p>
    </aside>
  </section>
</Base>
<style>
  .hero-actions {{
    display: flex;
    flex-wrap: wrap;
    gap: var(--cauldron-space-4);
    margin-top: var(--cauldron-space-7);
  }}

  .proof-grid {{
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(260px, 0.85fr);
    gap: clamp(var(--cauldron-space-7), 4vw, var(--cauldron-space-8));
    align-items: start;
  }}

  .job-row {{
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--cauldron-space-5);
  }}

  .job-detail {{
    margin: var(--cauldron-space-3) 0 0;
    font-size: var(--cauldron-size-2);
  }}

  .trade-contact {{
    margin: var(--cauldron-space-6) 0 0;
    font-size: var(--cauldron-size-2);
  }}

  @media (max-width: 820px) {{
    .proof-grid {{
      grid-template-columns: 1fr;
    }}
  }}
</style>
"#
        ),
    );

    files.insert(
        "src/pages/services.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {services_title} {services_desc}>
  <header class="hero-rise">
    <p class="eyebrow">Scope &amp; Turnaround</p>
    <h1>Services</h1>
    <p class="lead">
      Open any service below for what is included, typical timeframes, and what to share for a quote.
    </p>
  </header>

  <section class="section" data-reveal>
    <ul class="ledger" role="list">
      <li class="ledger-row">
        <details open>
          <summary class="service-summary">
            <span>Custom Built-In Joinery</span>
            <span class="muted">3 – 5 days on site</span>
          </summary>
          <p class="muted service-body">
            Bookcases, mudroom benches, alcove desks, and pantry shelving built in solid timber or
            birch ply, scribed cleanly to older walls.
          </p>
        </details>
      </li>
      <li class="ledger-row">
        <details>
          <summary class="service-summary">
            <span>Doors, Windows &amp; Hardware</span>
            <span class="muted">1 – 2 days on site</span>
          </summary>
          <p class="muted service-body">
            Solid-core internal doors, sash cord replacements, draught seals, and mortise lock fitting.
          </p>
        </details>
      </li>
      <li class="ledger-row">
        <details>
          <summary class="service-summary">
            <span>Decks, Pergolas &amp; Framing Repairs</span>
            <span class="muted">4 – 7 days on site</span>
          </summary>
          <p class="muted service-body">
            Hardwood sub-floor repairs, verandah replacements, and weatherboard patching built to code.
          </p>
        </details>
      </li>
    </ul>
  </section>
</Base>
<style>
  .service-summary {{
    list-style: none;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--cauldron-space-5);
    font-family: var(--cauldron-font-display);
    font-size: var(--cauldron-size-4);
    font-weight: 600;
    cursor: pointer;
    min-height: 36px;
  }}

  .service-summary::-webkit-details-marker {{
    display: none;
  }}

  .service-body {{
    margin: var(--cauldron-space-4) 0 var(--cauldron-space-2);
    max-width: 60ch;
  }}
</style>
"#
        ),
    );

    files.insert(
        "src/pages/quote.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {contact_title} {contact_desc}>
  <header class="hero-rise">
    <p class="eyebrow">Written Estimate</p>
    <h1>Request a quote</h1>
    <p class="lead">
      Share your suburb and a brief note on the job. We reply within two working days.
    </p>
  </header>

  <section class="section surface" data-reveal>
    <form class="form-grid" action="mailto:quotes@example.com" method="post" enctype="text/plain" data-quote-form>
      <div class="field">
        <label for="quote-name">Your name</label>
        <input id="quote-name" name="name" type="text" required autocomplete="name" />
      </div>
      <div class="field">
        <label for="quote-suburb">Suburb</label>
        <input id="quote-suburb" name="suburb" type="text" required />
      </div>
      <div class="field">
        <label for="quote-details">Job details &amp; rough dimensions</label>
        <textarea id="quote-details" name="details" rows="4" required></textarea>
      </div>
      <div>
        <button type="submit" class="btn btn-primary">Send quote request</button>
      </div>
      <p class="form-feedback" data-quote-status aria-live="polite" hidden></p>
    </form>
  </section>

  <script>
    (() => {{
      const form = document.querySelector('[data-quote-form]');
      const status = document.querySelector('[data-quote-status]');
      if (!(form instanceof HTMLFormElement) || !(status instanceof HTMLElement)) return;
      form.addEventListener('submit', (event) => {{
        event.preventDefault();
        const data = new FormData(form);
        const sender = String(data.get('name') || '').trim();
        const suburb = String(data.get('suburb') || '').trim();
        if (!sender) return;
        status.textContent = `Quote request received for ${{sender}} (${{suburb || 'local'}}). Connect a form endpoint before publishing.`;
        status.hidden = false;
        form.reset();
      }});
    }})();
  </script>
</Base>
"#
        ),
    );

    files
}

#[allow(clippy::too_many_lines)]
fn the_desk_files(name: &str) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    let home_title = format_astro_prop_attr("title", &format!("{name} — Essays & Field Notes"));
    let home_desc = format_astro_prop_attr(
        "description",
        &format!("Long-form essays and quiet field notes published by {name}."),
    );
    let essays_title = format_astro_prop_attr("title", &format!("Essays — {name}"));
    let essays_desc = format_astro_prop_attr(
        "description",
        &format!("Full archive of essays and field notes from {name}."),
    );
    let base = render_starter_base(&BaseLayoutSpec {
        site_name: name,
        nav_links: &[("/essays", "Essays & Notes")],
        cta: None,
        footer_note: "Published monthly · Plain HTML, no trackers.",
    });
    files.insert("src/layouts/Base.astro".to_string(), base);

    files.insert(
        "src/pages/index.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {home_title} {home_desc}>
  <article class="lead-essay hero-rise">
    <p class="eyebrow">Issue 14 · 6 min read</p>
    <h1>Software that leaves room to think.</h1>
    <p class="lead">
      Most tools confuse activity with progress. When an interface quiets down, the work in front of
      you becomes easier to judge honestly.
    </p>
    <p class="essay-link-wrap">
      <a class="btn btn-primary" href="/essays">Read the archive</a>
    </p>
  </article>

  <section class="section desk-grid" data-reveal>
    <div>
      <div class="section-head">
        <h2>Recent Dispatches</h2>
      </div>
      <ul class="ledger" role="list">
        <li class="ledger-row dispatch-row">
          <div>
            <h3>On Keeping Plain Files</h3>
            <p class="muted dispatch-excerpt">Why folders that open ten years from now beat proprietary workspaces.</p>
          </div>
          <span class="muted">Essay</span>
        </li>
        <li class="ledger-row dispatch-row">
          <div>
            <h3>Notes from a Paper Index</h3>
            <p class="muted dispatch-excerpt">Three months of tracking reading notes on numbered cards.</p>
          </div>
          <span class="muted">Field Note</span>
        </li>
        <li class="ledger-row dispatch-row">
          <div>
            <h3>Typography at Reading Distance</h3>
            <p class="muted dispatch-excerpt">Measure, leading, and why calm contrast outperforms loudness.</p>
          </div>
          <span class="muted">Essay</span>
        </li>
      </ul>
    </div>

    <aside class="surface">
      <p class="eyebrow">Monthly Letter</p>
      <h2>One essay, once a month.</h2>
      <p class="muted">No digests, no pop-ups, unsubscribe in one click.</p>
      <form class="form-grid" action="mailto:desk@example.com" method="post" enctype="text/plain" data-newsletter-form>
        <div class="field">
          <label for="desk-email">Email address</label>
          <input id="desk-email" name="email" type="email" required autocomplete="email" placeholder="you@example.com" />
        </div>
        <div>
          <button type="submit" class="btn btn-primary">Subscribe</button>
        </div>
        <p class="form-feedback" data-newsletter-status aria-live="polite" hidden></p>
      </form>
    </aside>
  </section>

  <script>
    (() => {{
      const form = document.querySelector('[data-newsletter-form]');
      const status = document.querySelector('[data-newsletter-status]');
      if (!(form instanceof HTMLFormElement) || !(status instanceof HTMLElement)) return;
      form.addEventListener('submit', (event) => {{
        event.preventDefault();
        const email = String(new FormData(form).get('email') || '').trim();
        if (!email) return;
        status.textContent = `Subscribed ${{email}} locally — connect your newsletter provider before publishing.`;
        status.hidden = false;
        form.reset();
      }});
    }})();
  </script>
</Base>
<style>
  .lead-essay {{
    max-width: 68ch;
  }}

  .essay-link-wrap {{
    margin: var(--cauldron-space-7) 0 0;
  }}

  .desk-grid {{
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(260px, 0.85fr);
    gap: clamp(var(--cauldron-space-7), 4vw, var(--cauldron-space-8));
    align-items: start;
  }}

  .dispatch-row {{
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--cauldron-space-5);
  }}

  .dispatch-excerpt {{
    margin: var(--cauldron-space-3) 0 0;
    font-size: var(--cauldron-size-2);
  }}

  @media (max-width: 820px) {{
    .desk-grid {{
      grid-template-columns: 1fr;
    }}
  }}
</style>
"#
        ),
    );

    files.insert(
        "src/pages/essays.astro".to_string(),
        format!(
            r#"---
import Base from '../layouts/Base.astro';
---
<Base {essays_title} {essays_desc}>
  <header class="hero-rise">
    <p class="eyebrow">Archive</p>
    <h1>Essays &amp; Field Notes</h1>
    <p class="lead">
      Filter by format or open any entry to read the opening excerpt.
    </p>
  </header>

  <section class="section" data-reveal>
    <div class="tab-bar" role="group" aria-label="Filter entries" data-essay-filter hidden>
      <button type="button" class="tab-btn" data-kind="all" aria-pressed="true">All</button>
      <button type="button" class="tab-btn" data-kind="essay" aria-pressed="false">Essays</button>
      <button type="button" class="tab-btn" data-kind="note" aria-pressed="false">Field Notes</button>
    </div>

    <ul class="ledger" role="list" data-essay-list>
      <li class="ledger-row" data-kind="essay">
        <details open>
          <summary class="essay-summary">
            <span>On Keeping Plain Files</span>
            <span class="muted">Essay · 6 min</span>
          </summary>
          <p class="muted excerpt-body">
            When every page is an ordinary text file in your own folder, you never wonder whether
            your work will still open after a tool disappears.
          </p>
        </details>
      </li>
      <li class="ledger-row" data-kind="note">
        <details>
          <summary class="essay-summary">
            <span>Notes from a Paper Index</span>
            <span class="muted">Field Note · 3 min</span>
          </summary>
          <p class="muted excerpt-body">
            A small wooden box on the desk holds forty index cards — enough to see an entire book
            project at once without opening a single tab.
          </p>
        </details>
      </li>
      <li class="ledger-row" data-kind="essay">
        <details>
          <summary class="essay-summary">
            <span>Typography at Reading Distance</span>
            <span class="muted">Essay · 5 min</span>
          </summary>
          <p class="muted excerpt-body">
            Set line length between fifty-five and seventy characters, give headings breathing room,
            and let colour carry meaning rather than decoration.
          </p>
        </details>
      </li>
    </ul>
  </section>

  <script>
    (() => {{
      const bar = document.querySelector('[data-essay-filter]');
      const rows = Array.from(document.querySelectorAll('[data-essay-list] > li'));
      if (!(bar instanceof HTMLElement) || !rows.length) return;
      bar.hidden = false;
      const buttons = Array.from(bar.querySelectorAll('[data-kind]'));
      for (const btn of buttons) {{
        btn.addEventListener('click', () => {{
          const kind = btn.getAttribute('data-kind') || 'all';
          for (const b of buttons) b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
          for (const row of rows) {{
            if (!(row instanceof HTMLElement)) continue;
            row.hidden = kind !== 'all' && row.getAttribute('data-kind') !== kind;
          }}
        }});
      }}
    }})();
  </script>
</Base>
<style>
  .essay-summary {{
    list-style: none;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--cauldron-space-5);
    font-family: var(--cauldron-font-display);
    font-size: var(--cauldron-size-4);
    font-weight: 600;
    cursor: pointer;
    min-height: 36px;
  }}

  .essay-summary::-webkit-details-marker {{
    display: none;
  }}

  .excerpt-body {{
    margin: var(--cauldron-space-4) 0 var(--cauldron-space-2);
    max-width: 62ch;
  }}
</style>
"#
        ),
    );

    files
}

fn minimal_files(name: &str) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    let esc = escape_html(name);
    let home_title = format_astro_prop_attr("title", name);
    let site_json = escape_js_string(name);
    files.insert(
        "src/layouts/Base.astro".to_string(),
        format!(
            r#"---
import '../../cauldron/tokens.css';

interface Props {{
  title?: string;
}}

const {{ title = {site_json} }} = Astro.props;
---
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{{title}}</title>
  </head>
  <body>
    <main class="minimal-shell">
      <slot />
    </main>
  </body>
</html>
<style is:global>
  *,
  *::before,
  *::after {{
    box-sizing: border-box;
  }}

  [hidden] {{
    display: none !important;
  }}

  body {{
    margin: 0;
    min-height: 100vh;
    background: var(--cauldron-c-bg);
    color: var(--cauldron-c-ink);
    font-family: var(--cauldron-font-body);
    line-height: 1.6;
  }}

  :focus-visible {{
    outline: 2px solid var(--cauldron-c-primary);
    outline-offset: 3px;
  }}

  .minimal-shell {{
    width: min(760px, calc(100% - 40px));
    margin: clamp(var(--cauldron-space-8), 10vw, var(--cauldron-space-10)) auto;
  }}

  h1 {{
    font-family: var(--cauldron-font-display);
    font-size: clamp(var(--cauldron-size-6), 5vw, var(--cauldron-size-8));
    line-height: 1.1;
    margin: 0 0 var(--cauldron-space-5);
  }}

  p {{
    color: var(--cauldron-c-muted);
    max-width: 56ch;
  }}

  @media (prefers-reduced-motion: reduce) {{
    *,
    *::before,
    *::after {{
      animation: none !important;
      transition: none !important;
    }}
  }}
</style>
"#
        ),
    );

    files.insert(
        "src/pages/index.astro".to_string(),
        format!(
            r"---
import Base from '../layouts/Base.astro';
---
<Base {home_title}>
  <h1>{esc}</h1>
  <p>A clean Astro foundation wired to your chosen design direction. Ask the agent or edit directly to shape your site.</p>
</Base>
"
        ),
    );

    files
}

/// Generates all relative `src/` files for `template_id` (defaults to `minimal` if unrecognized).
pub fn starter_files(template_id: &str, site_name: &str) -> BTreeMap<String, String> {
    let norm = match template_id.trim().to_ascii_lowercase().as_str() {
        "penta" | "penta-studio" => "penta",
        "sunday-table" => "sunday-table",
        "good-trade" => "good-trade",
        "the-desk" => "the-desk",
        _ => "minimal",
    };
    match norm {
        "penta" => penta_files(site_name),
        "sunday-table" => sunday_table_files(site_name),
        "good-trade" => good_trade_files(site_name),
        "the-desk" => the_desk_files(site_name),
        _ => minimal_files(site_name),
    }
}

/// Renders a self-contained static HTML preview snippet of a starter combined with `direction`.
pub fn starter_preview_html(template: &StarterTemplate, direction: &DesignDirection) -> String {
    let tokens = tokens_css(direction);
    let title = escape_html(&template.name);
    let desc = escape_html(&template.description);
    let cat = escape_html(&template.category);
    format!(
        r#"<!doctype html><html lang="en"><head><meta charset="utf-8" /><style>{tokens}
body{{margin:0;padding:24px;background:var(--cauldron-c-bg);color:var(--cauldron-c-ink);font-family:var(--cauldron-font-body);}}
.eyebrow{{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--cauldron-c-muted);margin:0 0 8px;}}
h1{{font-family:var(--cauldron-font-display);font-size:28px;line-height:1.1;margin:0 0 10px;}}
p{{color:var(--cauldron-c-muted);margin:0;max-width:46ch;font-size:14px;}}
</style></head><body><p class="eyebrow">{cat}</p><h1>{title}</h1><p>{desc}</p></body></html>"#
    )
}
