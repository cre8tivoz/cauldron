//! Measured site quality, contrast/taste checks, Astro dev/build runner,
//! dependency scanning, asset management, and publishing.

pub mod assets;
pub mod build;
pub mod dependencies;
pub mod dev_server;
pub mod error;
pub mod fonts;
pub mod publishing;
pub mod runtime;
pub mod taste_change;
pub mod tastes;

use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

use cauldron_catalogue::DesignDirection;
use chrono::Utc;
use regex::Regex;

pub use assets::{
    AssetSaveResult, CollisionPolicy, StockPhoto, download_and_save_stock_photo,
    get_curated_photos, save_asset_file, validate_stock_photo_url,
};
pub use build::{
    AstroOutDirInfo, BuildResult, StaticDistServer, build_site, resolve_astro_out_dir, serve_dist,
};
pub use dependencies::{
    InstallMissingPackagesResult, InstallPlan, ManagerSetup, default_pnpm_store_dir,
    detect_dependency_setup, find_missing_packages, is_safe_package_name, kill_process_group,
    plan_missing_package_install, plan_prepare_dependencies,
};
pub use dev_server::{
    DevServerHandle, PreviewServerRecord, cleanup_orphaned_dev_servers, find_free_port,
    parse_local_url_port, start_dev_server, strip_ansi,
};
pub use error::{QualityError, Result};
pub use fonts::{
    APP_FONTS, FontUse, direction_font_uses, direction_fonts_href, missing_direction_families,
};
pub use publishing::{
    DeployResult, GitChange, PublishOptions, PublishOutcome, RepoState, StaticExportResult,
    check_publish_preconditions, deploy_cloudflare_pages, deploy_github_pages, deploy_vercel,
    export_static_site, is_safe_git_ref_arg, is_safe_github_repo_slug, publish_git, repo_state,
    rewrite_github_pages_base,
};
pub use runtime::{
    DEFAULT_TOOL_NAMES, ResolveOptions, ResolvedRuntime, ToolLocation, child_path_for_tools,
    first_existing, parse_login_shell_path_output, reset_runtime_resolution_cache,
    resolve_installed_executables, resolve_tool_path, spawn_tool_command,
};
pub use taste_change::{
    ChangedPages, ChangedText, changed_pages, changed_selectors, changed_style_text,
    check_taste_of_css,
};
pub use tastes::{
    BoxBorderSample, ButtonNode, ContrastFailure, ContrastNode, ContrastSummary, Finding,
    FindingKind, FindingScope, FindingStatus, FocusSample, FocusState, FocusVerdict,
    MeasuredMetric, QualityReport, SeoMeasuredPage, TASTE_RULES, TasteRule, has_side_stripe,
    judge_focus, summarise_button_contrast, summarise_seo_checks, summarise_text_contrast,
    taste_rules_text, text_contrast_required, uses_emoji_as_icon,
};

/// Crate identifier for workspace smoke tests.
pub const CRATE_NAME: &str = "cauldron-quality";

/// Normalizes a route string so `/about`, `about`, `/about/`, and `/about/index.html` all match.
pub fn normalize_quality_route(raw: &str) -> String {
    let trimmed = raw.trim();
    let path_only = if let Some(after_scheme) = trimmed.split("://").nth(1) {
        after_scheme
            .find('/')
            .map_or("/", |idx| &after_scheme[idx..])
    } else {
        trimmed
    };
    let no_query = path_only.split(['?', '#']).next().unwrap_or("/");
    let without_index = no_query
        .strip_suffix("/index.html")
        .or_else(|| no_query.strip_suffix("index.html"))
        .or_else(|| no_query.strip_suffix(".html"))
        .unwrap_or(no_query);
    let clean = without_index.trim_matches('/');
    if clean.is_empty() {
        "/".to_string()
    } else {
        format!("/{clean}")
    }
}

