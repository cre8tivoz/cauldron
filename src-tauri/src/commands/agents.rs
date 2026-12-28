//! Agent drivers, loopback MCP server lifecycle, tracked Runs, checked actions,
//! and OS Keychain-backed BYOK (`OpenRouter` / `OpenAI` / `Ollama`) commands.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use cauldron_agent::{
    AgentEvent, AgentTool, AiFailureKind, AiProvider, CliAgentOptions, McpConnection,
    ModelTestResult, OpenRouterRequest, PromptContext, RETIRED_ANTHROPIC_MESSAGE, build_prompt,
    create_hermes_cauldron_profile, hermes_profile_status, key_history_key, run_cli_agent,
    run_openrouter_agent, test_model, trim_history,
};
use cauldron_core::{
    CssRuleChange, FileOwnership, FileStatus, FinishOptions, HighlightedPart, OtherChangedPage,
    Run, RunStatus, Runs, read_direction,
};
use cauldron_edit::{ActionRequest, ActionResult, run_action};
use cauldron_mcp::{
    McpCallbacks, PageElement, action_catalogue, compare_css_rules, compare_snapshots,
    highlights_for, other_changed_pages, start_mcp_server, to_action_request, tools_for,
};
use cauldron_quality::run_static_quality_audit;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::preview::{
    PREVIEW_LABEL, build_highlight_script, collect_preview_locs, reload_preview_and_wait,
};
use crate::state::{ActiveAgent, AppState, read_direction_summary};

fn parse_tool(raw: &str) -> AgentTool {
    match raw.trim().to_ascii_lowercase().as_str() {
        "codex" => AgentTool::Codex,
        "hermes" => AgentTool::Hermes,
        "key" | "openrouter" | "open-router" | "byok" => AgentTool::OpenRouter,
        "claude" | "claude-code" => AgentTool::Claude,
        _ => AgentTool::Antigravity,
    }
}

fn parse_provider(raw: &str) -> Option<AiProvider> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "openrouter" => Some(AiProvider::Openrouter),
        "ollama" => Some(AiProvider::Ollama),
        "openai" => Some(AiProvider::Openai),
        "anthropic" => Some(AiProvider::Anthropic),
        _ => None,
    }
}

fn current_preview_page(preview_url: Option<&str>) -> String {
    let Some(raw) = preview_url else {
        return "/".to_string();
    };
    url::Url::parse(raw).map_or_else(|_| "/".to_string(), |u| u.path().to_string())
}

fn is_style_diff_file(file: &str) -> bool {
    Path::new(file)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| {
            e.eq_ignore_ascii_case("css")
                || e.eq_ignore_ascii_case("pcss")
                || e.eq_ignore_ascii_case("scss")
                || e.eq_ignore_ascii_case("astro")
        })
}

fn compute_run_comparison(
    runs: &Runs,
    run: &Run,
    before_locs: Option<&[PageElement]>,
    after_locs: Option<&[PageElement]>,
    current_preview_url: &str,
) -> (
    Vec<HighlightedPart>,
    Vec<CssRuleChange>,
    Vec<OtherChangedPage>,
) {
    let owned_files: Vec<String> = run
        .files
        .iter()
        .filter(|f| f.ownership != FileOwnership::Outside)
        .map(|f| f.file.clone())
        .collect();
    let highlighted = match (before_locs, after_locs) {
        (Some(before), Some(after)) => {
            highlights_for(&compare_snapshots(before, after, &owned_files))
        }
        _ => Vec::new(),
    };

    let mut css_changes = Vec::new();
    for rf in &run.files {
        if rf.ownership == FileOwnership::Outside || !is_style_diff_file(&rf.file) {
            continue;
        }
        let (before_txt, after_txt) = runs.read_change_text(rf);
        if before_txt.is_some() || after_txt.is_some() {
            css_changes.extend(compare_css_rules(
                &rf.file,
                before_txt.as_deref().unwrap_or(""),
                after_txt.as_deref().unwrap_or(""),
            ));
        }
    }

    let all_changed: Vec<(String, bool)> = run
        .files
        .iter()
        .map(|f| (f.file.clone(), f.status == FileStatus::Removed))
        .collect();
    let other_pages = other_changed_pages(&all_changed, current_preview_url);

    (highlighted, css_changes, other_pages)
}

fn run_to_ui_json(run: &Run, can_undo: bool, current_page: &str) -> Value {
    let files: Vec<String> = run
        .files
        .iter()
        .filter(|f| f.status != FileStatus::Removed)
        .map(|f| f.file.clone())
        .collect();
    let deleted_files: Vec<String> = run
        .files
        .iter()
        .filter(|f| f.status == FileStatus::Removed)
        .map(|f| f.file.clone())
        .collect();
    let all_changed: Vec<(String, bool)> = run
        .files
        .iter()
        .map(|f| (f.file.clone(), f.status == FileStatus::Removed))
        .collect();
    let other_pages = other_changed_pages(&all_changed, current_page);

    json!({
        "id": run.id,
        "tool": run.tool,
        "prompt": run.prompt,
        "status": run.status,
        "note": run.note,
        "startedAt": run.started_at,
        "finishedAt": run.finished_at,
        "files": files,
        "deletedFiles": deleted_files,
        "directEdits": run.direct_edits,
        "problems": run.problems,
        "undoAvailable": can_undo,
        "highlighted": run.highlighted,
        "cssChanges": run.css_changes,
        "otherPages": other_pages,
    })
}

