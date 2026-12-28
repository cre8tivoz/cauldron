//! Site lifecycle, project home, native folder dialogs, and dependency commands.

use std::path::{Path, PathBuf};

use cauldron_core::{
    add_recent, create_file_atomic, detect_site, load_drafts, load_recents, package_slug,
    remove_recent, validate_project_name, write_direction,
};
use cauldron_quality::{
    detect_dependency_setup, find_missing_packages, plan_missing_package_install,
    plan_prepare_dependencies,
};
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::DialogExt;

use crate::preview::close_all_previews;
use crate::state::{AppState, HistoryFlags, read_direction_summary, site_to_json};

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
struct ProjectPalette {
    bg: String,
    surface: String,
    ink: String,
    primary: String,
    line: String,
}

const MAX_TOKENS_BYTES: u64 = 256 * 1024;

fn is_safe_css_color(value: &str) -> bool {
    let v = value.trim();
    if v.is_empty() || v.len() > 80 {
        return false;
    }
    if let Some(hex) = v.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8) && hex.bytes().all(|b| b.is_ascii_hexdigit());
    }
    let lower = v.to_ascii_lowercase();
    let allowed_fn = ["rgb(", "rgba(", "hsl(", "hsla(", "oklch("]
        .iter()
        .any(|prefix| lower.starts_with(prefix));
    if allowed_fn && lower.ends_with(')') {
        let inner = &v[v.find('(').unwrap_or(0) + 1..v.len() - 1];
        return !inner.is_empty()
            && inner.bytes().all(|b| {
                b.is_ascii_alphanumeric()
                    || matches!(b, b' ' | b',' | b'.' | b'%' | b'/' | b'-' | b'+')
            });
    }
    false
}

fn extract_css_color(css: &str, token_name: &str) -> Option<String> {
    let mut offset = 0;
    while let Some(rel) = css[offset..].find(token_name) {
        let pos = offset + rel;
        let before_ok = css[..pos]
            .chars()
            .next_back()
            .is_none_or(|c| !c.is_ascii_alphanumeric() && c != '-' && c != '_');
        let after = &css[pos + token_name.len()..];
        let trimmed = after.trim_start();
        if before_ok && let Some(rest) = trimmed.strip_prefix(':') {
            let value = rest.split([';', '\n', '}']).next()?.trim();
            return is_safe_css_color(value).then(|| value.to_string());
        }
        offset = pos + token_name.len();
    }
    None
}

fn read_project_palette(root: &Path) -> Option<ProjectPalette> {
    if let Some(dir) = cauldron_core::read_direction(root).direction {
        let get = |k: &str| {
            dir.colours
                .get(k)
                .map(|v| v.trim())
                .filter(|v| is_safe_css_color(v))
                .map(ToString::to_string)
        };
        if let (Some(bg), Some(ink)) = (get("bg"), get("ink")) {
            let surface = get("surface").unwrap_or_else(|| bg.clone());
            let primary = get("primary").unwrap_or_else(|| ink.clone());
            let line = get("line").unwrap_or_else(|| primary.clone());
            return Some(ProjectPalette {
                bg,
                surface,
                ink,
                primary,
                line,
            });
        }
    }

    let tokens_path = root.join("cauldron/tokens.css");
    if !cauldron_core::is_inside(root, &tokens_path) || cauldron_core::is_symlink(&tokens_path) {
        return None;
    }
    let meta = std::fs::metadata(&tokens_path).ok()?;
    if !meta.is_file() || meta.len() > MAX_TOKENS_BYTES {
        return None;
    }
    let css = std::fs::read_to_string(&tokens_path).ok()?;
    let bg = extract_css_color(&css, "--cauldron-c-bg")?;
    let ink = extract_css_color(&css, "--cauldron-c-ink")?;
    let surface = extract_css_color(&css, "--cauldron-c-surface").unwrap_or_else(|| bg.clone());
    let primary = extract_css_color(&css, "--cauldron-c-primary").unwrap_or_else(|| ink.clone());
    let line = extract_css_color(&css, "--cauldron-c-line").unwrap_or_else(|| primary.clone());
    Some(ProjectPalette {
        bg,
        surface,
        ink,
        primary,
        line,
    })
}