fn build_page_filter(pages: Option<&[String]>) -> Option<BTreeSet<String>> {
    pages.and_then(|items| {
        let set: BTreeSet<String> = items
            .iter()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(normalize_quality_route)
            .collect();
        (!set.is_empty()).then_some(set)
    })
}

fn failed_build_report(
    built_at: String,
    kind: FindingKind,
    detail: String,
    build_log: String,
) -> QualityReport {
    QualityReport {
        built: false,
        built_at,
        findings: vec![Finding {
            id: "build".to_string(),
            label: "Site build".to_string(),
            status: FindingStatus::Fail,
            kind,
            detail,
            page: None,
            width: None,
            scope: Some(FindingScope::Site),
        }],
        measured: Vec::new(),
        build_log,
    }
}

fn append_missing_page_findings(
    requested: &BTreeSet<String>,
    seen_routes: &BTreeSet<String>,
    findings: &mut Vec<Finding>,
) {
    for missing_route in requested {
        if !seen_routes.contains(missing_route) {
            findings.push(Finding {
                id: format!("missing-page-{missing_route}"),
                label: "Requested page missing from build".to_string(),
                status: FindingStatus::Fail,
                kind: FindingKind::Failure,
                detail: format!("Requested route {missing_route} was not produced in dist/."),
                page: Some(missing_route.clone()),
                width: None,
                scope: Some(FindingScope::Site),
            });
        }
    }
}

/// Runs a build + static HTML/SEO/CSS taste quality audit on an Astro site.
/// When `pages` contains one or more non-empty routes, restricts HTML/SEO checks to those routes.
pub async fn run_static_quality_audit(
    root: &Path,
    direction: Option<&DesignDirection>,
    pages: Option<&[String]>,
) -> QualityReport {
    let built_at = Utc::now().to_rfc3339();
    let build = match build_site(root).await {
        Ok(res) => res,
        Err(err) => {
            let msg = err.to_string();
            return failed_build_report(built_at, FindingKind::Failure, msg.clone(), msg);
        }
    };

    if !build.ok {
        return failed_build_report(
            built_at,
            FindingKind::Measured,
            "Astro build failed.".to_string(),
            build.log,
        );
    }

    let page_filter = build_page_filter(pages);
    let mut findings = vec![Finding {
        id: "build".to_string(),
        label: "Site build".to_string(),
        status: FindingStatus::Pass,
        kind: FindingKind::Measured,
        detail: "Astro production build succeeded.".to_string(),
        page: None,
        width: None,
        scope: Some(FindingScope::Site),
    }];
    let mut measured = Vec::new();
    let mut seo_pages = Vec::new();
    let mut seen_routes = BTreeSet::new();

    collect_built_html_checks(
        &build.dist,
        &build.dist,
        direction,
        page_filter.as_ref(),
        &mut seen_routes,
        &mut seo_pages,
        &mut findings,
        &mut measured,
    );

    if let Some(ref requested) = page_filter {
        append_missing_page_findings(requested, &seen_routes, &mut findings);
    }

    if let Some(dir_spec) = direction {
        let mut css_files = Vec::new();
        collect_css_files(&build.dist, &mut css_files);
        css_files.sort();
        for css_path in css_files {
            if let Ok(css) = fs::read_to_string(&css_path) {
                let rel_css = css_path.strip_prefix(&build.dist).map_or_else(
                    |_| "styles.css".to_string(),
                    |p| p.to_string_lossy().replace('\\', "/"),
                );
                for (label, extracted) in changed_style_text(&[ChangedText {
                    file: rel_css,
                    before: None,
                    after: Some(css),
                }]) {
                    findings.extend(check_taste_of_css(
                        &extracted,
                        dir_spec,
                        FindingScope::Site,
                        &label,
                    ));
                }
            }
        }
    }

    if !seo_pages.is_empty() {
        findings.extend(summarise_seo_checks(&seo_pages));
    }

    findings.push(unverified_browser_checks_finding());
    findings.push(Finding {
        id: "opinion-ai-look".to_string(),
        label: "Visual taste review".to_string(),
        status: FindingStatus::Info,
        kind: FindingKind::Opinion,
        detail: "Review spacing rhythm, typography contrast, and ensure no card side stripes or chip bloat slipped in.".to_string(),
        page: None,
        width: None,
        scope: Some(FindingScope::Site),
    });

    QualityReport {
        built: true,
        built_at,
        findings,
        measured,
        build_log: build.log,
    }
}

