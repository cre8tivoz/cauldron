/**
 * Shared IPC domain types exchanged between the Tauri v2 bridge
 * (`src/tauri-bridge.ts`) and the React renderer. Derived globally via
 * `src/declarations.d.ts`.
 */

export type CauldronSite = {
  root: string;
  name: string;
  astroVersion: string;
  packageManager: 'npm' | 'pnpm' | 'yarn';
  hasDependencies: boolean;
  missingPackages?: string[];
  buildError?: string | null;
};

export type CauldronSelection = {
  id: string;
  baseHash: string;
  file: string;
  line: number;
  column: number;
  name: string;
  text: string;
  textEditable: boolean;
  textEditReason?: string;
  attributes: Array<{ name: string; value: string }>;
  style: Record<string, string>;
  responsiveId?: string | null;
  responsiveStyles?: {
    tablet: Record<string, string>;
    phone: Record<string, string>;
  };
  pageUrl: string;
  domPath: string;
  history: { canUndo: boolean; canRedo: boolean };
};

export type CauldronDraft = {
  key: string;
  file: string;
  line: number;
  column: number;
  name: string;
  field: string;
  value: string;
  baseHash?: string;
  schemaHash?: string;
  savedAt: number;
};

export type CauldronDirectionSummary = {
  id: string;
  name: string;
  forWhom: string;
  learnedFrom: string;
  colours: Record<string, string>;
  fonts: { display: string; body: string; detail?: string };
  typeScale: number[];
  spacing: number[];
  radii: number[];
  character: string;
  watch: string;
  structure: {
    density: string;
    displayType: string;
    surfaces: string;
    states: string;
    mobile: string;
  };
};

export type CauldronAgentEvent =
  | { type: 'session' }
  | { type: 'text'; text: string; delta?: boolean }
  | { type: 'tool'; name: string; paths?: string[] }
  | { type: 'status'; text: string }
  | { type: 'done'; text: string }
  | { type: 'error'; text: string };

export type QualityFinding = {
  id: string;
  label: string;
  status: 'pass' | 'fail' | 'unknown' | 'info';
  kind: 'measured' | 'failure' | 'opinion';
  detail: string;
  page?: string;
  width?: number;
  scope?: 'site' | 'change';
};

export type QualityReport = {
  built: boolean;
  builtAt: string;
  buildLog: string;
  findings: QualityFinding[];
  measured: Array<{ label: string; value: string }>;
};

export type CauldronShowcasePalette = {
  id: string;
  label: string;
  bg: string;
  primary: string;
  accent: string;
};

export type CauldronPiece = {
  id: string;
  name: string;
  category: string;
  description: string;
  licence: string;
  source: string;
  needsScript: boolean;
  codeAllowed: boolean;
  previewHtml: string;
  directionName: string;
};

export type CauldronPageSection = {
  index: number;
  tag: string;
  libraryReplaceable?: boolean;
  name: string;
  anchorId: string | null;
  line: number;
  column?: number;
  preview: string;
};

export type CauldronPageSectionResult = {
  ok: boolean;
  sections?: CauldronPageSection[];
  problem?: string;
  hash?: string;
  file?: string;
};

export type CauldronStockPhoto = {
  id: string;
  title: string;
  photographer: string;
  source: 'Unsplash' | 'Pexels';
  sourceUrl: string;
  thumbUrl: string;
  fullUrl: string;
  directionId: string;
  category: string;
};

export type CauldronCollection = {
  name: string;
  schemaHash: string;
  fields: Array<{
    name: string;
    type: 'text' | 'number' | 'boolean' | 'date' | 'list' | 'unknown';
    options?: string[];
    optional: boolean;
  }>;
  entries: Array<{ id: string; file: string; hash: string }>;
};

export type CauldronEntry = {
  file: string;
  hash: string;
  values: Record<string, string>;
  text: string;
  frontmatter: boolean;
  schemaHash: string;
};

export type CauldronSeoValues = {
  title: string;
  description: string;
  image: string;
  imageAlt: string;
  noindex: boolean;
};