fn record_checked_file_if_mutated(state: &AppState, site_root: &Path, result: &ActionResult) {
    if !result.ok {
        return;
    }
    let Some(write) = result.write.as_ref() else {
        return;
    };
    let rel = Path::new(&write.file)
        .strip_prefix(site_root)
        .ok()
        .unwrap_or_else(|| Path::new(&write.file))
        .to_string_lossy()
        .replace('\\', "/");
    if let Ok(mut guard) = state.inner.try_lock() {
        guard.active_checked_files.insert(rel);
    }
}

/// Ensures the per-site loopback MCP server is running and returns its connection info.
async fn ensure_mcp_server(state: &AppState) -> Result<McpConnection, String> {
    let (site_root, site_name, existing) = {
        let guard = state.inner.lock().await;
        let Some(site) = guard.site.as_ref() else {
            return Err("No site is currently open.".to_string());
        };
        let existing = if guard.mcp_root.as_deref() == Some(site.root.as_str()) {
            guard.mcp.as_ref().map(|h| McpConnection {
                url: h.url.clone(),
                code: h.code.clone(),
            })
        } else {
            None
        };
        (site.root.clone(), site.name.clone(), existing)
    };

    if let Some(conn) = existing {
        return Ok(conn);
    }

    let root_path = PathBuf::from(&site_root);
    let state_for_action = state.clone();
    let root_for_action = root_path.clone();
    let state_for_selection = state.clone();
    let root_for_design = root_path.clone();
    let state_for_quality = state.clone();
    let root_for_quality = root_path.clone();

    let callbacks = McpCallbacks {
        site_name,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        user_data_dir: Some(state.user_data_dir.clone()),
        run_action: Arc::new(move |req| {
            let res = run_action(&root_for_action, &req);
            record_checked_file_if_mutated(&state_for_action, &root_for_action, &res);
            res
        }),
        read_selection: Arc::new(move || {
            state_for_selection
                .inner
                .try_lock()
                .ok()
                .and_then(|g| g.selection.clone())
                .and_then(|s| serde_json::to_value(s).ok())
                .unwrap_or(Value::Null)
        }),
        read_design: Arc::new(move || {
            read_direction_summary(&root_for_design).unwrap_or(Value::Null)
        }),
        quality_run: Arc::new(move |pages| {
            let st = state_for_quality.clone();
            let rp = root_for_quality.clone();
            Box::pin(async move {
                let _gate = st.quality_gate.lock().await;
                let dir = read_direction(&rp).direction;
                let report = run_static_quality_audit(&rp, dir.as_ref(), pages.as_deref()).await;
                serde_json::to_value(&report).map_err(|e| e.to_string())
            })
        }),
    };

    let handle = start_mcp_server(callbacks)
        .await
        .map_err(|e| e.to_string())?;
    let conn = McpConnection {
        url: handle.url.clone(),
        code: handle.code.clone(),
    };
    let old_mcp = {
        let mut guard = state.inner.lock().await;
        guard.mcp_root = Some(site_root);
        guard.mcp.replace(handle)
    };
    if let Some(prev) = old_mcp {
        prev.close();
    }
    Ok(conn)
}

fn emit_agent_event_to_ui(app: &AppHandle, event: &AgentEvent) {
    let payload = match event {
        // Security boundary: never forward raw session/conversation IDs to the renderer.
        AgentEvent::Session { .. } => json!({ "type": "session" }),
        AgentEvent::Text { text, delta } => {
            if let Some(d) = delta {
                json!({ "type": "text", "text": text, "delta": d })
            } else {
                json!({ "type": "text", "text": text })
            }
        }
        AgentEvent::Tool { name, paths } => {
            if let Some(p) = paths {
                json!({ "type": "tool", "name": name, "paths": p })
            } else {
                json!({ "type": "tool", "name": name })
            }
        }
        AgentEvent::Status { text } => json!({ "type": "status", "text": text }),
        AgentEvent::Done { text } => json!({ "type": "done", "text": text }),
        AgentEvent::Error { text } => json!({ "type": "error", "text": text }),
    };
    let _ = app.emit_to("main", "cauldron:agent-event", payload);
}

async fn attach_run_comparison(
    app: &AppHandle,
    state: &AppState,
    run: Run,
    before_locs: Option<Vec<PageElement>>,
    reload_labels: &[String],
    current_page: &str,
) -> Run {
    if run.files.is_empty() {
        return run;
    }
    reload_preview_and_wait(app, state, reload_labels).await;
    let after_locs = match collect_preview_locs(app, state).await {
        Ok(locs) => Some(locs),
        Err(err) => {
            eprintln!(
                "[agents] Could not snapshot preview DOM after run {}: {err}",
                run.id
            );
            None
        }
    };

    let mut guard = state.inner.lock().await;
    let Some(runs) = guard.runs.as_mut() else {
        return run;
    };
    let (highlighted, css_changes, other_pages) = compute_run_comparison(
        runs,
        &run,
        before_locs.as_deref(),
        after_locs.as_deref(),
        current_page,
    );
    match runs.set_comparison(&run.id, highlighted, css_changes, other_pages) {
        Ok(updated) => updated,
        Err(err) => {
            eprintln!(
                "[agents] Could not persist comparison for run {}: {err}",
                run.id
            );
            run
        }
    }
}