/// Lists recent projects for the Project Home screen.
#[tauri::command]
pub fn cauldron_projects_home(state: State<'_, AppState>) -> Value {
    let lib = load_recents(&state.user_data_dir);
    let projects: Vec<Value> = lib
        .projects
        .into_iter()
        .map(|p| {
            let root_path = Path::new(&p.path);
            let missing = !root_path.is_dir();
            let prepared = !missing && detect_dependency_setup(root_path).has_astro_bin;
            let palette = if missing {
                None
            } else {
                read_project_palette(root_path)
            };
            json!({
                "path": p.path,
                "name": p.name,
                "addedAt": p.added_at,
                "lastOpenedAt": p.last_opened_at,
                "missing": missing,
                "prepared": prepared,
                "thumbnailUrl": Value::Null,
                "palette": palette,
            })
        })
        .collect();
    json!({
        "problem": lib.problem,
        "projects": projects,
    })
}

/// Opens a native OS folder picker to choose an existing Astro site folder.
#[tauri::command]
pub async fn cauldron_open_site_dialog(app: AppHandle) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Open Astro site folder")
        .blocking_pick_folder();
    Ok(match picked {
        Some(path) => match path.into_path() {
            Ok(pb) => json!({ "picked": pb.to_string_lossy() }),
            Err(err) => json!({
                "problem": "Could not read selected folder path.",
                "detail": err.to_string(),
            }),
        },
        None => json!({ "cancelled": true }),
    })
}

/// Opens a native OS folder picker for selecting a parent folder for a new site.
#[tauri::command]
pub async fn cauldron_choose_project_parent(app: AppHandle) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Choose folder for new site")
        .blocking_pick_folder();
    Ok(match picked {
        Some(path) => match path.into_path() {
            Ok(pb) => json!({ "cancelled": false, "path": pb.to_string_lossy() }),
            Err(_) => json!({ "cancelled": true, "path": Value::Null }),
        },
        None => json!({ "cancelled": true, "path": Value::Null }),
    })
}

/// Opens an Astro site at `root`, stops any previous dev server, and notifies the renderer.
#[tauri::command]
pub async fn cauldron_open_site(
    app: AppHandle,
    state: State<'_, AppState>,
    root: String,
) -> Result<Value, String> {
    let root_path = Path::new(&root);
    let setup = detect_dependency_setup(root_path);
    let detected = match detect_site(root_path) {
        Ok(site) => site,
        Err(err) => {
            return Ok(json!({
                "problem": err.to_string(),
                "detail": format!("Could not open Astro site at {root}"),
            }));
        }
    };

    if !setup.has_astro_bin {
        return Ok(json!({
            "needsPreparation": true,
            "problem": "Site dependencies are not installed yet.",
            "setup": setup,
        }));
    }

    state.shutdown().await;
    {
        let mut guard = state.inner.lock().await;
        close_all_previews(&app, &mut guard.compare_labels);
        guard.selection = None;
        guard.before_locs.clear();
        guard.history = cauldron_core::History::new();
    }
    let _ = app.emit_to(
        "main",
        "cauldron:preview",
        json!({ "running": false, "url": Value::Null }),
    );

    let site_root_path = PathBuf::from(&detected.root);
    let missing = find_missing_packages(&site_root_path);
    let site_json = site_to_json(&detected, &missing);
    let _ = add_recent(&state.user_data_dir, &site_root_path, &detected.name);
    let drafts = load_drafts(&state.user_data_dir, &detected.root);
    if let Some(ref problem) = drafts.problem {
        eprintln!("[drafts] {problem}");
        let _ = app.emit_to("main", "cauldron:problem", problem);
    }
    let direction = read_direction_summary(&site_root_path);

    let mut site_runs =
        cauldron_core::Runs::new(site_root_path.clone(), Some(&state.user_data_dir));
    let _ = site_runs.load();

    {
        let mut guard = state.inner.lock().await;
        guard.site = Some(detected);
        guard.runs = Some(site_runs);
        guard.problem = None;
    }

    let _ = app.emit_to(
        "main",
        "cauldron:site",
        json!({
            "site": site_json,
            "drafts": drafts.drafts,
            "direction": direction,
            "history": HistoryFlags::default(),
        }),
    );

    let preview_result = crate::commands::preview::start_preview_internal(&app, &state).await;
    if let Some(problem) = preview_result.get("problem").and_then(Value::as_str) {
        eprintln!("[site] Preview failed to start on open: {problem}");
        let _ = app.emit_to("main", "cauldron:problem", problem);
        return Ok(json!({
            "site": site_json,
            "problem": problem,
            "detail": preview_result.get("detail").cloned().unwrap_or(Value::Null),
        }));
    }

    Ok(json!({ "site": site_json }))
}