#[allow(clippy::too_many_arguments)]
fn collect_built_html_checks(
    dist_root: &Path,
    dir: &Path,
    direction: Option<&DesignDirection>,
    page_filter: Option<&BTreeSet<String>>,
    seen_routes: &mut BTreeSet<String>,
    seo_pages: &mut Vec<SeoMeasuredPage>,
    findings: &mut Vec<Finding>,
    measured: &mut Vec<MeasuredMetric>,
) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<_> = entries
        .filter_map(std::result::Result::ok)
        .map(|entry| entry.path())
        .collect();
    paths.sort();

    for path in paths {
        if path.is_dir() {
            collect_built_html_checks(
                dist_root,
                &path,
                direction,
                page_filter,
                seen_routes,
                seo_pages,
                findings,
                measured,
            );
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("html"))
            && let Ok(html) = fs::read_to_string(&path)
        {
            let route = route_for_built_html(dist_root, &path);
            let normalized = normalize_quality_route(&route);
            if let Some(filter) = page_filter
                && !filter.contains(&normalized)
            {
                continue;
            }
            seen_routes.insert(normalized);

            let kb = html.len() / 1024;
            measured.push(MeasuredMetric {
                label: format!("HTML size ({route})"),
                value: format!("{} KB", kb.max(1)),
            });
            seo_pages.push(extract_seo_page(&route, &html));

            let has_lang = html.contains("<html ") && html.contains("lang=");
            let has_main = html.contains("<main");
            findings.push(Finding {
                id: format!("lang-{route}"),
                label: "Document language & main landmark".to_string(),
                status: if has_lang && has_main {
                    FindingStatus::Pass
                } else {
                    FindingStatus::Fail
                },
                kind: FindingKind::Measured,
                detail: if has_lang && has_main {
                    format!("{route} declares <html lang> and a <main> landmark.")
                } else {
                    format!("{route} is missing <html lang> or <main>.")
                },
                page: Some(route.clone()),
                width: Some(1280),
                scope: Some(FindingScope::Site),
            });

            if let Some(dir_spec) = direction {
                let rel_html = path.strip_prefix(dist_root).map_or_else(
                    |_| "index.html".to_string(),
                    |p| p.to_string_lossy().replace('\\', "/"),
                );
                for (label, css) in changed_style_text(&[ChangedText {
                    file: rel_html,
                    before: None,
                    after: Some(html),
                }]) {
                    for mut finding in
                        check_taste_of_css(&css, dir_spec, FindingScope::Site, &label)
                    {
                        finding.page = Some(route.clone());
                        findings.push(finding);
                    }
                }
            }
        }
    }
}

fn route_for_built_html(dist_root: &Path, html_path: &Path) -> String {
    let rel = html_path.strip_prefix(dist_root).map_or_else(
        |_| "index.html".to_string(),
        |p| p.to_string_lossy().replace('\\', "/"),
    );
    if rel == "index.html" {
        "/".to_string()
    } else if let Some(prefix) = rel.strip_suffix("/index.html") {
        format!("/{prefix}/")
    } else if let Some(prefix) = rel.strip_suffix(".html") {
        format!("/{prefix}")
    } else {
        format!("/{rel}")
    }
}

fn collect_css_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_css_files(&path, out);
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("css"))
        {
            out.push(path);
        }
    }
}

fn unescape_basic_html_entities(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}

