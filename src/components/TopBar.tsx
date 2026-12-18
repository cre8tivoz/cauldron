import { PublishingIcon, SelectIcon } from './Icons';
import {
  Check,
  ChevronDown,
  ExternalLink,
  FolderOpen,
  Home,
  PanelLeft,
  PanelRight,
  Plus,
  Redo2,
  Undo2,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { Toggle } from './ui/toggle';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { VersionDrawer } from './VersionDrawer';

export type WorkspaceView =
  | 'projects'
  | 'build'
  | 'design'
  | 'content'
  | 'seo'
  | 'library'
  | 'quality'
  | 'publish';

export type StageMode = 'edit' | 'preview';

type Props = {
  site: CauldronSite | null;
  view: WorkspaceView;
  picking: boolean;
  busy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  agentCollapsed: boolean;
  inspectorCollapsed: boolean;
  stageMode: StageMode;
  runs: CauldronRun[];
  recentProjects: CauldronRecent[];
  recentProjectsProblem?: string | null;
  projectMenuOpen: boolean;
  onProjectMenuOpenChange: (open: boolean) => void;
  onStageModeChange: (mode: StageMode) => void;
  onUndoRun: (id: string) => void;
  onRefreshRuns: () => void;
  versionHistoryOpen: boolean;
  onVersionHistoryOpenChange: (open: boolean) => void;
  onOpen: () => void;
  onOpenPath: (root: string) => void;
  onNewProject: () => void;
  onProjects: () => void;
  onPublish: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onTogglePick: () => void;
  onToggleAgent: () => void;
  onToggleInspector: () => void;
};

export function TopBar({
  site,
  view,
  picking,
  busy,
  canUndo,
  canRedo,
  agentCollapsed,
  inspectorCollapsed,
  stageMode,
  runs,
  recentProjects,
  recentProjectsProblem,
  projectMenuOpen,
  onProjectMenuOpenChange,
  onStageModeChange,
  onUndoRun,
  onRefreshRuns,
  versionHistoryOpen,
  onVersionHistoryOpenChange,
  onOpen,
  onOpenPath,
  onNewProject,
  onProjects,
  onPublish,
  onUndo,
  onRedo,
  onTogglePick,
  onToggleAgent,
  onToggleInspector,
}: Props) {
  const showAgentToggle = view === 'build' || view === 'quality';
  const showInspectorToggle = view === 'build';
  const showStageModes = view === 'build';
  const switchableRecents = recentProjects
    .filter((project) => !project.missing)
    .slice(0, 8);

  return (
    <header className="topbar" aria-label="Application toolbar">
      <div className="topbar-left">
        <DropdownMenu
          open={projectMenuOpen}
          onOpenChange={onProjectMenuOpenChange}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <DropdownMenuTrigger asChild>
                  <button
                    className="topbar-project-btn"
                    type="button"
                    aria-label="Switch project"
                  >
                    <span className="site-name">
                      {site ? site.name : 'No site open'}
                    </span>
                    <ChevronDown size={12} />
                  </button>
                </DropdownMenuTrigger>
              </span>
            </TooltipTrigger>
            <TooltipContent>Switch project</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start">
            {recentProjectsProblem ? (
              <>
                <div
                  role="alert"
                  className="px-2 py-1.5 text-xs text-destructive max-w-64 whitespace-normal"
                >
                  {recentProjectsProblem}
                </div>
                <DropdownMenuSeparator />
              </>
            ) : null}
            {switchableRecents.length > 0 ? (
              <>
                <DropdownMenuLabel>Recent projects</DropdownMenuLabel>
                {switchableRecents.map((project) => (
                  <DropdownMenuItem
                    key={project.path}
                    onSelect={() => onOpenPath(project.path)}
                  >
                    <Check
                      size={14}
                      style={{
                        opacity: project.path === site?.root ? 1 : 0,
                      }}
                    />
                    <span className="truncate max-w-56">{project.name}</span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuItem onSelect={onProjects}>
              <Home size={14} />
              <span>All projects…</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onOpen} disabled={busy}>
              <FolderOpen size={14} />
              <span>Open folder…</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onNewProject}>
              <Plus size={14} />
              <span>New project…</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {site ? (
          <span className="site-meta-badge">
            Astro {site.astroVersion} · {site.packageManager}
          </span>
        ) : null}
      </div>

      <span className="spacer" />

      <div className="topbar-right">
        {site && (showAgentToggle || showInspectorToggle) ? (
          <div
            className="button-group"
            role="group"
            aria-label="Workspace panels"
          >
            {showAgentToggle ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="rounded-none border-r border-border last:border-r-0"
                    type="button"
                    onClick={onToggleAgent}
                    aria-pressed={!agentCollapsed}
                  >
                    <PanelLeft size={14} />
                    <span>Agent</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {agentCollapsed ? 'Show Agent panel' : 'Hide Agent panel'}
                </TooltipContent>
              </Tooltip>
            ) : null}
            {showInspectorToggle ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="rounded-none border-r border-border last:border-r-0"
                    type="button"
                    onClick={onToggleInspector}
                    aria-pressed={!inspectorCollapsed}
                  >
                    <PanelRight size={14} />
                    <span>Element</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {inspectorCollapsed
                    ? 'Show Element panel'
                    : 'Hide Element panel'}
                </TooltipContent>
              </Tooltip>
            ) : null}
          </div>
        ) : null}

        {showStageModes && site ? (
          <ToggleGroup
            type="single"
            value={stageMode}
            onValueChange={(next) => {
              if (next) onStageModeChange(next as StageMode);
            }}
            aria-label="Stage mode"
          >
            <ToggleGroupItem value="edit">Edit</ToggleGroupItem>
            <ToggleGroupItem value="preview">Preview</ToggleGroupItem>
          </ToggleGroup>
        ) : null}

        {site ? (
          <VersionDrawer
            runs={runs}
            onUndo={onUndoRun}
            onRefresh={onRefreshRuns}
            open={versionHistoryOpen}
            onOpenChange={onVersionHistoryOpenChange}
          />
        ) : null}

        {site ? (
          <div className="button-group" role="group" aria-label="History">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-none border-r border-border last:border-r-0"
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  aria-label="Undo"
                >
                  <Undo2 size={14} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Undo (⌘Z)</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-none border-r border-border last:border-r-0"
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  aria-label="Redo"
                >
                  <Redo2 size={14} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Redo (⇧⌘Z)</TooltipContent>
            </Tooltip>
          </div>
        ) : null}

        {site && view === 'build' ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <Toggle
                  variant="outline"
                  pressed={picking}
                  onPressedChange={() => onTogglePick()}
                >
                  <SelectIcon size={13} />
                  <span>Select</span>
                </Toggle>
              </span>
            </TooltipTrigger>
            <TooltipContent>
              Click an element in the preview to edit it
            </TooltipContent>
          </Tooltip>
        ) : null}

        {site ? (
          <Button
            className="publish-cta-btn border border-transparent aria-[current=page]:border-accent-border aria-[current=page]:bg-accent aria-[current=page]:text-accent-strong aria-[current=page]:hover:bg-accent"
            type="button"
            onClick={onPublish}
            aria-current={view === 'publish' ? 'page' : undefined}
          >
            <PublishingIcon size={14} />
            <span>Publish</span>
          </Button>
        ) : (
          <Button type="button" onClick={onOpen} disabled={busy}>
            <ExternalLink size={13} />
            <span>Open site</span>
          </Button>
        )}
      </div>
    </header>
  );
}