/// Returns the full current editor state snapshot for initial React hydration.
#[tauri::command]
pub async fn cauldron_site_state(state: State<'_, AppState>) -> Result<Value, String> {
    let guard = state.inner.lock().await;
    let (site_json, direction, drafts) = if let Some(ref site) = guard.site {
        let root_path = Path::new(&site.root);
        let missing = find_missing_packages(root_path);
        (
            Some(site_to_json(site, &missing)),
            read_direction_summary(root_path),
            load_drafts(&state.user_data_dir, &site.root).drafts,
        )
    } else {
        (None, None, Vec::new())
    };

    let h = guard.history.state();
    let status: Vec<String> = guard.status.iter().cloned().collect();
    Ok(json!({
        "site": site_json,
        "running": guard.server.is_some(),
        "url": guard.preview_url,
        "status": status,
        "problem": guard.problem,
        "direction": direction,
        "selection": guard.selection,
        "drafts": drafts,
        "history": {
            "canUndo": h.can_undo,
            "canRedo": h.can_redo,
        },
    }))
}

/// Lists available starter site templates (Penta and Sunday Table first, all 10 directions selectable).
#[tauri::command]
pub fn cauldron_starter_templates() -> Value {
    let items: Vec<Value> = cauldron_catalogue::starter_templates()
        .into_iter()
        .map(|tpl| {
            let preview_html = cauldron_catalogue::resolve_starter_direction(&tpl.id, None)
                .map_or_else(String::new, |dir| {
                    cauldron_catalogue::starter_preview_html(&tpl, &dir)
                });
            let mut val = serde_json::to_value(&tpl).unwrap_or_else(|_| json!({}));
            if let Some(obj) = val.as_object_mut() {
                obj.insert("previewHtml".to_string(), json!(preview_html));
            }
            val
        })
        .collect();
    Value::Array(items)
}

/// Payload for creating a new Astro site folder.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectPayload {
    /// Human-readable site name.
    pub name: String,
    /// Parent directory path.
    pub parent: String,
    /// Optional starter template ID.
    pub template: Option<String>,
    /// Optional design direction ID (any of the 10 directions).
    pub direction_id: Option<String>,
}

fn write_starter_contents(
    target: &Path,
    slug: &str,
    name: &str,
    template_id: &str,
    direction: Option<&cauldron_catalogue::DesignDirection>,
) -> Result<(), (String, String)> {
    let pkg_json = json!({
        "name": slug,
        "type": "module",
        "version": "0.1.0",
        "private": true,
        "scripts": {
            "dev": "astro dev",
            "build": "astro build",
            "preview": "astro preview"
        },
        "dependencies": {
            "astro": cauldron_catalogue::ASTRO_VERSION_TESTED
        }
    });
    let astro_config = "import { defineConfig } from 'astro/config';\n\n// https://astro.build/config\nexport default defineConfig({\n  build: {\n    inlineStylesheets: 'always',\n  },\n});\n";
    let tsconfig = "{\n  \"extends\": \"astro/tsconfigs/base\",\n  \"include\": [\".astro/types.d.ts\", \"**/*\"],\n  \"exclude\": [\"dist\"]\n}\n";
    let gitignore = "dist/\n.astro/\nnode_modules/\n.DS_Store\n";

    let base_write = create_file_atomic(
        &target.join("package.json"),
        &format!(
            "{}\n",
            serde_json::to_string_pretty(&pkg_json).unwrap_or_default()
        ),
    )
    .and_then(|()| create_file_atomic(&target.join("astro.config.mjs"), astro_config))
    .and_then(|()| create_file_atomic(&target.join("tsconfig.json"), tsconfig))
    .and_then(|()| create_file_atomic(&target.join(".gitignore"), gitignore));

    if let Err(err) = base_write {
        return Err((
            "Could not create starter site configuration files.".to_string(),
            err.to_string(),
        ));
    }

    for (rel_path, content) in cauldron_catalogue::starter_files(template_id, name) {
        let dest = target.join(&rel_path);
        if let Some(parent_dir) = dest.parent()
            && let Err(err) = std::fs::create_dir_all(parent_dir)
        {
            return Err((
                format!("Could not create folder for starter file `{rel_path}`."),
                err.to_string(),
            ));
        }
        if let Err(err) = create_file_atomic(&dest, &content) {
            return Err((
                format!("Could not write starter file `{rel_path}`."),
                err.to_string(),
            ));
        }
    }

    if let Some(dir) = direction
        && let Err(err) = write_direction(target, dir)
    {
        return Err((
            "Could not write starter design direction files.".to_string(),
            err.to_string(),
        ));
    }

    Ok(())
}

