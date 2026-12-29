import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { CAULDRON_EVENTS, type CauldronApi } from './cauldron-types';

function call<Result>(
  command: string,
  args?: Record<string, unknown>,
): Promise<Result> {
  return tauriInvoke<Result>(command, args);
}

/**
 * Installs the `window.cauldron` bridge backed by native Rust Tauri v2
 * commands and events when the React renderer runs inside the Tauri shell.
 */
export function installTauriBridge(): boolean {
  if (typeof window === 'undefined') return false;
  if ('cauldron' in window && window.cauldron) return false;
  if (!('__TAURI_INTERNALS__' in window)) return false;

  const problemListeners = new Set<(message: string) => void>();
  const reportProblem = (message: string) => {
    console.error(message);
    for (const listener of problemListeners) {
      listener(message);
    }
  };

  const api: CauldronApi = {
    openSiteDialog: () => call('cauldron_open_site_dialog'),
    openSite: (root) => call('cauldron_open_site', { root }),
    state: () => call('cauldron_site_state'),

    startPreview: () => call('cauldron_start_preview'),
    stopPreview: () => call('cauldron_stop_preview'),
    reloadPreview: () => call('cauldron_preview_reload'),
    openPreviewPage: (page) => call('cauldron_preview_open_page', { page }),
    setPreviewBounds: (bounds) =>
      call('cauldron_preview_bounds', {
        bounds: { ...bounds, viewportHeight: window.innerHeight },
      }),
    pickMode: (on) => call('cauldron_pick_mode', { on }),
    setCompareFrames: (frames) =>
      call('cauldron_preview_compare', {
        frames: Array.isArray(frames)
          ? frames.map((frame) =>
              frame && typeof frame === 'object'
                ? {
                    ...(frame as Record<string, unknown>),
                    viewportHeight: window.innerHeight,
                  }
                : frame,
            )
          : frames,
      }),

    applyText: (value) => call('cauldron_apply_text', { value }),
    applyAttribute: (name, value) =>
      call('cauldron_apply_attribute', { name, value }),
    applyStyle: (properties, layer) =>
      call('cauldron_apply_style', { properties, layer }),
    forceWrite: (operation) => call('cauldron_force_write', { operation }),

    startRun: (payload) => call('cauldron_run_start', { payload }),
    finishRun: (id) => call('cauldron_run_finish', { id }),
    undoRun: (id) => call('cauldron_run_undo', { id }),
    runs: () => call('cauldron_runs'),
    highlight: (id, on) => call('cauldron_highlight', { id, on }),
    runAction: (request) => call('cauldron_run_action', { request }),
    actionCatalogue: () => call('cauldron_action_catalogue'),

    directions: () => call('cauldron_directions'),
    direction: () => call('cauldron_direction'),
    referenceDirection: (url) => call('cauldron_reference_direction', { url }),
    setDirection: (id) => call('cauldron_set_direction', { id }),
    agentSend: (payload) => call('cauldron_agent_send', { payload }),
    agentCancel: () => call('cauldron_agent_cancel'),

    aiStatus: () => call('cauldron_ai_status'),
    aiSettings: (next) => call('cauldron_ai_settings', { next }),
    aiSaveKey: (provider, key) =>
      call('cauldron_ai_key_save', { provider, key }),
    aiRemoveKey: (provider) => call('cauldron_ai_key_remove', { provider }),
    aiTest: () => call('cauldron_ai_test'),
    hermesStatus: () => call('cauldron_hermes_status'),
    hermesCreateProfile: () => call('cauldron_hermes_create_profile'),

    collections: () => call('cauldron_collections'),
    entry: (file) => call('cauldron_entry', { file }),
    saveEntry: (payload) => call('cauldron_save_entry', { payload }),

    seoList: () => call('cauldron_seo_list'),
    seoRead: (file) => call('cauldron_seo_read', { file }),
    seoSave: (payload) => call('cauldron_seo_save', { payload }),

    library: () => call('cauldron_library'),
    libraryPreview: (payload) => call('cauldron_library_preview', { payload }),

    repoState: () => call('cauldron_repo_state'),
    publish: (payload) => call('cauldron_publish', { payload }),
    exportStatic: () => call('cauldron_export_static'),
    openDistFolder: () => call('cauldron_open_dist_folder'),
    deployCloudflare: (projectName, options) =>
      call('cauldron_deploy_cloudflare', {
        projectName,
        writeWranglerConfig: options?.writeWranglerConfig,
      }),
    deployVercel: (projectName) =>
      call('cauldron_deploy_vercel', { projectName }),
    deployGitHubPages: (repoName) =>
      call('cauldron_deploy_github_pages', { repoName }),

    stockPhotos: (query, directionId) =>
      call('cauldron_stock_photos', { query, directionId }),
    saveAssetImage: (payload) => call('cauldron_save_asset_image', { payload }),
    saveStockPhoto: (payload) => call('cauldron_save_stock_photo', { payload }),

    qualityRun: (payload) => call('cauldron_quality_run', { payload }),
    addPiece: (payload) => call('cauldron_add_piece', { payload }),

    pageSections: (page) => call('cauldron_page_sections', { page }),
    reorderPageSections: (payload) =>
      call('cauldron_reorder_page_sections', { payload }),
    deletePageSection: (payload) =>
      call('cauldron_delete_page_section', { payload }),
    setPageSectionAnchor: (payload) =>
      call('cauldron_set_page_section_anchor', { payload }),
    duplicatePageSection: (payload) =>
      call('cauldron_duplicate_page_section', { payload }),
    insertPageSection: (payload) =>
      call('cauldron_insert_page_section', { payload }),

    refreshSelection: () => call('cauldron_refresh_selection'),
    undo: () => call('cauldron_undo'),
    redo: () => call('cauldron_redo'),
    textUndo: () => call('cauldron_text_undo'),
    textRedo: () => call('cauldron_text_redo'),
    clearSelection: () => call('cauldron_selection_clear'),

    contentDraft: (payload) => call('cauldron_content_draft', { payload }),
    saveDrafts: (drafts) => call('cauldron_save_drafts', { drafts }),
    mergeDrafts: (drafts, root) =>
      call('cauldron_merge_drafts', { drafts, root }),
    removeDrafts: (keys, root) =>
      call('cauldron_remove_drafts', { keys, root }),
    discardDrafts: () => call('cauldron_discard_drafts'),
    restoreDraft: (draft) => call('cauldron_restore_draft', { draft }),
    restoreAllDrafts: () => call('cauldron_restore_all_drafts'),
    newPage: (page) => call('cauldron_new_page', { page }),

    projectsHome: () => call('cauldron_projects_home'),
    createProject: (payload) => call('cauldron_create_project', { payload }),
    starterTemplates: () => call('cauldron_starter_templates'),
    chooseProjectParent: () => call('cauldron_choose_project_parent'),
    detectDependencies: (root) =>
      call('cauldron_detect_dependencies', { root }),
    prepareDependencies: (root) =>
      call('cauldron_prepare_dependencies', { root }),
    cancelPrepare: () => call('cauldron_prepare_cancel'),
    installMissingPackages: (packages) =>
      call('cauldron_install_missing_packages', { packages }),
    cancelInstallPackages: () => call('cauldron_install_packages_cancel'),
    removeRecent: (projectPath) =>
      call('cauldron_remove_recent', { projectPath }),
    testPreviewIntrospect: () => call('cauldron_test_preview_introspect'),

    on: (channel, callback) => {
      if (!CAULDRON_EVENTS.includes(channel)) {
        throw new Error(`Unknown event: ${channel}`);
      }
      if (channel === 'cauldron:problem') {
        const listener = callback as unknown as (message: string) => void;
        problemListeners.add(listener);
      }
      let unlisten: (() => void) | null = null;
      let disposed = false;
      void listen<unknown>(channel, (event) => {
        if (!disposed) {
          callback(event.payload as never);
        }
      }).then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      });
      return () => {
        disposed = true;
        if (channel === 'cauldron:problem') {
          problemListeners.delete(
            callback as unknown as (message: string) => void,
          );
        }
        if (unlisten) {
          unlisten();
          unlisten = null;
        }
      };
    },
  };

  Object.defineProperty(window, 'cauldron', {
    value: api,
    writable: false,
    configurable: false,
  });

  // Route <a target="_blank" href="https://..."> links to the OS browser via tauri_plugin_opener.
  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest?.('a[href][target="_blank"]');
    if (!anchor) return;
    const href = anchor.getAttribute('href') ?? '';
    if (!/^https?:\/\//i.test(href)) return;
    event.preventDefault();
    void call<{ ok?: boolean; problem?: string }>('cauldron_open_external', {
      url: href,
    })
      .then((res) => {
        if (res && res.ok === false) {
          reportProblem(
            res.problem ?? `Could not open ${href} in your browser.`,
          );
        }
      })
      .catch((error: unknown) => {
        const detail = error instanceof Error ? error.message : String(error);
        reportProblem(`Could not open ${href} in your browser: ${detail}`);
      });
  });

  return true;
}
