//! Shared application state managed by the Tauri v2 desktop shell.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use cauldron_agent::{AgentHandle, AgentTool, ChatMessage, KeyStore, clear_hermes_connection};
use cauldron_core::{History, Runs, Site};
use cauldron_edit::parse_responsive_css;
use cauldron_mcp::{McpServerHandle, PageElement};
use cauldron_quality::{DevServerHandle, StaticDistServer};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, oneshot, watch};

const MAX_STATUS_LINES: usize = 80;

/// Pixel rectangle for positioning the native child preview webview inside the main window.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct PreviewBounds {
    /// Left offset in logical pixels.
    pub x: f64,
    /// Top offset in logical pixels.
    pub y: f64,
    /// Width in logical pixels.
    pub width: f64,
    /// Height in logical pixels.
    pub height: f64,
    /// Optional HTML viewport height (`window.innerHeight`) used to compute macOS titlebar inset.
    #[serde(default, rename = "viewportHeight")]
    pub viewport_height: Option<f64>,
}

/// Geometry descriptor for one multi-width compare column (`phone`, `tablet`, `desktop`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareFrameSpec {
    /// Preset identifier (`"phone"`, `"tablet"`, `"desktop"`).
    pub id: String,
    /// Left offset in logical pixels.
    pub x: f64,
    /// Top offset in logical pixels.
    pub y: f64,
    /// Width in logical pixels.
    pub width: f64,
    /// Height in logical pixels.
    pub height: f64,
    /// Zoom factor (`0.25..=1.0`).
    #[serde(default = "default_zoom")]
    pub zoom: f64,
    /// When true, hide without destroying the child webview (e.g. while a Radix menu is open).
    #[serde(default)]
    pub hidden: bool,
    /// Optional HTML viewport height (`window.innerHeight`) used to compute macOS titlebar inset.
    #[serde(default, rename = "viewportHeight")]
    pub viewport_height: Option<f64>,
}

fn default_zoom() -> f64 {
    1.0
}

/// Managed responsive overrides for a single selected element (`tablet` and `phone`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResponsiveStylesMap {
    /// Tablet (`<= 768px`) CSS declarations.
    pub tablet: BTreeMap<String, String>,
    /// Phone (`<= 375px`) CSS declarations.
    pub phone: BTreeMap<String, String>,
}

/// Active element selection mirrored to the inspector panel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveSelection {
    /// Unique selection ID.
    pub id: String,
    /// SHA-256 hash of the source file at snapshot time.
    pub base_hash: String,
    /// Absolute source file path.
    pub file: String,
    /// 1-based line number.
    pub line: usize,
    /// 1-based column number.
    pub column: usize,
    /// Tag name (lowercase).
    pub name: String,
    /// Element text content.
    pub text: String,
    /// Whether text can be edited inline safely.
    pub text_editable: bool,
    /// Reason if `text_editable == false`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_edit_reason: Option<String>,
    /// Element attributes.
    pub attributes: Vec<SelectionAttribute>,
    /// Inline styles.
    pub style: BTreeMap<String, String>,
    /// Responsive override identifier (`data-cauldron-r`), when assigned.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub responsive_id: Option<String>,
    /// Responsive CSS overrides read from `cauldron/responsive.css`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub responsive_styles: Option<ResponsiveStylesMap>,
    /// Page URL where selection originated.
    pub page_url: String,
    /// CSS DOM path inside the preview.
    pub dom_path: String,
    /// Current undo/redo flags.
    pub history: HistoryFlags,
}

/// Reads `data-cauldron-r` and its matching breakpoint overrides from `cauldron/responsive.css`.
pub fn read_responsive_selection_meta(
    site_root: &Path,
    attributes: &[SelectionAttribute],
) -> (Option<String>, ResponsiveStylesMap) {
    let responsive_id = attributes
        .iter()
        .find(|attr| attr.name == "data-cauldron-r")
        .map(|attr| attr.value.trim().to_string())
        .filter(|id| !id.is_empty());
    let mut styles = ResponsiveStylesMap::default();
    if let Some(ref id) = responsive_id {
        let css_path = site_root.join("cauldron/responsive.css");
        if let Ok(source) = std::fs::read_to_string(css_path) {
            let parsed = parse_responsive_css(&source);
            if let Some(tablet) = parsed.rules.tablet.get(id) {
                styles.tablet = tablet.clone();
            }
            if let Some(phone) = parsed.rules.phone.get(id) {
                styles.phone = phone.clone();
            }
        }
    }
    (responsive_id, styles)
}

/// Single HTML attribute on an [`ActiveSelection`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SelectionAttribute {
    /// Attribute name.
    pub name: String,
    /// Attribute value.
    pub value: String,
}

/// Undo/redo availability flags sent to the renderer.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryFlags {
    /// Whether undo is available.
    pub can_undo: bool,
    /// Whether redo is available.
    pub can_redo: bool,
}

/// Active agent execution handle (either a CLI subprocess or an async `OpenRouter` task).
#[derive(Debug)]
pub enum ActiveAgent {
    /// Spawned CLI agent subprocess (`agy`, `codex`, `hermes`, `claude`).
    Cli(AgentHandle),
    /// Async `OpenRouter` / `Ollama` streaming request task.
    Task(tokio::task::JoinHandle<()>),
}