/// Scaffolds a full portable Astro 7.4.7 site folder with any of the 10 design directions.
pub(crate) fn scaffold_project(user_data_dir: &Path, payload: &CreateProjectPayload) -> Value {
    if let Err(err) = validate_project_name(&payload.name) {
        return json!({
            "problem": err.to_string(),
            "detail": "Choose a plain folder name without path separators.",
        });
    }

    let parent_trimmed = payload.parent.trim();
    let parent_path = Path::new(parent_trimmed);
    if parent_trimmed.is_empty() || !parent_path.is_dir() {
        return json!({
            "problem": "The chosen location is not an existing folder.",
            "detail": payload.parent,
        });
    }

    let slug = package_slug(&payload.name);
    let target = parent_path.join(&slug);
    if let Err(err) = std::fs::create_dir(&target) {
        if err.kind() == std::io::ErrorKind::AlreadyExists {
            return json!({
                "problem": "A folder with that name already exists.",
                "detail": target.to_string_lossy(),
            });
        }
        eprintln!(
            "[site] Could not create project folder `{}`: {err}",
            target.display()
        );
        return json!({
            "problem": "Could not create the project folder.",
            "detail": err.to_string(),
        });
    }

    let template_id = payload.template.as_deref().unwrap_or("penta");
    let direction =
        cauldron_catalogue::resolve_starter_direction(template_id, payload.direction_id.as_deref());

    if let Err((problem, detail)) = write_starter_contents(
        &target,
        &slug,
        &payload.name,
        template_id,
        direction.as_ref(),
    ) {
        let _ = std::fs::remove_dir_all(&target);
        eprintln!("[site] {problem} ({detail})");
        return json!({
            "problem": problem,
            "detail": detail,
        });
    }

    if let Err(err) = add_recent(user_data_dir, &target, &payload.name) {
        eprintln!("[site] Could not add new project to recents: {err}");
    }

    json!({
        "ok": true,
        "project": {
            "root": target.to_string_lossy(),
            "name": payload.name,
            "astroVersion": cauldron_catalogue::ASTRO_VERSION_TESTED,
            "slug": slug,
        }
    })
}

/// Scaffolds a full portable Astro 7.4.7 site folder with any of the 10 design directions.
#[tauri::command]
pub fn cauldron_create_project(state: State<'_, AppState>, payload: CreateProjectPayload) -> Value {
    scaffold_project(&state.user_data_dir, &payload)
}

/// Removes a project path from the recent projects list.
#[tauri::command]
pub fn cauldron_remove_recent(state: State<'_, AppState>, project_path: String) -> Value {
    match remove_recent(&state.user_data_dir, Path::new(&project_path)) {
        Ok(_) => json!({ "ok": true }),
        Err(err) => json!({ "ok": false, "problem": err.to_string() }),
    }
}

/// Detects package manager, lockfile, and missing packages for `root`.
#[tauri::command]
pub fn cauldron_detect_dependencies(root: String) -> Value {
    let root_path = Path::new(&root);
    let setup = detect_dependency_setup(root_path);
    match detect_site(root_path) {
        Ok(site) => {
            let missing = find_missing_packages(Path::new(&site.root));
            json!({
                "site": site_to_json(&site, &missing),
                "problem": Value::Null,
                "setup": setup,
            })
        }
        Err(err) => json!({
            "site": Value::Null,
            "problem": err.to_string(),
            "setup": setup,
        }),
    }
}

/// Prepares (installs) dependencies for `root` using the detected package manager.
#[derive(Debug)]
enum CancellableOutput {
    Completed {
        status: std::process::ExitStatus,
        stderr: Vec<u8>,
    },
    Cancelled,
}