async fn finalize_run_and_notify(
    app: &AppHandle,
    state: &AppState,
    run_id: &str,
    failed: bool,
    note: String,
) {
    let (finished, before_locs, reload_labels, current_page, finish_err) = {
        let mut guard = state.inner.lock().await;
        if let Some(runs) = guard.runs.as_ref()
            && let Some(existing) = runs.get(run_id)
            && existing.status != RunStatus::Running
        {
            // If this run is still reserved as active (e.g. a BYOK task was aborted
            // while awaiting preview comparison after Runs::finish), still emit
            // completion and release active_run_id/active_agent cleanly.
            let was_active = guard.active_run_id.as_deref() == Some(run_id);
            let existing_note = existing.note.clone();
            if was_active {
                guard.active_run_id = None;
                guard.active_agent = None;
            }
            drop(guard);
            if was_active {
                let _ = app.emit_to(
                    "main",
                    "cauldron:agent-done",
                    json!({ "runId": run_id, "note": existing_note }),
                );
            }
            return;
        }
        let checked = std::mem::take(&mut guard.active_checked_files);
        let before_locs = guard.before_locs.remove(run_id);
        let started_at = guard
            .runs
            .as_ref()
            .and_then(|runs| runs.get(run_id))
            .map(|r| r.started_at);
        let outside_writes = started_at
            .map(|ts| guard.history.written_since(ts))
            .unwrap_or_default();
        let opts = FinishOptions {
            status: Some(if failed {
                RunStatus::Failed
            } else {
                RunStatus::Finished
            }),
            note: note.clone(),
            problems: if failed {
                vec![note.clone()]
            } else {
                Vec::new()
            },
            checked_files: if checked.is_empty() {
                None
            } else {
                Some(checked)
            },
            outside_writes,
            ..FinishOptions::default()
        };
        let (finished, finish_err) = match guard.runs.as_mut() {
            Some(runs) => match runs.finish(run_id, opts) {
                Ok(run) => (Some(run), None),
                Err(err) => (None, Some(err.to_string())),
            },
            None => (None, None),
        };
        let labels = guard.compare_labels.clone();
        let current_page = current_preview_page(guard.preview_url.as_deref());
        (finished, before_locs, labels, current_page, finish_err)
    };

    if let Some(err) = finish_err {
        let msg = format!("Could not persist finished run {run_id}: {err}");
        eprintln!("[agents] {msg}");
        let _ = app.emit_to("main", "cauldron:problem", msg);
    }

    if let Some(run) = finished {
        let run =
            attach_run_comparison(app, state, run, before_locs, &reload_labels, &current_page)
                .await;
        let _ = app.emit_to(
            "main",
            "cauldron:agent-done",
            json!({ "runId": run.id, "note": run.note }),
        );
    } else {
        let _ = app.emit_to(
            "main",
            "cauldron:agent-done",
            json!({ "runId": run_id, "note": note }),
        );
    }

    let mut guard = state.inner.lock().await;
    if guard.active_run_id.as_deref() == Some(run_id) {
        guard.active_run_id = None;
        guard.active_agent = None;
    }
}

/// Lists tracked agent runs for the open site, newest first.
#[tauri::command]
pub async fn cauldron_runs(state: State<'_, AppState>) -> Result<Value, String> {
    let guard = state.inner.lock().await;
    let current_page = current_preview_page(guard.preview_url.as_deref());
    let Some(runs) = guard.runs.as_ref() else {
        return Ok(json!([]));
    };
    let items: Vec<Value> = runs
        .list()
        .iter()
        .map(|run| run_to_ui_json(run, runs.can_undo(&run.id), &current_page))
        .collect();
    Ok(Value::Array(items))
}

/// Starts a tracked agent run manually.
#[tauri::command]
pub async fn cauldron_run_start(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: Value,
) -> Result<Value, String> {
    let tool = payload
        .get("tool")
        .and_then(Value::as_str)
        .unwrap_or("antigravity");
    let prompt = payload.get("prompt").and_then(Value::as_str).unwrap_or("");
    let before_locs = collect_preview_locs(&app, &state).await.ok();
    let mut guard = state.inner.lock().await;
    let current_page = current_preview_page(guard.preview_url.as_deref());
    let Some(site_root) = guard.site.as_ref().map(|s| PathBuf::from(&s.root)) else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    if guard.runs.is_none() {
        let mut r = Runs::new(site_root, Some(&state.user_data_dir));
        let _ = r.load();
        guard.runs = Some(r);
    }
    let Some(runs) = guard.runs.as_mut() else {
        return Ok(json!({ "ok": false, "problem": "Run store unavailable." }));
    };
    match runs.start(tool, prompt) {
        Ok(run) => {
            if let Some(locs) = before_locs {
                guard.before_locs.insert(run.id.clone(), locs);
            }
            let ui = run_to_ui_json(&run, false, &current_page);
            Ok(json!({ "ok": true, "run": ui }))
        }
        Err(err) => Ok(json!({ "ok": false, "problem": err.to_string() })),
    }
}