export type CauldronSeoEntrySummary = {
  id: string;
  kind: 'page' | 'content';
  label: string;
  route: string | null;
  file: string;
  title: string;
  description: string;
  image: string;
  imageAlt: string;
  noindex: boolean;
  issues: string[];
};

export type CauldronSeoEntryDetail = {
  id: string;
  kind: 'page' | 'content';
  label: string;
  route: string | null;
  file: string;
  storage: 'layout-props' | 'page-head' | 'frontmatter';
  layoutFile: string | null;
  hash: string;
  fields: {
    title: { value: string; inherited?: string; locked?: string };
    description: { value: string; inherited?: string; locked?: string };
    image: { value: string; inherited?: string; locked?: string };
    imageAlt: { value: string; inherited?: string; locked?: string };
    noindex: { value: boolean; inherited?: boolean; locked?: string };
  };
};

export type CauldronRun = {
  id: string;
  tool: string;
  prompt: string;
  status: 'running' | 'finished' | 'failed';
  note: string;
  startedAt: number;
  finishedAt: number | null;
  files: string[];
  deletedFiles?: string[];
  /** Files modified directly by the agent outside Cauldron's checked actions (WDL-159). */
  directEdits?: string[];
  problems?: string[];
  undoAvailable?: boolean;
  highlighted: Array<{
    file: string;
    loc: string;
    text: string;
    label: string;
    removed?: boolean;
  }>;
  cssChanges?: Array<{
    file: string;
    selector: string;
    status: 'added' | 'changed' | 'removed';
    label: string;
  }>;
  otherPages?: Array<{
    file: string;
    page: string;
  }>;
};

export type WriteOutcome = {
  ok: boolean;
  problem?: string;
  conflict?: { file: string; diskText: string; reason: string };
  selection?: CauldronSelection;
};

export type CauldronProjectPalette = {
  bg: string;
  surface: string;
  ink: string;
  primary: string;
  line: string;
};

export type CauldronRecent = {
  path: string;
  name: string;
  addedAt: number;
  lastOpenedAt: number | null;
  /** The folder is gone or moved; the entry stays for cleanup or re-pointing. */
  missing: boolean;
  /** The project has its dependencies (node_modules/.bin/astro) ready. */
  prepared: boolean;
  /** Cached JPEG snapshot data URL captured from the live preview (WDL-174). */
  thumbnailUrl?: string | null;
  /** Site colour tokens from cauldron/tokens.css for fallback card previews. */
  palette?: CauldronProjectPalette | null;
};

export type CauldronDependencySetup = {
  manager: 'npm' | 'pnpm' | 'yarn';
  lockfile: string | null;
  hasNodeModules: boolean;
  hasAstroBin: boolean;
  conflict: string | null;
};

/** What opening a project can answer with (issue 32). */
export type CauldronOpenResult =
  | { site: CauldronSite }
  | { cancelled: true }
  | { picked: string }
  | { problem: string; detail?: string }
  | {
      needsPreparation: true;
      problem: string;
      setup: CauldronDependencySetup;
    }
  | { needsConfirm: true; root: string; problem: string };

export type CauldronPrepareEvent =
  | { root: string; type: 'progress'; text: string }
  | {
      root: string;
      type: 'done';
      ok: boolean;
      problem: string | null;
      detail: string;
    };

export type CauldronStarterTemplate = {
  id: 'sunday-table' | 'penta' | 'good-trade' | 'the-desk' | 'minimal';
  name: string;
  category: string;
  description: string;
  direction: string;
  directionId: string;
  badge: string;
  swatches: string[];
  fonts: string;
  pages: string[];
  previewHtml: string;
};

export type CauldronCreatedProject = {
  root: string;
  name: string;
  astroVersion: string;
  slug: string;
};

/** Bring your own AI key (WDL-243). The renderer never sees a key. */
export type CauldronAiProvider =
  /** Retired legacy provider kept only so older Electron settings can be detected and migrated. */
  'anthropic' | 'openai' | 'openrouter' | 'ollama';

export type CauldronAiFailureKind =
  | 'authorization'
  | 'credits'
  | 'rate-limit'
  | 'model'
  | 'connection'
  | 'unknown';