async fn run_cancellable_command(
    cmd: &str,
    args: &[String],
    cwd: &Path,
    mut cancel_rx: tokio::sync::oneshot::Receiver<()>,
) -> Result<CancellableOutput, std::io::Error> {
    use std::process::Stdio;
    use tokio::io::AsyncReadExt as _;

    let mut child = cauldron_quality::spawn_tool_command(Path::new(cmd), args, |command| {
        command
            .current_dir(cwd)
            .env("PATH", cauldron_quality::child_path_for_tools())
            .env("FORCE_COLOR", "0")
            .env("NO_COLOR", "1")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        #[cfg(unix)]
        command.process_group(0);
    })?;
    let pid = child.id();

    let stdout_handle = child.stdout.take().map(|mut stdout| {
        tokio::spawn(async move {
            let mut buf = Vec::new();
            let _ = stdout.read_to_end(&mut buf).await;
            buf
        })
    });
    let stderr_handle = child.stderr.take().map(|mut stderr| {
        tokio::spawn(async move {
            let mut buf = Vec::new();
            let _ = stderr.read_to_end(&mut buf).await;
            buf
        })
    });

    let wait_res = tokio::select! {
        status = child.wait() => Ok(status?),
        _ = &mut cancel_rx => Err(()),
    };

    if let Ok(status) = wait_res {
        let out_abort = stdout_handle
            .as_ref()
            .map(tokio::task::JoinHandle::abort_handle);
        let err_abort = stderr_handle
            .as_ref()
            .map(tokio::task::JoinHandle::abort_handle);
        let drain_fut = async move {
            if let Some(h) = stdout_handle {
                let _ = h.await;
            }
            match stderr_handle {
                Some(h) => h.await.unwrap_or_default(),
                None => Vec::new(),
            }
        };
        let stderr_res = tokio::select! {
            stderr = drain_fut => Ok(stderr),
            _ = &mut cancel_rx => Err(()),
        };
        if let Ok(stderr) = stderr_res {
            Ok(CancellableOutput::Completed { status, stderr })
        } else {
            if let Some(p) = pid {
                cauldron_quality::kill_process_group(p, std::time::Duration::from_secs(2)).await;
            }
            if let Some(a) = out_abort {
                a.abort();
            }
            if let Some(a) = err_abort {
                a.abort();
            }
            Ok(CancellableOutput::Cancelled)
        }
    } else {
        if let Some(p) = pid {
            cauldron_quality::kill_process_group(p, std::time::Duration::from_secs(2)).await;
        }
        let _ = child.kill().await;
        let _ = child.wait().await;
        if let Some(h) = stdout_handle {
            h.abort();
        }
        if let Some(h) = stderr_handle {
            h.abort();
        }
        Ok(CancellableOutput::Cancelled)
    }
}

#[tauri::command]
pub async fn cauldron_prepare_dependencies(
    app: AppHandle,
    state: State<'_, AppState>,
    root: String,
) -> Result<Value, String> {
    let root_path = Path::new(&root);
    let plan = plan_prepare_dependencies(root_path, None);
    if !plan.ok {
        let problem = plan
            .problem
            .unwrap_or_else(|| "Could not plan dependency installation.".to_string());
        let _ = app.emit_to(
            "main",
            "cauldron:prepare-progress",
            json!({ "root": root, "type": "done", "ok": false, "problem": problem, "detail": plan.detail }),
        );
        return Ok(json!({ "ok": false, "problem": problem }));
    }

    let Some(cmd) = plan.cmd else {
        return Ok(json!({ "ok": false, "problem": "Package manager binary missing." }));
    };

    let _ = app.emit_to(
        "main",
        "cauldron:prepare-progress",
        json!({ "root": root, "type": "progress", "text": format!("Running {cmd} {}...", plan.args.join(" ")) }),
    );

    let (cancel_tx, cancel_rx) = tokio::sync::oneshot::channel();
    {
        let mut guard = state.inner.lock().await;
        if let Some(prev) = guard.prepare_cancel.replace(cancel_tx) {
            let _ = prev.send(());
        }
    }

    let output = run_cancellable_command(&cmd, &plan.args, root_path, cancel_rx).await;

    {
        let mut guard = state.inner.lock().await;
        guard.prepare_cancel = None;
    }

    Ok(match output {
        Ok(CancellableOutput::Completed { status, .. }) if status.success() => {
            let _ = app.emit_to(
                "main",
                "cauldron:prepare-progress",
                json!({ "root": root, "type": "done", "ok": true, "detail": "Dependencies installed." }),
            );
            json!({ "ok": true })
        }
        Ok(CancellableOutput::Cancelled) => {
            let problem = "Dependency installation was cancelled.".to_string();
            let _ = app.emit_to(
                "main",
                "cauldron:prepare-progress",
                json!({ "root": root, "type": "done", "ok": false, "problem": problem, "detail": "" }),
            );
            json!({ "ok": false, "cancelled": true, "problem": problem })
        }
        Ok(CancellableOutput::Completed { stderr, .. }) => {
            let err_text = String::from_utf8_lossy(&stderr).trim().to_string();
            let problem = if err_text.is_empty() {
                "Dependency installation failed.".to_string()
            } else {
                err_text
            };
            let _ = app.emit_to(
                "main",
                "cauldron:prepare-progress",
                json!({ "root": root, "type": "done", "ok": false, "problem": problem }),
            );
            json!({ "ok": false, "problem": problem })
        }
        Err(err) => {
            let problem = format!("Failed to spawn package manager: {err}");
            let _ = app.emit_to(
                "main",
                "cauldron:prepare-progress",
                json!({ "root": root, "type": "done", "ok": false, "problem": problem }),
            );
            json!({ "ok": false, "problem": problem })
        }
    })
}