/// Finishes an active tracked agent run.
#[tauri::command]
pub async fn cauldron_run_finish(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Value, String> {
    let (run, before_locs, reload_labels, current_page) = {
        let mut guard = state.inner.lock().await;
        let current_page = current_preview_page(guard.preview_url.as_deref());
        let before_locs = guard.before_locs.remove(&id);
        let started_at = guard
            .runs
            .as_ref()
            .and_then(|runs| runs.get(&id))
            .map(|r| r.started_at);
        let outside_writes = started_at
            .map(|ts| guard.history.written_since(ts))
            .unwrap_or_default();
        let Some(runs) = guard.runs.as_mut() else {
            return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
        };
        let opts = FinishOptions {
            outside_writes,
            ..FinishOptions::default()
        };
        match runs.finish(&id, opts) {
            Ok(run) => (run, before_locs, guard.compare_labels.clone(), current_page),
            Err(err) => return Ok(json!({ "ok": false, "problem": err.to_string() })),
        }
    };

    let run = attach_run_comparison(
        &app,
        &state,
        run,
        before_locs,
        &reload_labels,
        &current_page,
    )
    .await;
    let can_undo = {
        let guard = state.inner.lock().await;
        guard.runs.as_ref().is_some_and(|r| r.can_undo(&run.id))
    };
    Ok(json!({ "ok": true, "run": run_to_ui_json(&run, can_undo, &current_page) }))
}

/// Undoes an entire agent run atomically if no file has diverged on disk.
#[tauri::command]
pub async fn cauldron_run_undo(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Value, String> {
    let (res, labels) = {
        let mut guard = state.inner.lock().await;
        let Some(runs) = guard.runs.as_mut() else {
            return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
        };
        let res = runs.undo(&id);
        let labels = guard.compare_labels.clone();
        (res, labels)
    };
    if res.ok {
        if let Some(view) = app.get_webview(PREVIEW_LABEL) {
            let _ = view.eval("window.location.reload()");
        }
        for label in labels {
            if let Some(view) = app.get_webview(&label) {
                let _ = view.eval("window.location.reload()");
            }
        }
    }
    Ok(json!({
        "ok": res.ok,
        "problem": res.problem,
        "clashes": res.clashes,
    }))
}

/// Toggles run diff highlighting in the live preview webview.
#[tauri::command]
pub async fn cauldron_highlight(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    on: bool,
) -> Result<bool, String> {
    if !on {
        if let Some(view) = app.get_webview(PREVIEW_LABEL)
            && let Err(err) = view.eval(build_highlight_script(&[], false))
        {
            eprintln!("[agents] Could not clear highlights for run {id}: {err}");
            return Err(format!("Could not clear preview highlights: {err}"));
        }
        return Ok(true);
    }

    let highlighted = {
        let guard = state.inner.lock().await;
        let Some(run) = guard.runs.as_ref().and_then(|runs| runs.get(&id)) else {
            return Ok(false);
        };
        run.highlighted.clone()
    };

    let Some(view) = app.get_webview(PREVIEW_LABEL) else {
        return Err("Start the preview first to highlight changes.".to_string());
    };
    if let Err(err) = view.eval(build_highlight_script(&highlighted, true)) {
        eprintln!("[agents] Could not apply highlights for run {id}: {err}");
        return Err(format!("Could not highlight changed elements: {err}"));
    }
    Ok(true)
}

/// Dispatches a checked editing action directly through `cauldron-edit::run_action`.
#[tauri::command]
pub async fn cauldron_run_action(
    state: State<'_, AppState>,
    request: Value,
) -> Result<Value, String> {
    let site_root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(root) = site_root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };

    let parsed = serde_json::from_value::<ActionRequest>(request.clone()).or_else(|_| {
        let tool = request
            .get("action")
            .or_else(|| request.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let args = request.get("args").unwrap_or(&request);
        match to_action_request(tool, args) {
            Ok(Some(req)) => Ok(req),
            Ok(None) => Err(format!("Unknown action `{tool}`.")),
            Err(msg) => Err(msg),
        }
    });

    let req = match parsed {
        Ok(r) => r,
        Err(msg) => return Ok(json!({ "ok": false, "problem": msg })),
    };

    let result = run_action(&root, &req);
    record_checked_file_if_mutated(&state, &root, &result);
    let mut val = serde_json::to_value(&result).unwrap_or_else(|_| json!({ "ok": result.ok }));
    if let Some(obj) = val.as_object_mut()
        && let Some(Value::Object(data_map)) = obj.get("data").cloned()
    {
        for (k, v) in data_map {
            obj.entry(k).or_insert(v);
        }
    }
    Ok(val)
}

/// Returns the catalogue of checked editing actions exposed over MCP.
#[tauri::command]
pub fn cauldron_action_catalogue() -> Value {
    json!(action_catalogue())
}

/// Sends a prompt to the chosen agent (`antigravity` default -> `codex` -> `hermes` -> `openrouter` -> `claude`).
#[allow(clippy::too_many_lines)]
#[tauri::command]
pub async fn cauldron_agent_send(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: Value,
) -> Result<Value, String> {
    let raw_tool = payload
        .get("tool")
        .and_then(Value::as_str)
        .unwrap_or("antigravity");
    let request = payload
        .get("request")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    if request.is_empty() {
        return Ok(json!({ "ok": false, "problem": "Type a request for the agent first." }));
    }

    let tool = parse_tool(raw_tool);
    let run_tool_slug = if raw_tool.trim().eq_ignore_ascii_case("key") {
        "key"
    } else {
        tool.slug()
    };

    // Pre-check BYOK key availability before creating a Run record.
    let byok_prep = if tool == AgentTool::OpenRouter {
        let settings = state.key_store.settings();
        if settings.provider.is_retired() {
            return Ok(json!({ "ok": false, "problem": RETIRED_ANTHROPIC_MESSAGE }));
        }
        let api_key = if settings.provider.needs_key() {
            if let Some(k) = state.key_store.read_key(settings.provider) {
                Some(k)
            } else {
                let msg = format!(
                    "No API key is saved for {}. Add your key in Agent Settings first.",
                    settings.provider.label()
                );
                return Ok(json!({ "ok": false, "problem": msg }));
            }
        } else {
            None
        };
        Some((settings, api_key))
    } else {
        None
    };

    let before_locs = collect_preview_locs(&app, &state).await.ok();

    let (site_root_str, site_name, selection_desc, session_id, run_id) = {
        let mut guard = state.inner.lock().await;
        if guard.active_agent.is_some() || guard.active_run_id.is_some() {
            return Ok(json!({
                "ok": false,
                "problem": "An agent run is already in progress. Cancel it before starting another.",
            }));
        }
        let Some(site) = guard.site.clone() else {
            return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
        };
        if guard.runs.is_none() {
            let mut r = Runs::new(PathBuf::from(&site.root), Some(&state.user_data_dir));
            let _ = r.load();
            guard.runs = Some(r);
        }
        let run = match guard
            .runs
            .as_mut()
            .ok_or_else(|| "Run store unavailable.".to_string())?
            .start(run_tool_slug, &request)
        {
            Ok(r) => r,
            Err(err) => return Ok(json!({ "ok": false, "problem": err.to_string() })),
        };
        if let Some(locs) = before_locs {
            guard.before_locs.insert(run.id.clone(), locs);
        }

        let sel_desc = guard.selection.as_ref().map(|s| {
            format!(
                "<{}> in {}:{}:{} (text: {:?})",
                s.name, s.file, s.line, s.column, s.text
            )
        });
        let sid = guard.sessions.get(&(site.root.clone(), tool)).cloned();
        guard.active_run_id = Some(run.id.clone());
        guard.active_checked_files = HashSet::new();
        (site.root, site.name, sel_desc, sid, run.id)
    };

    let site_root = PathBuf::from(&site_root_str);
    let direction = read_direction(&site_root).direction;
    let prompt = build_prompt(&PromptContext {
        request: &request,
        tool,
        site_name: &site_name,
        direction: direction.as_ref(),
        selection_summary: selection_desc.as_deref(),
        catalogue: None,
    });

    if let Some((settings, api_key)) = byok_prep {
        let _ = app.emit_to(
            "main",
            "cauldron:agent-event",
            json!({
                "type": "status",
                "text": format!("Starting {} ({})…", settings.provider.label(), settings.model),
            }),
        );
        return start_openrouter_run(
            app,
            state.inner().clone(),
            site_root_str,
            site_name,
            prompt,
            run_id,
            settings,
            api_key,
        )
        .await;
    }

    let _ = app.emit_to(
        "main",
        "cauldron:agent-event",
        json!({ "type": "status", "text": format!("Starting {}…", tool.label()) }),
    );

    let mcp_conn = match ensure_mcp_server(&state).await {
        Ok(c) => Some(c),
        Err(err) => {
            let _ = app.emit_to(
                "main",
                "cauldron:agent-event",
                json!({ "type": "status", "text": format!("Continuing without MCP server: {err}") }),
            );
            None
        }
    };

    let app_for_ev = app.clone();
    let state_for_ev = state.inner().clone();
    let site_root_for_ev = site_root_str.clone();
    let run_id_for_ev = run_id.clone();

    let handle = run_cli_agent(
        CliAgentOptions {
            tool,
            root: site_root,
            prompt,
            session_id,
            mcp: mcp_conn,
            timeout_ms: None,
            binary_override: None,
        },
        move |event| {
            emit_agent_event_to_ui(&app_for_ev, &event);
            match event {
                AgentEvent::Session { session_id } => {
                    let st = state_for_ev.clone();
                    let root_key = site_root_for_ev.clone();
                    tauri::async_runtime::spawn(async move {
                        let mut guard = st.inner.lock().await;
                        guard.sessions.insert((root_key, tool), session_id);
                    });
                }
                AgentEvent::Done { text } => {
                    let app_done = app_for_ev.clone();
                    let st = state_for_ev.clone();
                    let rid = run_id_for_ev.clone();
                    tauri::async_runtime::spawn(async move {
                        finalize_run_and_notify(&app_done, &st, &rid, false, text).await;
                    });
                }
                AgentEvent::Error { text } => {
                    let app_err = app_for_ev.clone();
                    let st = state_for_ev.clone();
                    let rid = run_id_for_ev.clone();
                    tauri::async_runtime::spawn(async move {
                        finalize_run_and_notify(&app_err, &st, &rid, true, text).await;
                    });
                }
                _ => {}
            }
        },
    );

    {
        let mut guard = state.inner.lock().await;
        if guard.active_run_id.as_deref() == Some(run_id.as_str()) {
            guard.active_agent = Some(ActiveAgent::Cli(handle));
        }
    }

    Ok(json!({ "ok": true, "runId": run_id }))
}

fn build_openrouter_tool_executor(
    state: AppState,
    site_root: PathBuf,
) -> cauldron_agent::ToolExecutorFn {
    Arc::new(move |name, args| {
        let st = state.clone();
        let rp = site_root.clone();
        Box::pin(async move {
            match name.as_str() {
                "read_selection" => {
                    let val = st
                        .inner
                        .lock()
                        .await
                        .selection
                        .clone()
                        .and_then(|s| serde_json::to_value(s).ok())
                        .unwrap_or(Value::Null);
                    Ok(val.to_string())
                }
                "read_design" => {
                    let val = read_direction_summary(&rp).unwrap_or(Value::Null);
                    Ok(val.to_string())
                }
                "run_quality" => {
                    let pages = args.get("pages").and_then(Value::as_array).map(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .map(ToString::to_string)
                            .collect::<Vec<_>>()
                    });
                    let _gate = st.quality_gate.lock().await;
                    let dir = read_direction(&rp).direction;
                    let report =
                        run_static_quality_audit(&rp, dir.as_ref(), pages.as_deref()).await;
                    Ok(serde_json::to_string(&report).unwrap_or_else(|_| "{}".to_string()))
                }
                _ => match to_action_request(&name, &args) {
                    Ok(Some(req)) => {
                        let res = run_action(&rp, &req);
                        record_checked_file_if_mutated(&st, &rp, &res);
                        Ok(serde_json::to_string(&res).unwrap_or_else(|_| "{}".to_string()))
                    }
                    Ok(None) => Err(format!("Unknown tool `{name}`.")),
                    Err(msg) => Err(msg),
                },
            }
        })
    })
}

#[allow(clippy::too_many_arguments)]
async fn start_openrouter_run(
    app: AppHandle,
    state: AppState,
    site_root_str: String,
    site_name: String,
    prompt: String,
    run_id: String,
    settings: cauldron_agent::AiSettings,
    api_key: Option<String>,
) -> Result<Value, String> {
    let hist_key = key_history_key(&site_root_str, settings.provider);
    let history = {
        let guard = state.inner.lock().await;
        guard
            .key_history
            .get(&hist_key)
            .cloned()
            .unwrap_or_default()
    };

    let site_root = PathBuf::from(&site_root_str);
    let tool_defs = tools_for(&site_name);
    let execute_tool = build_openrouter_tool_executor(state.clone(), site_root);

    let app_task = app.clone();
    let state_task = state.clone();
    let run_id_task = run_id.clone();

    let join = tokio::spawn(async move {
        let app_ev = app_task.clone();
        let res = run_openrouter_agent(
            OpenRouterRequest {
                settings: &settings,
                api_key: api_key.as_deref(),
                system_prompt: "You are editing an Astro website inside Cauldron. Use only the provided tools to read and edit site files.",
                user_prompt: &prompt,
                history: &history,
                tools: &tool_defs,
            },
            execute_tool,
            move |ev| emit_agent_event_to_ui(&app_ev, &ev),
        )
        .await;

        match res {
            Ok(updated) => {
                let checked_count = {
                    let mut guard = state_task.inner.lock().await;
                    guard.key_history.insert(
                        hist_key,
                        trim_history(&updated, cauldron_agent::KEY_HISTORY_LIMIT),
                    );
                    guard.active_checked_files.len()
                };
                let note = if checked_count > 0 {
                    format!(
                        "Updated {checked_count} {}.",
                        if checked_count == 1 { "file" } else { "files" }
                    )
                } else {
                    "Finished.".to_string()
                };
                finalize_run_and_notify(&app_task, &state_task, &run_id_task, false, note).await;
            }
            Err(err) => {
                let note = cauldron_agent::ai_failure_copy(err, settings.provider.label());
                finalize_run_and_notify(&app_task, &state_task, &run_id_task, true, note).await;
            }
        }
    });

    {
        let mut guard = state.inner.lock().await;
        if guard.active_run_id.as_deref() == Some(run_id.as_str()) {
            guard.active_agent = Some(ActiveAgent::Task(join));
        } else {
            join.abort();
        }
    }

    Ok(json!({ "ok": true, "runId": run_id }))
}

/// Cancels any active CLI or key-backed agent run cleanly.
#[tauri::command]
pub async fn cauldron_agent_cancel(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let (active, active_run_id) = {
        let mut guard = state.inner.lock().await;
        (guard.active_agent.take(), guard.active_run_id.clone())
    };
    if let Some(handle) = active {
        let _ = app.emit_to(
            "main",
            "cauldron:agent-event",
            json!({ "type": "status", "text": "Cancelling…" }),
        );
        match handle {
            ActiveAgent::Cli(cli) => {
                cli.cancel(false);
            }
            ActiveAgent::Task(join) => {
                join.abort();
                let _ = tokio::time::timeout(std::time::Duration::from_secs(2), join).await;
                let _ = app.emit_to(
                    "main",
                    "cauldron:agent-event",
                    json!({ "type": "error", "text": "Cancelled." }),
                );
                if let Some(run_id) = active_run_id {
                    finalize_run_and_notify(&app, &state, &run_id, true, "Cancelled.".to_string())
                        .await;
                }
            }
        }
    }
    Ok(true)
}

/// Reports OS Keychain BYOK status (`settings`, `keychain`, `keys`) and locked agent picker order.
/// Never returns any raw API key to the renderer.
#[tauri::command]
pub fn cauldron_ai_status(state: State<'_, AppState>) -> Value {
    let status = state.key_store.status();
    let picker_order: Vec<&str> = AgentTool::PICKER_ORDER.iter().map(|t| t.slug()).collect();
    let mut val = serde_json::to_value(&status).unwrap_or_else(|_| json!({}));
    if let Some(obj) = val.as_object_mut() {
        obj.insert("pickerOrder".to_string(), json!(picker_order));
    }
    val
}

/// Saves BYOK provider/model settings and clears key conversation history.
#[tauri::command]
pub async fn cauldron_ai_settings(
    state: State<'_, AppState>,
    next: Value,
) -> Result<Value, String> {
    let provider_str = next.get("provider").and_then(Value::as_str).unwrap_or("");
    let Some(provider) = parse_provider(provider_str) else {
        return Ok(
            json!({ "ok": false, "problem": format!("Unknown AI provider `{provider_str}`.") }),
        );
    };
    let model = next
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let base_url = next
        .get("baseUrl")
        .and_then(Value::as_str)
        .map(ToString::to_string);

    match state.key_store.set_settings(provider, &model, base_url) {
        Ok(_) => {
            state.inner.lock().await.key_history.clear();
            Ok(json!({ "ok": true, "status": state.key_store.status() }))
        }
        Err(err) => Ok(json!({ "ok": false, "problem": err.to_string() })),
    }
}

/// Saves an API key into the OS Keychain and clears conversation history.
#[tauri::command]
pub async fn cauldron_ai_key_save(
    state: State<'_, AppState>,
    provider: String,
    key: String,
) -> Result<Value, String> {
    let Some(prov) = parse_provider(&provider) else {
        return Ok(json!({ "ok": false, "problem": format!("Unknown AI provider `{provider}`.") }));
    };
    match state.key_store.save_key(prov, &key) {
        Ok(()) => {
            state.inner.lock().await.key_history.clear();
            Ok(json!({ "ok": true, "status": state.key_store.status() }))
        }
        Err(err) => Ok(json!({ "ok": false, "problem": err.to_string() })),
    }
}

/// Removes an API key from the OS Keychain and clears conversation history.
#[tauri::command]
pub async fn cauldron_ai_key_remove(
    state: State<'_, AppState>,
    provider: String,
) -> Result<Value, String> {
    let Some(prov) = parse_provider(&provider) else {
        return Ok(json!({ "ok": false, "problem": format!("Unknown AI provider `{provider}`.") }));
    };
    match state.key_store.remove_key(prov) {
        Ok(()) => {
            state.inner.lock().await.key_history.clear();
            Ok(json!({ "ok": true, "status": state.key_store.status() }))
        }
        Err(err) => Ok(json!({ "ok": false, "problem": err.to_string() })),
    }
}

fn ai_test_response_json(result: &ModelTestResult) -> Value {
    json!({
        "ok": result.ok,
        "failure": result.failure,
        "problem": result.problem,
    })
}

/// Tests the currently configured provider, model, and saved OS Keychain key.
#[tauri::command]
pub async fn cauldron_ai_test(state: State<'_, AppState>) -> Result<Value, String> {
    let settings = state.key_store.settings();
    if settings.provider.is_retired() {
        return Ok(ai_test_response_json(&ModelTestResult {
            ok: false,
            failure: Some(AiFailureKind::Model),
            problem: Some(RETIRED_ANTHROPIC_MESSAGE.to_string()),
        }));
    }
    let key = if settings.provider.needs_key() {
        let Some(k) = state.key_store.read_key(settings.provider) else {
            return Ok(ai_test_response_json(&ModelTestResult {
                ok: false,
                failure: Some(AiFailureKind::Authorization),
                problem: Some(format!(
                    "No API key is saved for {}.",
                    settings.provider.label()
                )),
            }));
        };
        Some(k)
    } else {
        None
    };
    let result = test_model(&settings, key.as_deref()).await;
    Ok(ai_test_response_json(&result))
}

/// Reports whether the Hermes CLI is installed and whether its `cauldron` profile exists.
#[tauri::command]
pub async fn cauldron_hermes_status() -> Result<Value, String> {
    let status = tokio::task::spawn_blocking(hermes_profile_status)
        .await
        .map_err(|err| format!("Could not check Hermes status: {err}"))?;
    serde_json::to_value(status).map_err(|err| format!("Could not serialize Hermes status: {err}"))
}

/// Creates the Hermes `cauldron` profile after explicit user confirmation.
#[tauri::command]
pub async fn cauldron_hermes_create_profile() -> Result<Value, String> {
    match create_hermes_cauldron_profile(None).await {
        Ok(status) => Ok(json!({ "ok": true, "status": status })),
        Err(problem) => Ok(json!({ "ok": false, "problem": problem })),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use cauldron_core::{CssChangeStatus, write_file_atomic};

    #[test]
    fn compute_run_comparison_tracks_dom_css_and_astro_and_excludes_outside() {
        let site = std::env::temp_dir().join(format!(
            "cauldron-agents-cmp-site-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let ud = std::env::temp_dir().join(format!(
            "cauldron-agents-cmp-ud-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(site.join("src/pages")).unwrap();
        std::fs::create_dir_all(site.join("src/styles")).unwrap();

        let page_path = site.join("src/pages/index.astro");
        let css_path = site.join("src/styles/site.css");
        let outside_path = site.join("src/styles/manual.css");

        write_file_atomic(
            &page_path,
            "---\n---\n<h1>Old</h1>\n<style>.title { color: red; }</style>\n",
        )
        .unwrap();
        write_file_atomic(&css_path, ".hero { padding: 8px; }\n").unwrap();
        write_file_atomic(&outside_path, ".manual { color: black; }\n").unwrap();

        let mut runs = Runs::new(site.clone(), Some(&ud));
        let active = runs.start("codex", "Update hero").unwrap();

        write_file_atomic(
            &page_path,
            "---\n---\n<h1>New</h1>\n<style>.title { color: blue; }</style>\n",
        )
        .unwrap();
        write_file_atomic(&css_path, ".hero { padding: 16px; }\n").unwrap();
        let outside_before = cauldron_core::hash_of(".manual { color: black; }\n");
        let outside_after_text = ".manual { color: green; }\n";
        write_file_atomic(&outside_path, outside_after_text).unwrap();
        let outside_after = cauldron_core::hash_of(outside_after_text);

        let finished = runs
            .finish(
                &active.id,
                FinishOptions {
                    outside_writes: vec![cauldron_core::WrittenEntry {
                        file: outside_path.to_string_lossy().to_string(),
                        before_hash: Some(outside_before),
                        after_hash: Some(outside_after),
                    }],
                    ..FinishOptions::default()
                },
            )
            .unwrap();

        let before_locs = vec![PageElement {
            file: page_path.to_string_lossy().to_string(),
            loc: "3:1".to_string(),
            tag: "h1".to_string(),
            text: "Old".to_string(),
            attributes: String::new(),
            class: String::new(),
            style: String::new(),
        }];
        let after_locs = vec![PageElement {
            file: page_path.to_string_lossy().to_string(),
            loc: "3:1".to_string(),
            tag: "h1".to_string(),
            text: "New".to_string(),
            attributes: String::new(),
            class: String::new(),
            style: String::new(),
        }];

        let (highlighted, css_changes, other_pages) =
            compute_run_comparison(&runs, &finished, Some(&before_locs), Some(&after_locs), "/");
        assert_eq!(highlighted.len(), 1);
        assert_eq!(highlighted[0].text, "New");
        assert!(css_changes.iter().any(|c| {
            c.file == "src/styles/site.css"
                && c.selector == ".hero"
                && c.status == CssChangeStatus::Changed
        }));
        assert!(css_changes.iter().any(|c| {
            c.file == "src/pages/index.astro"
                && c.selector == ".title"
                && c.status == CssChangeStatus::Changed
        }));
        assert!(!css_changes.iter().any(|c| c.file.contains("manual.css")));
        assert_eq!(other_pages, Vec::new());

        let updated = runs
            .set_comparison(&finished.id, highlighted, css_changes, other_pages)
            .unwrap();
        let ui = run_to_ui_json(&updated, true, "/");
        assert_eq!(ui["highlighted"].as_array().map(Vec::len), Some(1));
        assert_eq!(ui["cssChanges"].as_array().map(Vec::len), Some(2));

        let _ = std::fs::remove_dir_all(&site);
        let _ = std::fs::remove_dir_all(&ud);
    }

    #[test]
    fn ai_test_response_json_preserves_failure_kind() {
        let ok_res = ModelTestResult {
            ok: true,
            failure: None,
            problem: None,
        };
        let ok_json = ai_test_response_json(&ok_res);
        assert_eq!(ok_json["ok"], json!(true));
        assert!(ok_json["failure"].is_null());
        assert!(ok_json["problem"].is_null());

        for (kind, slug) in [
            (AiFailureKind::Authorization, "authorization"),
            (AiFailureKind::RateLimit, "rate-limit"),
            (AiFailureKind::Model, "model"),
        ] {
            let err_res = ModelTestResult {
                ok: false,
                failure: Some(kind),
                problem: Some("Test error".to_string()),
            };
            let err_json = ai_test_response_json(&err_res);
            assert_eq!(err_json["ok"], json!(false));
            assert_eq!(err_json["failure"], json!(slug));
            assert_eq!(err_json["problem"], json!("Test error"));
        }
    }
}
