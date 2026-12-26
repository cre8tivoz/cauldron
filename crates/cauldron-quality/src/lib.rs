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

use std::fs;
use std::path::Path;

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
    resolve_installed_executables, resolve_tool_path,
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

/// Runs a build + static HTML/SEO/CSS taste quality audit on an Astro site.
pub async fn run_static_quality_audit(
    root: &Path,
    direction: Option<&DesignDirection>,
) -> QualityReport {
    let built_at = Utc::now().to_rfc3339();
    let build = match build_site(root).await {
        Ok(res) => res,
        Err(err) => {
            return QualityReport {
                built: false,
                built_at,
                findings: vec![Finding {
                    id: "build".to_string(),
                    label: "Site build".to_string(),
                    status: FindingStatus::Fail,
                    kind: FindingKind::Failure,
                    detail: err.to_string(),
                    page: None,
                    width: None,
                    scope: Some(FindingScope::Site),
                }],
                measured: Vec::new(),
                build_log: err.to_string(),
            };
        }
    };

    if !build.ok {
        return QualityReport {
            built: false,
            built_at,
            findings: vec![Finding {
                id: "build".to_string(),
                label: "Site build".to_string(),
                status: FindingStatus::Fail,
                kind: FindingKind::Measured,
                detail: "Astro build failed.".to_string(),
                page: None,
                width: None,
                scope: Some(FindingScope::Site),
            }],
            measured: Vec::new(),
            build_log: build.log,
        };
    }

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

    collect_built_html_checks(
        &build.dist,
        &build.dist,
        direction,
        &mut seo_pages,
        &mut findings,
        &mut measured,
    );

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

fn collect_built_html_checks(
    dist_root: &Path,
    dir: &Path,
    direction: Option<&DesignDirection>,
    seo_pages: &mut Vec<SeoMeasuredPage>,
    findings: &mut Vec<Finding>,
    measured: &mut Vec<MeasuredMetric>,
) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.filter_map(std::result::Result::ok) {
        let path = entry.path();
        if path.is_dir() {
            collect_built_html_checks(dist_root, &path, direction, seo_pages, findings, measured);
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("html"))
            && let Ok(html) = fs::read_to_string(&path)
        {
            let route = route_for_built_html(dist_root, &path);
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
                for (label, css) in changed_style_text(&[ChangedText {
                    file: route.clone(),
                    before: None,
                    after: Some(html),
                }]) {
                    findings.extend(check_taste_of_css(
                        &css,
                        dir_spec,
                        FindingScope::Site,
                        &label,
                    ));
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

fn extract_seo_page(route: &str, html: &str) -> SeoMeasuredPage {
    let title = Regex::new(r"(?is)<title\b[^>]*>(.*?)</title>")
        .ok()
        .and_then(|re| re.captures(html))
        .and_then(|c| c.get(1))
        .map_or_else(String::new, |m| m.as_str().trim().to_string());

    let meta_content = |attr: &str, name: &str| -> String {
        let pat = format!(
            r#"(?is)<meta\b[^>]*\b{attr}\s*=\s*["']{name}["'][^>]*\bcontent\s*=\s*["']([^"']*)["']"#
        );
        Regex::new(&pat)
            .ok()
            .and_then(|re| re.captures(html))
            .and_then(|c| c.get(1))
            .map_or_else(String::new, |m| m.as_str().trim().to_string())
    };

    SeoMeasuredPage {
        page: route.to_string(),
        title,
        description: meta_content("name", "description"),
        og_image: meta_content("property", "og:image"),
        og_image_alt: meta_content("property", "og:image:alt"),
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
}