/// Cancels an active dependency preparation process if one is running.
#[tauri::command]
pub async fn cauldron_prepare_cancel(state: State<'_, AppState>) -> Result<bool, String> {
    let tx = state.inner.lock().await.prepare_cancel.take();
    if let Some(cancel) = tx {
        let _ = cancel.send(());
        Ok(true)
    } else {
        Ok(false)
    }
}

/// Installs missing npm packages detected in the currently open site.
#[tauri::command]
pub async fn cauldron_install_missing_packages(
    state: State<'_, AppState>,
    packages: Option<Vec<String>>,
) -> Result<Value, String> {
    let site_root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(root) = site_root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };

    let targets = packages.unwrap_or_else(|| find_missing_packages(&root));
    let plan = plan_missing_package_install(&root, &targets, None);
    let Some(cmd) = plan.cmd else {
        return Ok(json!({ "ok": false, "problem": plan.problem }));
    };

    let (cancel_tx, cancel_rx) = tokio::sync::oneshot::channel();
    {
        let mut guard = state.inner.lock().await;
        if let Some(prev) = guard.install_packages_cancel.replace(cancel_tx) {
            let _ = prev.send(());
        }
    }

    let output = run_cancellable_command(&cmd, &plan.args, &root, cancel_rx).await;

    {
        let mut guard = state.inner.lock().await;
        guard.install_packages_cancel = None;
    }

    Ok(match output {
        Ok(CancellableOutput::Completed { status, .. }) if status.success() => {
            let refreshed = detect_site(&root).ok().map(|s| {
                let missing = find_missing_packages(Path::new(&s.root));
                site_to_json(&s, &missing)
            });
            json!({
                "ok": true,
                "manager": format!("{:?}", plan.manager).to_ascii_lowercase(),
                "site": refreshed,
            })
        }
        Ok(CancellableOutput::Cancelled) => json!({
            "ok": false,
            "cancelled": true,
            "problem": "Package installation was cancelled.",
        }),
        Ok(CancellableOutput::Completed { stderr, .. }) => json!({
            "ok": false,
            "problem": "Package installation failed.",
            "log": String::from_utf8_lossy(&stderr).to_string(),
        }),
        Err(err) => json!({
            "ok": false,
            "problem": format!("Could not run package installer: {err}"),
        }),
    })
}

/// Cancels an active missing-package install process if one is running.
#[tauri::command]
pub async fn cauldron_install_packages_cancel(state: State<'_, AppState>) -> Result<bool, String> {
    let tx = state.inner.lock().await.install_packages_cancel.take();
    if let Some(cancel) = tx {
        let _ = cancel.send(());
        Ok(true)
    } else {
        Ok(false)
    }
}

/// Payload for creating a new Astro page under `src/pages/`.
#[derive(Debug, Deserialize)]
pub struct NewPagePayload {
    /// Route slug (e.g. `"about"` or `"blog/hello"`).
    pub path: String,
    /// Page title.
    pub title: String,
}

/// Creates a new `.astro` page via `cauldron-edit`'s validated action pipeline.
#[tauri::command]
fn create_new_page_in_site(root: &Path, server_url: Option<&str>, page: &NewPagePayload) -> Value {
    let normalized = page
        .path
        .trim()
        .trim_start_matches('/')
        .trim_end_matches(".astro")
        .to_string();
    let res = cauldron_edit::run_action(
        root,
        &cauldron_edit::ActionRequest::CreatePage {
            page: normalized,
            title: page.title.clone(),
        },
    );
    if !res.ok {
        return json!({
            "ok": false,
            "problem": res.problem.unwrap_or_else(|| "Could not create page.".to_string()),
        });
    }
    let rel = res
        .data
        .as_ref()
        .and_then(|d| d.get("file"))
        .and_then(Value::as_str)
        .unwrap_or_default();
    let route = res
        .data
        .as_ref()
        .and_then(|d| d.get("page"))
        .and_then(Value::as_str)
        .unwrap_or("/");
    let abs_file = root.join(rel);
    let url = server_url.map(|base| format!("{}{route}", base.trim_end_matches('/')));
    json!({
        "ok": true,
        "file": abs_file.to_string_lossy(),
        "url": url,
    })
}

#[tauri::command]
pub async fn cauldron_new_page(
    state: State<'_, AppState>,
    page: NewPagePayload,
) -> Result<Value, String> {
    let (site_root, server_url) = {
        let guard = state.inner.lock().await;
        (
            guard.site.as_ref().map(|s| PathBuf::from(&s.root)),
            guard.server.as_ref().map(|s| s.url.clone()),
        )
    };
    let Some(root) = site_root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    Ok(create_new_page_in_site(&root, server_url.as_deref(), &page))
}