export type CauldronAiStatus = {
  settings: { provider: CauldronAiProvider; model: string; baseUrl?: string };
  keychain: boolean;
  keys: Record<CauldronAiProvider, boolean>;
  pickerOrder?: string[];
};

export type CauldronAiResult =
  | { ok: true; status: CauldronAiStatus }
  | { ok: false; problem: string };

export type CauldronHermesStatus = {
  installed: boolean;
  profileExists: boolean;
  profileDir: string;
};

export type CauldronHermesSetupResult =
  | { ok: true; status: CauldronHermesStatus }
  | { ok: false; problem: string };

export const CAULDRON_EVENTS = [
  'cauldron:site',
  'cauldron:preview',
  'cauldron:status',
  'cauldron:problem',
  'cauldron:selection',
  'cauldron:history',
  'cauldron:preview-height',
  'cauldron:exit-preview',
  'cauldron:drafts',
  'cauldron:agent-event',
  'cauldron:agent-done',
  'cauldron:menu',
  'cauldron:prepare-progress',
] as const;

export type CauldronEventName = (typeof CAULDRON_EVENTS)[number];

export interface CauldronApi {
  openSiteDialog: () => Promise<
    | { cancelled: true }
    | { picked: string }
    | { problem: string; detail: string }
  >;
  openSite: (root: string) => Promise<CauldronOpenResult>;
  state: () => Promise<{
    site: CauldronSite | null;
    running: boolean;
    url: string | null;
    status: string[];
    problem?: string | null;
    direction?: CauldronDirectionSummary | null;
    selection: CauldronSelection | null;
    drafts: CauldronDraft[];
    history?: { canUndo: boolean; canRedo: boolean };
  }>;

