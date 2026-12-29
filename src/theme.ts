import type { CSSProperties } from 'react';
import { createTheme, Theme, Shadows } from '@mui/material/styles';
import {
  ColorMode, colorTokens, fontFamily, fontWeight, motion, radius, SPACE_UNIT, typeScale,
} from '@/designTokens';
import { componentOverrides } from '@/themeComponents';

declare module '@mui/material/styles' {
  interface TypographyVariants { mono: CSSProperties; monoSmall: CSSProperties }
  interface TypographyVariantsOptions { mono?: CSSProperties; monoSmall?: CSSProperties }
  interface Palette { raised: string; controlLine: string }
  interface PaletteOptions { raised?: string; controlLine?: string }
}
declare module '@mui/material/Typography' {
  interface TypographyPropsVariantOverrides { mono: true; monoSmall: true }
}

const rem = (px: number) => `${px / 16}rem`;

function buildTypography() {
  const body = { fontSize: rem(typeScale.sm), lineHeight: 1.5, letterSpacing: 0 };
  const title = (size: number, letterSpacing = '-0.01em') => ({
    fontSize: rem(size), fontWeight: fontWeight.strong, lineHeight: 1.3, letterSpacing,
  });
  const mono = { fontFamily: fontFamily.mono, fontVariantNumeric: 'tabular-nums', letterSpacing: 0, lineHeight: 1.5 };
  return {
    // 14 keeps MUI's px→rem coefficient at 1, so its own sizes are not rescaled.
    fontSize: 14,
    fontFamily: fontFamily.sans,
    fontWeightRegular: fontWeight.regular,
    fontWeightMedium: fontWeight.strong,
    fontWeightBold: fontWeight.strong,
    h1: title(typeScale.display, '-0.03em'),
    h2: title(typeScale.xl, '-0.02em'),
    h3: title(typeScale.lg, '-0.02em'),
    h4: title(typeScale.md),
    h5: title(typeScale.md),
    h6: title(typeScale.md),
    subtitle1: { ...body, fontWeight: fontWeight.strong },
    subtitle2: { ...body, fontWeight: fontWeight.strong },
    body1: body,
    body2: body,
    button: { ...body, fontWeight: fontWeight.strong, textTransform: 'none' as const },
    caption: { ...body, fontSize: rem(typeScale.xs) },
    mono: { ...mono, fontSize: rem(typeScale.sm) },
    monoSmall: { ...mono, fontSize: rem(typeScale.xs) },
  };
}

export function createAppTheme(mode: ColorMode): Theme {
  const c = colorTokens[mode];
  const status = (main: string) => ({ main, light: main, dark: main, contrastText: c.surface });
  // Only overlays float, so there is a single elevation above "flat".
  const shadows = Array.from({ length: 25 }, (_, i) => (i === 0 ? 'none' : c.overlayShadow)) as unknown as Shadows;

  return createTheme({
    spacing: SPACE_UNIT,
    breakpoints: { values: { xs: 0, sm: 480, md: 768, lg: 1024, xl: 1440 } },
    shape: { borderRadius: radius.control },
    shadows,
    palette: {
      mode,
      primary: { main: c.accent, light: c.accent, dark: c.accentHover, contrastText: c.onAccent },
      secondary: { main: c.inkMuted, light: c.inkMuted, dark: c.ink, contrastText: c.surface },
      success: status(c.success),
      warning: status(c.warning),
      info: status(c.info),
      error: { main: c.error, light: c.error, dark: c.errorHover, contrastText: c.onError },
      background: { default: c.canvas, paper: c.surface },
      text: { primary: c.ink, secondary: c.inkMuted },
      divider: c.hairline,
      raised: c.raised,
      controlLine: c.controlLine,
      action: { hover: c.hover, selected: c.selected, active: c.inkMuted },
    },
    transitions: {
      duration: {
        shortest: motion.duration, shorter: motion.duration, short: motion.duration, standard: motion.duration,
        complex: motion.duration, enteringScreen: motion.duration, leavingScreen: motion.duration,
      },
    },
    typography: buildTypography(),
    components: componentOverrides,
  });
}