fn parse_html_attrs(tag: &str) -> HashMap<String, String> {
    let mut attrs = HashMap::new();
    let bytes = tag.as_bytes();
    let mut i = 0;

    // Skip leading `<tagname`.
    while i < bytes.len() && bytes[i] != b'<' {
        i += 1;
    }
    if i < bytes.len() {
        i += 1;
    }
    while i < bytes.len() && !bytes[i].is_ascii_whitespace() && bytes[i] != b'>' && bytes[i] != b'/'
    {
        i += 1;
    }

    while i < bytes.len() {
        while i < bytes.len() && (bytes[i].is_ascii_whitespace() || bytes[i] == b'/') {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] == b'>' {
            break;
        }
        let name_start = i;
        while i < bytes.len()
            && !bytes[i].is_ascii_whitespace()
            && bytes[i] != b'='
            && bytes[i] != b'>'
            && bytes[i] != b'/'
        {
            i += 1;
        }
        let name = tag[name_start..i].to_ascii_lowercase();
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] != b'=' {
            if !name.is_empty() {
                attrs.insert(name, String::new());
            }
            continue;
        }
        i += 1; // skip '='
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let value = if bytes[i] == b'"' || bytes[i] == b'\'' {
            let quote = bytes[i];
            i += 1;
            let val_start = i;
            while i < bytes.len() && bytes[i] != quote {
                i += 1;
            }
            let val = tag[val_start..i].to_string();
            if i < bytes.len() {
                i += 1;
            }
            val
        } else {
            let val_start = i;
            while i < bytes.len() && !bytes[i].is_ascii_whitespace() && bytes[i] != b'>' {
                i += 1;
            }
            tag[val_start..i].to_string()
        };
        if !name.is_empty() {
            attrs.insert(name, unescape_basic_html_entities(&value));
        }
    }
    attrs
}

fn extract_seo_page(route: &str, html: &str) -> SeoMeasuredPage {
    let title = Regex::new(r"(?is)<title\b[^>]*>(.*?)</title>")
        .ok()
        .and_then(|re| re.captures(html))
        .and_then(|c| c.get(1))
        .map_or_else(String::new, |m| m.as_str().trim().to_string());

    let mut description = String::new();
    let mut og_image = String::new();
    let mut og_image_alt = String::new();

    if let Ok(meta_re) = Regex::new(r"(?is)<meta\b[^>]*>") {
        for mat in meta_re.find_iter(html) {
            let attrs = parse_html_attrs(mat.as_str());
            let Some(content) = attrs.get("content").map(|v| v.trim()) else {
                continue;
            };
            if let Some(name) = attrs.get("name") {
                if name.eq_ignore_ascii_case("description") && description.is_empty() {
                    description = content.to_string();
                }
            } else if let Some(prop) = attrs.get("property") {
                if prop.eq_ignore_ascii_case("og:image") && og_image.is_empty() {
                    og_image = content.to_string();
                } else if prop.eq_ignore_ascii_case("og:image:alt") && og_image_alt.is_empty() {
                    og_image_alt = content.to_string();
                }
            }
        }
    }

    SeoMeasuredPage {
        page: route.to_string(),
        title,
        description,
        og_image,
        og_image_alt,
    }
}