impl ActiveAgent {
    /// Cancels the active agent (`immediate == true` escalates subprocesses directly to `SIGKILL`).
    pub fn cancel(self, immediate: bool) {
        match self {
            Self::Cli(handle) => handle.cancel(immediate),
            Self::Task(join) => join.abort(),
        }
    }
}

/// Mutable runtime state guarded behind an async [`Mutex`].
#[derive(Debug)]
pub struct InnerState {
    /// Currently open Astro site, if any.
    pub site: Option<Site>,
    /// Active Astro dev server process handle.
    pub server: Option<DevServerHandle>,
    /// Loopback MCP server exposing Cauldron's 12 checked tools to local CLI agents.
    pub mcp: Option<McpServerHandle>,
    /// Site root path currently bound to `mcp`.
    pub mcp_root: Option<String>,
    /// Persistent run history and backup store for the open site.
    pub runs: Option<Runs>,
    /// Captured DOM snapshots keyed by active run ID (for post-run highlight diffing).
    pub before_locs: HashMap<String, Vec<PageElement>>,
    /// Active agent subprocess / key-agent handle (used for cancellation & exit cleanup).
    pub active_agent: Option<ActiveAgent>,
    /// Active run ID currently executing, if any.
    pub active_run_id: Option<String>,
    /// Relative paths touched via Cauldron's checked actions during the active run.
    pub active_checked_files: HashSet<String>,
    /// Validated CLI agent session/conversation IDs keyed by `(site_root, tool)`.
    pub sessions: HashMap<(String, AgentTool), String>,
    /// Per `(site_root, provider)` conversation history for `OpenRouter` / `Ollama`.
    pub key_history: HashMap<String, Vec<ChatMessage>>,
    /// Current URL loaded in the live preview webview.
    pub preview_url: Option<String>,
    /// Static `dist/` preview server created by `export_static`.
    pub dist_server: Option<StaticDistServer>,
    /// Visual edit undo/redo history for the open site.
    pub history: History,
    /// Currently selected preview element.
    pub selection: Option<ActiveSelection>,
    /// Last 80 status log lines.
    pub status: VecDeque<String>,
    /// Latest surfaced problem message.
    pub problem: Option<String>,
    /// Whether click-to-select pick mode is active in the preview.
    pub pick_mode: bool,
    /// Last requested bounds for the main child preview webview.
    pub preview_bounds: PreviewBounds,
    /// Active compare frame labels currently attached to the main window.
    pub compare_labels: Vec<String>,
    /// Cancellation sender for an active dependency preparation process.
    pub prepare_cancel: Option<oneshot::Sender<()>>,
    /// Cancellation sender for an active missing-package installation process.
    pub install_packages_cancel: Option<oneshot::Sender<()>>,
}

impl Default for InnerState {
    fn default() -> Self {
        Self {
            site: None,
            server: None,
            mcp: None,
            mcp_root: None,
            runs: None,
            before_locs: HashMap::new(),
            active_agent: None,
            active_run_id: None,
            active_checked_files: HashSet::new(),
            sessions: HashMap::new(),
            key_history: HashMap::new(),
            preview_url: None,
            dist_server: None,
            history: History::new(),
            selection: None,
            status: VecDeque::with_capacity(MAX_STATUS_LINES),
            problem: None,
            pick_mode: true,
            preview_bounds: PreviewBounds::default(),
            compare_labels: Vec::new(),
            prepare_cancel: None,
            install_packages_cancel: None,
        }
    }
}

/// Top-level Tauri managed state.
#[derive(Debug, Clone)]
pub struct AppState {
    /// Shared mutable runtime state.
    pub inner: Arc<Mutex<InnerState>>,
    /// Serializes quality checks so concurrent runs never clash on `dist/`.
    pub quality_gate: Arc<Mutex<()>>,
    /// OS Keychain-backed settings and API key store (never returns raw keys to renderer).
    pub key_store: Arc<KeyStore>,
    /// Persistent app user-data directory (recents, drafts, preview-servers.json).
    pub user_data_dir: PathBuf,
    /// Loopback port for the unprivileged preview intent receiver (`127.0.0.1`).
    pub preview_intent_port: u16,
    /// Per-session random token required on preview intent POSTs.
    pub preview_intent_token: String,
    /// Lock-free mirror of click-to-select pick mode for `on_page_load` callbacks.
    pub pick_mode_flag: Arc<std::sync::atomic::AtomicBool>,
    /// Latest zoom factor per compare child webview label for `on_page_load` callbacks.
    pub compare_zooms: Arc<std::sync::Mutex<HashMap<String, f64>>>,
    /// Monotonic counter incremented when the primary preview finishes loading a page.
    pub preview_load_tx: Arc<watch::Sender<u64>>,
    /// Pending DOM snapshot waiters keyed by `requestId`.
    pub dom_snapshot_waiters: Arc<Mutex<HashMap<String, oneshot::Sender<Vec<PageElement>>>>>,
}