/// Test-only preview introspection command; only answers when `CAULDRON_BACKGROUND_TEST=1`.
#[tauri::command]
pub fn cauldron_test_preview_introspect() -> Value {
    if std::env::var("CAULDRON_BACKGROUND_TEST").as_deref() == Ok("1") {
        json!({ "ok": true, "shell": "tauri-v2" })
    } else {
        Value::Null
    }
}

/// Opens a validated `http://` or `https://` URL in the user's default OS browser.
#[tauri::command]
pub fn cauldron_open_external(app: AppHandle, url: String) -> Value {
    use tauri_plugin_opener::OpenerExt;
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return json!({
            "ok": false,
            "problem": "Only http:// and https:// URLs can be opened externally.",
        });
    }
    match app.opener().open_url(trimmed, None::<&str>) {
        Ok(()) => json!({ "ok": true }),
        Err(err) => json!({ "ok": false, "problem": err.to_string() }),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "cauldron-site-test-{label}-{}",
                uuid::Uuid::new_v4()
            ));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn scaffolds_penta_starter_with_direction() {
        let tmp = TempDirGuard::new("penta");
        let parent = tmp.path().join("projects");
        let user_data = tmp.path().join("user-data");
        std::fs::create_dir_all(&parent).unwrap();
        std::fs::create_dir_all(&user_data).unwrap();

        let payload = CreateProjectPayload {
            name: "My Penta Site".to_string(),
            parent: parent.to_string_lossy().into_owned(),
            template: Some("penta".to_string()),
            direction_id: Some("the-edit".to_string()),
        };

        let result = scaffold_project(&user_data, &payload);
        assert_eq!(
            result.get("ok").and_then(Value::as_bool),
            Some(true),
            "{result}"
        );

        let target = parent.join("my-penta-site");
        assert!(target.join("package.json").is_file());
        assert!(target.join("astro.config.mjs").is_file());
        assert!(target.join("tsconfig.json").is_file());
        assert!(target.join(".gitignore").is_file());
        assert!(target.join("src/pages/index.astro").is_file());
        assert!(target.join("cauldron/design.json").is_file());
        assert!(target.join("cauldron/tokens.css").is_file());
    }

    #[test]
    fn scaffolds_sunday_table_starter_with_nested_files() {
        let tmp = TempDirGuard::new("sunday-table");
        let parent = tmp.path().join("projects");
        let user_data = tmp.path().join("user-data");
        std::fs::create_dir_all(&parent).unwrap();
        std::fs::create_dir_all(&user_data).unwrap();

        let payload = CreateProjectPayload {
            name: "Sunday Table Test".to_string(),
            parent: parent.to_string_lossy().into_owned(),
            template: Some("sunday-table".to_string()),
            direction_id: Some("long-lunch".to_string()),
        };

        let result = scaffold_project(&user_data, &payload);
        assert_eq!(
            result.get("ok").and_then(Value::as_bool),
            Some(true),
            "{result}"
        );

        let target = parent.join("sunday-table-test");
        assert!(target.join("package.json").is_file());
        assert!(target.join("src/pages/index.astro").is_file());
        assert!(target.join("cauldron/design.json").is_file());
        assert!(target.join("cauldron/tokens.css").is_file());

        let expected = cauldron_catalogue::starter_files("sunday-table", &payload.name);
        assert!(
            expected.keys().any(|k| k.contains('/')),
            "expected nested starter files"
        );
        for rel in expected.keys() {
            assert!(target.join(rel).is_file(), "missing starter file {rel}");
        }
    }

    #[test]
    fn rejects_empty_or_missing_parent_directory() {
        let tmp = TempDirGuard::new("missing-parent");
        let user_data = tmp.path().join("user-data");
        std::fs::create_dir_all(&user_data).unwrap();

        for bad_parent in [
            String::new(),
            "   ".to_string(),
            tmp.path()
                .join("does-not-exist")
                .to_string_lossy()
                .into_owned(),
        ] {
            let payload = CreateProjectPayload {
                name: "Valid Name".to_string(),
                parent: bad_parent,
                template: Some("penta".to_string()),
                direction_id: None,
            };
            let result = scaffold_project(&user_data, &payload);
            assert_eq!(result.get("ok").and_then(Value::as_bool), None, "{result}");
            assert_eq!(
                result.get("problem").and_then(Value::as_str),
                Some("The chosen location is not an existing folder."),
                "{result}"
            );
        }
    }

    #[test]
    fn rejects_existing_target_without_modifying_it() {
        let tmp = TempDirGuard::new("existing-target");
        let parent = tmp.path().join("projects");
        let user_data = tmp.path().join("user-data");
        let existing = parent.join("already-here");
        std::fs::create_dir_all(&existing).unwrap();
        std::fs::create_dir_all(&user_data).unwrap();
        let sentinel = existing.join("keep.txt");
        std::fs::write(&sentinel, "precious").unwrap();

        let payload = CreateProjectPayload {
            name: "Already Here".to_string(),
            parent: parent.to_string_lossy().into_owned(),
            template: Some("penta".to_string()),
            direction_id: None,
        };
        let result = scaffold_project(&user_data, &payload);
        assert_eq!(result.get("ok").and_then(Value::as_bool), None, "{result}");
        assert_eq!(
            result.get("problem").and_then(Value::as_str),
            Some("A folder with that name already exists."),
            "{result}"
        );
        assert_eq!(std::fs::read_to_string(&sentinel).unwrap(), "precious");
    }

    #[tokio::test]
    async fn cancels_running_child_command() {
        let tmp = TempDirGuard::new("cancel-cmd");
        let (tx, rx) = tokio::sync::oneshot::channel();
        let dir = tmp.path().to_path_buf();
        let handle = tokio::spawn(async move {
            run_cancellable_command("sleep", &["30".to_string()], &dir, rx).await
        });
        tokio::time::sleep(std::time::Duration::from_millis(120)).await;
        assert!(tx.send(()).is_ok());
        let res = tokio::time::timeout(std::time::Duration::from_secs(5), handle)
            .await
            .expect("cancel must terminate promptly")
            .expect("join")
            .expect("command result");
        assert!(matches!(res, CancellableOutput::Cancelled));
    }

    #[test]
    fn creates_nested_page_with_escaped_title() {
        let tmp = TempDirGuard::new("nested-page");
        let res = create_new_page_in_site(
            tmp.path(),
            Some("http://127.0.0.1:4321"),
            &NewPagePayload {
                path: "blog/launch".to_string(),
                title: "Pricing {plans} \"Pro\"".to_string(),
            },
        );
        assert_eq!(res.get("ok").and_then(Value::as_bool), Some(true), "{res}");
        assert_eq!(
            res.get("url").and_then(Value::as_str),
            Some("http://127.0.0.1:4321/blog/launch")
        );
        let content =
            std::fs::read_to_string(tmp.path().join("src/pages/blog/launch.astro")).unwrap();
        assert!(
            content.contains("const pageTitle = \"Pricing {plans} \\\"Pro\\\"\";"),
            "{content}"
        );
    }

    #[test]
    fn reads_project_palette_from_design_json_then_tokens_css_and_rejects_unsafe_colors() {
        let missing = TempDirGuard::new("palette-none");
        assert_eq!(read_project_palette(missing.path()), None);

        // From cauldron/tokens.css fallback.
        let tokens_only = TempDirGuard::new("palette-tokens");
        std::fs::create_dir_all(tokens_only.path().join("cauldron")).unwrap();
        std::fs::write(
            tokens_only.path().join("cauldron/tokens.css"),
            ":root {\n  --cauldron-c-bg: #f8f4e9;\n  --cauldron-c-ink: rgb(42, 23, 18);\n  --cauldron-c-primary: #b84b30;\n}\n",
        )
        .unwrap();
        let from_css = read_project_palette(tokens_only.path()).unwrap();
        assert_eq!(from_css.bg, "#f8f4e9");
        assert_eq!(from_css.surface, "#f8f4e9");
        assert_eq!(from_css.ink, "rgb(42, 23, 18)");
        assert_eq!(from_css.primary, "#b84b30");
        assert_eq!(from_css.line, "#b84b30");

        // Unsafe color injection rejected.
        let unsafe_css = TempDirGuard::new("palette-unsafe");
        std::fs::create_dir_all(unsafe_css.path().join("cauldron")).unwrap();
        std::fs::write(
            unsafe_css.path().join("cauldron/tokens.css"),
            ":root { --cauldron-c-bg: url(https://evil); --cauldron-c-ink: #111; }",
        )
        .unwrap();
        assert_eq!(read_project_palette(unsafe_css.path()), None);

        // From cauldron/design.json takes priority.
        let with_dir = TempDirGuard::new("palette-dir");
        let dir = cauldron_catalogue::find_direction("clear-ground")
            .unwrap()
            .unwrap();
        cauldron_core::write_direction(with_dir.path(), &dir).unwrap();
        let from_dir = read_project_palette(with_dir.path()).unwrap();
        assert_eq!(from_dir.bg, dir.colours["bg"]);
        assert_eq!(from_dir.ink, dir.colours["ink"]);
        assert_eq!(from_dir.primary, dir.colours["primary"]);
    }
}
