import { DIRECTIONS, type DesignDirection } from './directions';

/**
 * The library showcase runs across 8 distinct, high-contrast visual worlds
 * (4 dark studio worlds and 4 saturated editorial worlds) so browsing shows
 * real visual range rather than uniform beige pastels. Inserting a component
 * still adopts the open site's own direction (see addPiece / tokens.css);
 * these palettes drive only the showcase stage.
 */
type Palette = {
  label: string;
  base: string;
  colours: Record<string, string>;
};

const PALETTES: Record<string, Palette> = {
  'obsidian-violet': {
    label: 'Obsidian Violet',
    base: 'the-edit',
    colours: {
      bg: '#0b0b12',
      surface: '#151522',
      ink: '#f4f4fa',
      muted: '#a6a4be',
      primary: '#a78bfa',
      'primary-text': '#c4b5fd',
      'primary-deep': '#ddd6fe',
      accent: '#22d3ee',
      line: '#28263d',
    },
  },
  'cobalt-studio': {
    label: 'Electric Cobalt',
    base: 'the-edit',
    colours: {
      bg: '#eef2ff',
      surface: '#ffffff',
      ink: '#0f172a',
      muted: '#475569',
      primary: '#1b44b8',
      'primary-text': '#1b44b8',
      'primary-deep': '#173799',
      accent: '#38bdf8',
      line: '#c7d2fe',
    },
  },
  'coral-pop': {
    label: 'Coral Pop',
    base: 'long-lunch',
    colours: {
      bg: '#fff3eb',
      surface: '#ffffff',
      ink: '#2d0c08',
      muted: '#6e3b30',
      primary: '#b52b0e',
      'primary-text': '#9e2208',
      'primary-deep': '#7f1d06',
      accent: '#ffb142',
      line: '#f5ccb8',
    },
  },
  'acid-noir': {
    label: 'Acid Noir',
    base: 'componine',
    colours: {
      bg: '#0c0f0a',
      surface: '#161b12',
      ink: '#f3f7ec',
      muted: '#a2b095',
      primary: '#bef264',
      'primary-text': '#bef264',
      'primary-deep': '#d9f99d',
      accent: '#34d399',
      line: '#2a3322',
    },
  },
  'berry-pulse': {
    label: 'Berry Pulse',
    base: 'niki-studio',
    colours: {
      bg: '#fdf2f8',
      surface: '#ffffff',
      ink: '#2a0820',
      muted: '#7a305b',
      primary: '#be185d',
      'primary-text': '#9d174d',
      'primary-deep': '#831843',
      accent: '#f472b6',
      line: '#f5cde2',
    },
  },
  'emerald-night': {
    label: 'Emerald Night',
    base: 'clear-ground',
    colours: {
      bg: '#061918',
      surface: '#0d2927',
      ink: '#ecfdf5',
      muted: '#8ebfb4',
      primary: '#2dd4bf',
      'primary-text': '#5eead4',
      'primary-deep': '#99f6e4',
      accent: '#fbbf24',
      line: '#1c423f',
    },
  },
  'solar-amber': {
    label: 'Solar Amber',
    base: 'after-hours',
    colours: {
      bg: '#110e0a',
      surface: '#1d1811',
      ink: '#fdf6e7',
      muted: '#b9ac92',
      primary: '#f59e0b',
      'primary-text': '#fbbf24',
      'primary-deep': '#fde68a',
      accent: '#fb7185',
      line: '#332b1f',
    },
  },
  'vermilion-press': {
    label: 'Vermilion Press',
    base: 'silver-screen',
    colours: {
      bg: '#f2f3f5',
      surface: '#ffffff',
      ink: '#0d0e11',
      muted: '#4d5058',
      primary: '#c82814',
      'primary-text': '#b32210',
      'primary-deep': '#8f190b',
      accent: '#fb923c',
      line: '#d6d8de',
    },
  },
};

export const SHOWCASE_PALETTES: ReadonlyArray<{
  id: string;
  label: string;
  bg: string;
  primary: string;
  accent: string;
}> = Object.entries(PALETTES).map(([id, palette]) => ({
  id,
  label: palette.label,
  bg: palette.colours.bg,
  primary: palette.colours.primary,
  accent: palette.colours.accent,
}));

const PIECE_PALETTE: Record<string, string> = {
  // Dark worlds (`bg`-canvas pieces)
  'gradient-headline': 'obsidian-violet',
  'command-palette': 'obsidian-violet',
  'glow-action': 'obsidian-violet',
  'post-list': 'obsidian-violet',
  'marquee-strip': 'acid-noir',
  'bento-grid': 'acid-noir',
  'split-cta-button': 'acid-noir',
  'comparison-table': 'acid-noir',
  'dot-matrix': 'emerald-night',
  'pricing-ticket': 'emerald-night',
  'faq-list': 'emerald-night',
  'dock-nav': 'emerald-night',
  'woven-cloth': 'solar-amber',
  stepper: 'solar-amber',
  'location-hours': 'solar-amber',
  // Deep-ink editorial worlds (`ink`-stage dark pieces + vivid editorial sections)
  'aurora-field': 'cobalt-studio',
  'holo-card': 'cobalt-studio',
  'specular-button': 'cobalt-studio',
  'pill-nav': 'cobalt-studio',
  'shiny-sweep': 'berry-pulse',
  'glow-cta': 'berry-pulse',
  'heading-reveal': 'berry-pulse',
  'pull-quote': 'berry-pulse',
  'spotlight-card': 'berry-pulse',
  'editorial-hero': 'coral-pop',
  'editorial-intro': 'coral-pop',
  'masonry-gallery': 'coral-pop',
  'grain-gradient': 'coral-pop',
  'team-grid': 'coral-pop',
  coverflow: 'vermilion-press',
  'stat-band': 'vermilion-press',
  'newsletter-footer': 'vermilion-press',
  'editorial-diptych': 'vermilion-press',
};

export function showcaseDirectionById(
  paletteId: string,
): DesignDirection | null {
  const palette = PALETTES[paletteId];
  if (!palette) return null;
  const base =
    DIRECTIONS.find((direction) => direction.id === palette.base) ??
    DIRECTIONS[0];
  return {
    ...base,
    id: `demo-${paletteId}`,
    name: palette.label,
    colours: palette.colours,
  };
}

export function demoDirectionFor(pieceId: string): DesignDirection {
  const key = PIECE_PALETTE[pieceId] ?? 'obsidian-violet';
  return showcaseDirectionById(key) ?? DIRECTIONS[0];
}
