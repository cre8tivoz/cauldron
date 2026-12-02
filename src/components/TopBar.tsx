import { PublishingIcon, SelectIcon } from './Icons';
import {
  ChevronDown,
  ExternalLink,
  PanelLeft,
  PanelRight,
  Redo2,
  Undo2,
} from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './ui/tooltip';
import { Button } from './ui/button';

export type WorkspaceView =
  | 'projects'
  | 'build'
  | 'design'
  | 'content'
  | 'seo'
  | 'library'
  | 'quality'
  | 'publish';

type Props = {
  site: CauldronSite | null;
  view: WorkspaceView;
  picking: boolean;
  busy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  agentCollapsed: boolean;
  inspectorCollapsed: boolean;
  onOpen: () => void;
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
  onOpen,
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

  return (
    <header className="topbar" aria-label="Application toolbar">
      <div className="topbar-left">
        <button
          className="topbar-project-btn"
          type="button"
          onClick={onProjects}
          title="Switch project"
        >
          <span className="site-name">{site ? site.name : 'No site open'}</span>
          <ChevronDown size={12} />
        </button>

        {site ? (
          <span className="site-meta-badge">
            Astro {site.astroVersion} · {site.packageManager}
          </span>
        ) : null}
      </div>

      <span className="spacer" />

      <div className="topbar-right">
        {showAgentToggle || showInspectorToggle ? (
          <div
            className="button-group"
            role="group"
            aria-label="Workspace panels"
          >
            {showAgentToggle ? (
              <Button
                variant="ghost"
                size="sm"
                className="panel-toggle-btn"
                type="button"
                onClick={onToggleAgent}
                aria-pressed={!agentCollapsed}
                title={agentCollapsed ? 'Show Agent panel' : 'Hide Agent panel'}
              >
                <PanelLeft size={14} />
                <span>Agent</span>
              </Button>
            ) : null}
            {showInspectorToggle ? (
              <Button
                variant="ghost"
                size="sm"
                className="panel-toggle-btn"
                type="button"
                onClick={onToggleInspector}
                aria-pressed={!inspectorCollapsed}
                title={
                  inspectorCollapsed
                    ? 'Show Element panel'
                    : 'Hide Element panel'
                }
              >
                <PanelRight size={14} />
                <span>Element</span>
              </Button>
            ) : null}
          </div>
        ) : null}

        {site ? (
          <TooltipProvider delayDuration={250}>
            <div className="button-group" role="group" aria-label="History">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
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
          </TooltipProvider>
        ) : null}

        {site && view === 'build' ? (
          <button
            className={`button ${picking ? 'active-tool' : ''}`}
            type="button"
            onClick={onTogglePick}
            aria-pressed={picking}
            title="Click an element in the preview to edit it"
          >
            <SelectIcon size={13} />
            <span>Select</span>
          </button>
        ) : null}

        {site ? (
          <Button
            className="publish-cta-btn"
            type="button"
            onClick={onPublish}
            aria-current={view === 'publish' ? 'page' : undefined}
          >
            <PublishingIcon size={14} />
            <span>Publish</span>
          </Button>
        ) : (
          <Button
            className="open-site-btn"
            type="button"
            onClick={onOpen}
            disabled={busy}
          >
            <ExternalLink size={13} />
            <span>Open site</span>
          </Button>
        )}
      </div>
    </header>
  );
}
