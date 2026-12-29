/**
 * Design tokens: the only place raw colour, size and motion values live.
 * Framework-free on purpose, so the content script can share them without
 * pulling MUI into every page. Rules and rationale: DESIGN.md.
 */
export type ColorMode = 'light' | 'dark';

export interface ColorTokens {
  readonly canvas: string;
  readonly surface: string;
  readonly raised: string;
  readonly ink: string;
  readonly inkMuted: string;
  /** Decorative separators only; never the sole boundary of a control. */
  readonly hairline: string;
  /** Boundary of inputs and checkboxes; holds 3:1 against every surface. */
  readonly controlLine: string;
  readonly accent: string;
  readonly accentHover: string;
  readonly onAccent: string;
  readonly success: string;
  readonly warning: string;
  readonly error: string;
  readonly errorHover: string;
  readonly onError: string;
  readonly info: string;
  readonly hover: string;
  readonly selected: string;
  readonly scrim: string;
  readonly overlayShadow: string;
}

export const colorTokens: Record<ColorMode, ColorTokens> = {
  light: {
    canvas: '#F5F8F7',
    surface: '#FFFFFF',
    raised: '#EBF1EF',
    ink: '#15211F',
    inkMuted: '#4C5F5B',
    hairline: 'rgba(21, 33, 31, 0.10)',
    controlLine: '#768985',
    accent: '#1C6B69',
    accentHover: '#144F4E',
    onAccent: '#FFFFFF',
    success: '#1B6B45',
    warning: '#7F4F00',
    error: '#AE332B',
    errorHover: '#8C2620',
    onError: '#FFFFFF',
    info: '#28617F',
    hover: 'rgba(21, 33, 31, 0.05)',
    selected: 'rgba(28, 107, 105, 0.10)',
    scrim: 'rgba(21, 33, 31, 0.45)',
    overlayShadow: '0 8px 24px rgba(20, 60, 58, 0.16)',
  },
  dark: {
    canvas: '#0F1615',
    surface: '#17201F',
    raised: '#202B2A',
    ink: '#E4ECEA',
    inkMuted: '#A3B4B0',
    hairline: 'rgba(228, 236, 234, 0.10)',
    controlLine: '#768985',
    accent: '#62BFBA',
    accentHover: '#83D0CC',
    onAccent: '#08201F',
    success: '#6FC698',
    warning: '#E5B45E',
    error: '#F1968D',
    errorHover: '#F6B1AA',
    onError: '#33100D',
    info: '#82BDD8',
    hover: 'rgba(228, 236, 234, 0.06)',
    selected: 'rgba(98, 191, 186, 0.14)',
    scrim: 'rgba(5, 10, 9, 0.60)',
    overlayShadow: '0 8px 24px rgba(2, 14, 13, 0.50)',
  },
};

/** 13px base, 1.2 ratio, rounded to whole pixels. */
export const typeScale = { xs: 11, sm: 13, md: 16, lg: 19, xl: 23, display: 28 } as const;

export const fontFamily = {
  sans: '-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
  mono: 'ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, "Liberation Mono", monospace',
} as const;

export const fontWeight = { regular: 400, strong: 600 } as const;

/** One MUI spacing unit. Half units (4px) are allowed inside a component. */
export const SPACE_UNIT = 8;

export const radius = { small: 4, control: 8, container: 12 } as const;

/** Desktop hit area, and the size of a touch target. */
export const target = { desktop: 32, primary: 40, touch: 44 } as const;

export const motion = { duration: 200, easing: 'cubic-bezier(0.2, 0, 0, 1)' } as const;

export const layout = {
  panelWidth: 580,
  panelWidthExpanded: 800,
  settingsWidth: 720,
  /** ~70 characters at 13px. */
  proseWidth: 440,
  scrollRegion: 320,
} as const;