impl AppState {
    /// Creates a fresh [`AppState`] backed by `user_data_dir`.
    pub fn new(
        user_data_dir: PathBuf,
        preview_intent_port: u16,
        preview_intent_token: String,
    ) -> Self {
        let key_store = Arc::new(KeyStore::with_os_keychain(user_data_dir.join("ai")));
        let (preview_load_tx, _preview_load_rx) = watch::channel(0_u64);
        Self {
            inner: Arc::new(Mutex::new(InnerState::default())),
            quality_gate: Arc::new(Mutex::new(())),
            key_store,
            user_data_dir,
            preview_intent_port,
            preview_intent_token,
            pick_mode_flag: Arc::new(std::sync::atomic::AtomicBool::new(true)),
            compare_zooms: Arc::new(std::sync::Mutex::new(HashMap::new())),
            preview_load_tx: Arc::new(preview_load_tx),
            dom_snapshot_waiters: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Path to `<user_data>/preview-servers.json` for orphan PID tracking.
    pub fn server_registry_path(&self) -> PathBuf {
        self.user_data_dir.join("preview-servers.json")
    }

    /// Appends a status line and emits `cauldron:status` to the main editor webview.
    pub async fn push_status(&self, app: &AppHandle, line: String) {
        {
            let mut guard = self.inner.lock().await;
            if guard.status.len() >= MAX_STATUS_LINES {
                guard.status.pop_front();
            }
            guard.status.push_back(line.clone());
        }
        let _ = app.emit_to("main", "cauldron:status", line);
    }

    /// Emits `cauldron:history` with current undo/redo flags.
    pub async fn emit_history(&self, app: &AppHandle) {
        let flags = {
            let guard = self.inner.lock().await;
            let state = guard.history.state();
            HistoryFlags {
                can_undo: state.can_undo,
                can_redo: state.can_redo,
            }
        };
        let _ = app.emit_to("main", "cauldron:history", flags);
    }

    /// Stops any running dev server, MCP server, active agent, installers, Hermes env, and static dist server cleanly.
    pub async fn shutdown(&self) {
        self.dom_snapshot_waiters.lock().await.clear();
        let (server, dist, mcp, active_agent, prepare_cancel, install_cancel) = {
            let mut guard = self.inner.lock().await;
            guard.preview_url = None;
            guard.mcp_root = None;
            guard.active_run_id = None;
            guard.before_locs.clear();
            (
                guard.server.take(),
                guard.dist_server.take(),
                guard.mcp.take(),
                guard.active_agent.take(),
                guard.prepare_cancel.take(),
                guard.install_packages_cancel.take(),
            )
        };
        if let Some(tx) = prepare_cancel {
            let _ = tx.send(());
        }
        if let Some(tx) = install_cancel {
            let _ = tx.send(());
        }
        if let Some(agent) = active_agent {
            agent.cancel(true);
        }
        if let Some(mcp_srv) = mcp {
            mcp_srv.close();
        }
        let _ = clear_hermes_connection();
        if let Some(srv) = server {
            srv.stop().await;
        }
        if let Some(d) = dist {
            d.stop();
        }
    }
}

/// Formats a [`Site`] into the JSON shape expected by the React renderer (`CauldronSite`).
pub fn site_to_json(site: &Site, missing_packages: &[String]) -> serde_json::Value {
    let pm = match site.package_manager {
        cauldron_core::PackageManager::Npm => "npm",
        cauldron_core::PackageManager::Pnpm => "pnpm",
        cauldron_core::PackageManager::Yarn => "yarn",
    };
    serde_json::json!({
        "root": site.root,
        "name": site.name,
        "astroVersion": site.astro_version,
        "packageManager": pm,
        "hasDependencies": site.has_dependencies,
        "missingPackages": missing_packages,
        "buildError": serde_json::Value::Null,
    })
}

/// Loads the active [`cauldron_catalogue::DesignDirection`] for `root`, if configured.
pub fn read_direction_summary(root: &Path) -> Option<serde_json::Value> {
    let read = cauldron_core::read_direction(root);
    read.direction.as_ref().map(direction_to_summary)
}

/// Serializes a [`cauldron_catalogue::DesignDirection`] into `CauldronDirectionSummary`.
pub fn direction_to_summary(dir: &cauldron_catalogue::DesignDirection) -> serde_json::Value {
    serde_json::json!({
        "id": dir.id,
        "name": dir.name,
        "forWhom": dir.for_whom,
        "learnedFrom": dir.learned_from,
        "colours": dir.colours,
        "fonts": {
            "display": dir.fonts.display.family,
            "body": dir.fonts.body.family,
            "detail": dir.fonts.detail.as_ref().map(|d| d.family.as_str()),
        },
        "typeScale": dir.type_scale,
        "spacing": dir.spacing,
        "radii": dir.radii,
        "character": dir.character,
        "watch": dir.watch,
        "structure": {
            "density": dir.structure.density,
            "displayType": dir.structure.display_type,
            "surfaces": dir.structure.surfaces,
            "states": dir.structure.states,
            "mobile": dir.structure.mobile,
        }
    })
}