  startPreview: () => Promise<
    { url: string } | { problem: string; detail: string }
  >;
  stopPreview: () => Promise<boolean>;
  reloadPreview: () => Promise<boolean>;
  openPreviewPage: (
    page: string,
  ) => Promise<{ ok: boolean; url?: string; problem?: string }>;
  setPreviewBounds: (bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => Promise<boolean>;
  pickMode: (on: boolean) => Promise<boolean>;
  setCompareFrames: (frames: unknown) => Promise<boolean>;

  applyText: (value: string) => Promise<WriteOutcome>;
  applyAttribute: (name: string, value: string | null) => Promise<WriteOutcome>;
  applyStyle: (
    properties: Record<string, string>,
    layer?: 'base' | 'tablet' | 'phone',
  ) => Promise<WriteOutcome>;
  forceWrite: (operation: unknown) => Promise<WriteOutcome>;

  startRun: (payload: {
    tool: string;
    prompt: string;
  }) => Promise<{ ok: boolean; run?: CauldronRun; problem?: string }>;
  finishRun: (
    id: string,
  ) => Promise<{ ok: boolean; run?: CauldronRun; problem?: string }>;
  undoRun: (
    id: string,
  ) => Promise<{ ok: boolean; problem?: string; clashes?: string[] }>;
  runs: () => Promise<CauldronRun[]>;
  highlight: (id: string, on: boolean) => Promise<boolean>;
  runAction: (
    request: unknown,
  ) => Promise<{ ok: boolean; [key: string]: unknown }>;
  actionCatalogue: () => Promise<Array<{ name: string; what: string }>>;

  directions: () => Promise<CauldronDirectionSummary[]>;
  direction: () => Promise<CauldronDirectionSummary | null>;
  referenceDirection: (url: string) => Promise<{
    ok: boolean;
    problem?: string;
    direction?: CauldronDirectionSummary;
  }>;
  setDirection: (id: string) => Promise<{ ok: boolean; problem?: string }>;
  agentSend: (payload: {
    tool: string;
    request: string;
  }) => Promise<{ ok: boolean; runId?: string; problem?: string }>;
  agentCancel: () => Promise<boolean>;
  aiStatus: () => Promise<CauldronAiStatus>;
  aiSettings: (next: {
    provider: string;
    model: string;
  }) => Promise<CauldronAiResult>;
  aiSaveKey: (provider: string, key: string) => Promise<CauldronAiResult>;
  aiRemoveKey: (provider: string) => Promise<CauldronAiResult>;
  aiTest: () => Promise<{
    ok: boolean;
    failure?: CauldronAiFailureKind | null;
    problem?: string;
  }>;
  hermesStatus: () => Promise<CauldronHermesStatus>;
  hermesCreateProfile: () => Promise<CauldronHermesSetupResult>;
  collections: () => Promise<{ collections: CauldronCollection[] }>;
  entry: (file: string) => Promise<CauldronEntry | { problem: string }>;
  saveEntry: (payload: {
    file: string;
    baseHash: string;
    change: Record<string, string>;
    keepMine?: boolean;
  }) => Promise<{
    ok: boolean;
    problem?: string;
    hash?: string;
    conflict?: boolean;
    conflictCopy?: string;
  }>;
  seoList: () => Promise<{
    entries: CauldronSeoEntrySummary[];
    images: string[];
  }>;
  seoRead: (
    file: string,
  ) => Promise<CauldronSeoEntryDetail | { problem: string }>;
  seoSave: (payload: {
    file: string;
    baseHash: string;
    changes: Partial<CauldronSeoValues>;
  }) => Promise<{
    ok: boolean;
    entry?: CauldronSeoEntryDetail;
    conflict?: boolean;
    problem?: string;
  }>;
  library: () => Promise<{
    pieces: CauldronPiece[];
    links: Array<{ name: string; url: string; why: string }>;
    palettes: CauldronShowcasePalette[];
  }>;
  libraryPreview: (payload: { pieceId: string; paletteId: string }) => Promise<{
    ok: boolean;
    html?: string;
    directionName?: string;
    problem?: string;
  }>;
  repoState: () => Promise<{
    isRepo: boolean;
    branch: string;
    changes: Array<{ status: string; file: string }>;
    hasRemote: boolean;
    remote: string | null;
    lastCommit: string;
    unpushed: number;
  }>;
  publish: (payload: {
    message: string;
    push: boolean;
    unsavedBuffers?: number;
  }) => Promise<{
    ok: boolean;
    problem?: string;
    details?: string;
    committed?: number;
    pushed?: boolean;
    commit?: string;
    upload?: string;
    message?: string;
  }>;
  exportStatic: () => Promise<{
    ok: boolean;
    distPath?: string;
    previewUrl?: string;
    opened?: boolean;
    openProblem?: string | null;
    problem?: string;
    log?: string;
  }>;
  openDistFolder: () => Promise<{
    ok: boolean;
    distPath?: string;
    problem?: string;
  }>;
  deployCloudflare: (
    projectName?: string,
    options?: { writeWranglerConfig?: boolean },
  ) => Promise<{
    ok: boolean;
    url?: string;
    note?: string;
    isAuthError?: boolean;
    createdFiles?: string[];
    problem?: string;
    log?: string;
  }>;
  deployVercel: (projectName?: string) => Promise<{
    ok: boolean;
    url?: string;
    note?: string;
    isAuthError?: boolean;
    problem?: string;
    log?: string;
  }>;
  deployGitHubPages: (repoName?: string) => Promise<{
    ok: boolean;
    url?: string;
    note?: string;
    isAuthError?: boolean;
    problem?: string;
    log?: string;
  }>;
  stockPhotos: (
    query?: string,
    directionId?: string,
  ) => Promise<CauldronStockPhoto[]>;
  saveAssetImage: (payload: {
    fileName: string;
    base64: string;
  }) => Promise<
    { ok: true; relativePath: string } | { ok: false; problem: string }
  >;
  saveStockPhoto: (payload: {
    photoId: string;
    url: string;
  }) => Promise<
    { ok: true; relativePath: string } | { ok: false; problem: string }
  >;
  qualityRun: (payload: { pages?: string[] }) => Promise<QualityReport>;
  addPiece: (payload: {
    pieceId: string;
    page: string;
    mode: 'add' | 'replace';
    replaceSelector?: string;
    baseHash?: string;
  }) => Promise<{
    ok: boolean;
    problem?: string;
    componentFile?: string;
    page?: string;
    replaced?: string;
    reusedExisting?: boolean;
    runId?: string;
  }>;
  pageSections: (page: string) => Promise<CauldronPageSectionResult>;
  reorderPageSections: (payload: {
    page: string;
    fromIndex: number;
    toIndex: number;
    baseHash: string;
  }) => Promise<CauldronPageSectionResult>;
  deletePageSection: (payload: {
    page: string;
    sectionIndex: number;
    baseHash: string;
  }) => Promise<CauldronPageSectionResult>;
  setPageSectionAnchor: (payload: {
    page: string;
    sectionIndex: number;
    anchorId: string;
    baseHash: string;
  }) => Promise<CauldronPageSectionResult>;
  duplicatePageSection: (payload: {
    page: string;
    sectionIndex: number;
    baseHash: string;
  }) => Promise<CauldronPageSectionResult>;
  insertPageSection: (payload: {
    page: string;
    afterIndex: number;
    sectionCode?: string;
    pieceId?: string;
    baseHash: string;
  }) => Promise<CauldronPageSectionResult>;

  refreshSelection: () => Promise<CauldronSelection | null>;
  undo: () => Promise<{ ok: boolean; problem?: string }>;
  redo: () => Promise<{ ok: boolean; problem?: string }>;
  textUndo: () => Promise<boolean>;
  textRedo: () => Promise<boolean>;
  clearSelection: () => Promise<boolean>;

  contentDraft: (payload: {
    file: string;
    field: string;
    value: string | null;
    baseHash: string;
    schemaHash: string;
  }) => Promise<boolean>;
  saveDrafts: (drafts: CauldronDraft[]) => Promise<boolean>;
  /** `root` pins the merge to that project; backend refuses it after a switch. */
  mergeDrafts: (drafts: CauldronDraft[], root?: string) => Promise<boolean>;
  /** `root` pins the removal to that project; backend refuses it after a switch. */
  removeDrafts: (keys: string[], root?: string) => Promise<boolean>;
  discardDrafts: () => Promise<boolean>;
  restoreDraft: (
    draft: CauldronDraft,
  ) => Promise<{ ok: boolean; problem?: string }>;
  restoreAllDrafts: () => Promise<{
    ok: boolean;
    restored: number;
    failed: number;
    problem?: string;
  }>;
  newPage: (page: {
    path: string;
    title: string;
  }) => Promise<
    | { ok: true; file: string; url: string | null }
    | { ok?: false; file?: string; problem: string }
  >;

  projectsHome: () => Promise<{
    problem: string | null;
    projects: CauldronRecent[];
  }>;
  createProject: (payload: {
    name: string;
    parent: string;
    template?: string;
    directionId?: string;
  }) => Promise<
    | { ok: true; project: CauldronCreatedProject }
    | { problem: string; detail: string }
  >;
  starterTemplates: () => Promise<CauldronStarterTemplate[]>;
  chooseProjectParent: () => Promise<{
    cancelled: boolean;
    path: string | null;
  }>;
  detectDependencies: (root: string) => Promise<{
    site: CauldronSite | null;
    problem: string | null;
    setup: CauldronDependencySetup;
  }>;
  prepareDependencies: (
    root: string,
  ) => Promise<{ ok: boolean; problem?: string }>;
  cancelPrepare: () => Promise<boolean>;
  installMissingPackages: (packages?: string[]) => Promise<{
    ok: boolean;
    cancelled?: boolean;
    timedOut?: boolean;
    manager?: string;
    storeDir?: string;
    log?: string;
    problem?: string;
    site?: CauldronSite;
  }>;
  cancelInstallPackages: () => Promise<boolean>;
  removeRecent: (
    projectPath: string,
  ) => Promise<{ ok: boolean; problem?: string }>;
  /** Test-only preview introspection; the backend answers only under test mode. */
  testPreviewIntrospect: () => Promise<unknown>;

  on: (
    channel: CauldronEventName,
    callback: (payload: never) => void,
  ) => () => void;
}