fn unverified_browser_checks_finding() -> Finding {
    Finding {
        id: "browser-checks-unverified".to_string(),
        label: "Live browser checks (375px, 768px, 1280px)".to_string(),
        status: FindingStatus::Unknown,
        kind: FindingKind::Failure,
        detail: "Horizontal overflow, rendered contrast, and keyboard focus checks are not run in a live browser during this static audit. Use Compare widths in the Editor to inspect phone, tablet, and desktop layouts.".to_string(),
        page: None,
        width: None,
        scope: Some(FindingScope::Site),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn crate_identity_is_set() {
        assert_eq!(CRATE_NAME, "cauldron-quality");
        assert_eq!(TASTE_RULES.len(), 15);
    }

    #[test]
    fn unverified_browser_checks_are_reported_as_unknown_failure() {
        let finding = unverified_browser_checks_finding();
        assert_eq!(finding.status, FindingStatus::Unknown);
        assert_eq!(finding.kind, FindingKind::Failure);
        assert_eq!(finding.id, "browser-checks-unverified");
    }

    #[test]
    fn normalizes_quality_routes_consistently() {
        assert_eq!(normalize_quality_route("/"), "/");
        assert_eq!(normalize_quality_route("/index.html"), "/");
        assert_eq!(normalize_quality_route("about"), "/about");
        assert_eq!(normalize_quality_route("/about/"), "/about");
        assert_eq!(normalize_quality_route("/about/index.html"), "/about");
        assert_eq!(
            normalize_quality_route("http://127.0.0.1:4321/contact?x=1#top"),
            "/contact"
        );
    }

    #[test]
    fn collects_only_requested_routes_when_filter_is_set() {
        let tmp = tempfile::tempdir().unwrap();
        let dist = tmp.path();
        fs::create_dir_all(dist.join("about")).unwrap();
        fs::write(
            dist.join("index.html"),
            "<html lang=\"en\"><body><main>Home</main></body></html>",
        )
        .unwrap();
        fs::write(
            dist.join("about/index.html"),
            "<html lang=\"en\"><body><main>About</main></body></html>",
        )
        .unwrap();

        let filter = BTreeSet::from([normalize_quality_route("/about")]);
        let mut seen = BTreeSet::new();
        let mut seo = Vec::new();
        let mut findings = Vec::new();
        let mut measured = Vec::new();
        collect_built_html_checks(
            dist,
            dist,
            None,
            Some(&filter),
            &mut seen,
            &mut seo,
            &mut findings,
            &mut measured,
        );

        assert_eq!(seen, BTreeSet::from(["/about".to_string()]));
        assert_eq!(seo.len(), 1);
        assert_eq!(seo[0].page, "/about/");
        assert_eq!(findings.len(), 1);
        assert_eq!(measured.len(), 1);
    }

    #[test]
    fn parses_meta_tags_regardless_of_attribute_order_and_inner_quotes() {
        let html = r#"<!doctype html><html lang="en"><head>
            <title>Test</title>
            <meta content="We're open every day" name="description" />
            <meta content="/og.png" property="og:image" />
            <meta property='og:image:alt' content='A "hero" shot &amp; logo' />
        </head><body><main>Hi</main></body></html>"#;

        let seo = extract_seo_page("/", html);
        assert_eq!(seo.description, "We're open every day");
        assert_eq!(seo.og_image, "/og.png");
        assert_eq!(seo.og_image_alt, "A \"hero\" shot & logo");
    }

    #[test]
    fn collects_dist_css_files_and_audits_inline_html_styles() {
        let tmp = tempfile::tempdir().unwrap();
        let dist = tmp.path();
        fs::create_dir_all(dist.join("_astro")).unwrap();
        fs::write(
            dist.join("_astro/page.css"),
            ".card { border-left: 4px solid #ff0000; }",
        )
        .unwrap();
        fs::write(
            dist.join("index.html"),
            r#"<html lang="en"><head><style>.card { border-left: 4px solid #2563eb; padding: 13px; }</style></head><body><main>Hi</main></body></html>"#,
        )
        .unwrap();

        let mut css_files = Vec::new();
        collect_css_files(dist, &mut css_files);
        assert_eq!(css_files.len(), 1);
        assert!(css_files[0].ends_with("_astro/page.css"));

        let dir = cauldron_catalogue::find_direction("the-edit")
            .unwrap()
            .unwrap();
        let mut seen = BTreeSet::new();
        let mut seo = Vec::new();
        let mut findings = Vec::new();
        let mut measured = Vec::new();
        collect_built_html_checks(
            dist,
            dist,
            Some(&dir),
            None,
            &mut seen,
            &mut seo,
            &mut findings,
            &mut measured,
        );
        // Inline <style> should be extracted using the .html path and tagged with route "/".
        let inline_taste = findings
            .iter()
            .any(|f| f.id != "lang-/" && f.page.as_deref() == Some("/"));
        assert!(inline_taste, "expected inline style taste finding on /");
    }
}
