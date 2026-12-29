import type { Components, Theme } from '@mui/material/styles';
import { colorTokens, radius, target, typeScale } from '@/designTokens';

type ThemedComponents = Components<Omit<Theme, 'components'>>;

const focusRing = (theme: Omit<Theme, 'components'>) => ({
  outline: `2px solid ${theme.palette.primary.main}`,
  outlineOffset: 2,
});

const base: ThemedComponents = {
  MuiCssBaseline: {
    styleOverrides: (theme) => ({
      ':root': { colorScheme: theme.palette.mode },
      ':focus-visible': focusRing(theme),
      '@media (prefers-reduced-motion: reduce)': {
        '*, *::before, *::after': {
          animationDuration: '0.01ms !important',
          animationIterationCount: '1 !important',
          transitionDuration: '0.01ms !important',
          scrollBehavior: 'auto !important',
        },
      },
    }),
  },
  MuiTypography: { defaultProps: { variantMapping: { mono: 'span', monoSmall: 'span' } } },
  MuiSvgIcon: { styleOverrides: { fontSizeSmall: { fontSize: '1rem' }, fontSizeMedium: { fontSize: '1.25rem' } } },
  MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' }, rounded: { borderRadius: radius.container } } },
  MuiAlert: {
    defaultProps: { variant: 'outlined' },
    styleOverrides: {
      root: ({ theme }) => ({
        ...theme.typography.body2,
        padding: theme.spacing(1, 1.5),
        borderRadius: radius.control,
        color: theme.palette.text.primary,
        backgroundColor: theme.palette.background.paper,
        overflowWrap: 'anywhere',
      }),
      icon: ({ theme }) => ({ padding: 0, marginRight: theme.spacing(1), fontSize: '1.25rem' }),
      message: { padding: 0, minWidth: 0 },
      // Centres a 32px button on the first 20px line without stretching the box.
      action: ({ theme }) => ({ padding: 0, margin: theme.spacing(-0.75, 0, -0.75, 'auto') }),
    },
  },
  MuiChip: {
    styleOverrides: {
      root: ({ theme }) => ({ ...theme.typography.monoSmall, height: 24, borderRadius: radius.small, backgroundColor: theme.palette.raised }),
    },
  },
  MuiTooltip: {
    defaultProps: { enterDelay: 300 },
    styleOverrides: {
      tooltip: ({ theme }) => ({
        ...theme.typography.caption,
        borderRadius: radius.small,
        color: theme.palette.background.paper,
        backgroundColor: theme.palette.text.primary,
      }),
    },
  },
  MuiLinearProgress: {
    styleOverrides: { root: ({ theme }) => ({ height: 4, borderRadius: radius.small, backgroundColor: theme.palette.raised }) },
  },
};

const LABEL_SCALE = typeScale.xs / typeScale.sm;

const controls: ThemedComponents = {
  MuiButtonBase: {
    defaultProps: { disableRipple: true },
    styleOverrides: { root: ({ theme }) => ({ '&.Mui-focusVisible': focusRing(theme) }) },
  },
  MuiButton: {
    defaultProps: { disableElevation: true },
    styleOverrides: {
      root: ({ theme }) => ({ ...theme.typography.button, minHeight: target.desktop, borderRadius: radius.control, padding: theme.spacing(0.5, 1.5) }),
      sizeLarge: ({ theme }) => ({ minHeight: target.primary, padding: theme.spacing(1, 2) }),
      outlined: ({ theme }) => ({
        '&.MuiButton-colorPrimary:not(.Mui-disabled)': { color: theme.palette.text.primary, borderColor: theme.palette.controlLine },
      }),
      startIcon: ({ theme }) => ({ marginLeft: 0, marginRight: theme.spacing(0.5) }),
    },
  },
  MuiIconButton: {
    styleOverrides: {
      root: { width: target.desktop, height: target.desktop, padding: 0, borderRadius: radius.control },
    },
  },
  MuiToggleButton: {
    styleOverrides: {
      root: ({ theme }) => ({
        ...theme.typography.button,
        minHeight: target.desktop,
        padding: theme.spacing(0.5, 1.5),
        color: theme.palette.text.secondary,
        borderColor: theme.palette.controlLine,
        '&.Mui-selected': { color: theme.palette.text.primary },
      }),
    },
  },
  MuiTabs: {
    styleOverrides: { root: { minHeight: target.primary }, indicator: { height: 2 } },
  },
  MuiTab: {
    styleOverrides: {
      root: ({ theme }) => ({
        ...theme.typography.button,
        minWidth: 0,
        minHeight: target.primary,
        padding: theme.spacing(1, 0.5),
        '&.Mui-selected': { color: theme.palette.text.primary },
        '&.Mui-focusVisible': { ...focusRing(theme), outlineOffset: -4 },
        [theme.breakpoints.up('sm')]: { padding: theme.spacing(1, 1.5) },
      }),
    },
  },
  MuiCheckbox: {
    defaultProps: { size: 'small' },
    styleOverrides: { root: ({ theme }) => ({ padding: theme.spacing(1), '&:not(.Mui-checked):not(.Mui-disabled):not(.MuiCheckbox-indeterminate)': { color: theme.palette.controlLine } }), sizeSmall: { '& .MuiSvgIcon-root': { fontSize: '1.25rem' } } },
  },
  MuiRadio: {
    defaultProps: { size: 'small' },
    styleOverrides: { root: ({ theme }) => ({ padding: theme.spacing(1), '&:not(.Mui-checked):not(.Mui-disabled)': { color: theme.palette.controlLine } }), sizeSmall: { '& .MuiSvgIcon-root': { fontSize: '1.25rem' } } },
  },
  MuiFormControlLabel: { styleOverrides: { root: ({ theme }) => ({ marginLeft: theme.spacing(-1), marginRight: theme.spacing(2) }) } },
  MuiOutlinedInput: {
    styleOverrides: {
      root: { borderRadius: radius.control },
      notchedOutline: ({ theme }) => ({ borderColor: theme.palette.controlLine, '& legend': { fontSize: `${LABEL_SCALE}em` } }),
    },
  },
  // MUI shrinks labels to 0.75, which falls below the type scale.
  MuiInputLabel: {
    styleOverrides: { outlined: { '&.MuiInputLabel-shrink': { transform: `translate(14px, -8px) scale(${LABEL_SCALE})` } } },
  },
  MuiInputBase: {
    styleOverrides: {
      root: { '&.MuiInputBase-sizeSmall:not(.MuiInputBase-multiline)': { height: target.primary } },
      input: { textOverflow: 'ellipsis' },
    },
  },
  MuiFormHelperText: { styleOverrides: { root: ({ theme }) => ({ ...theme.typography.caption, marginLeft: 0, marginRight: 0 }) } },
};

const overlays: ThemedComponents = {
  MuiAccordion: {
    defaultProps: { disableGutters: true, elevation: 0, square: true },
    styleOverrides: {
      root: ({ theme }) => ({
        backgroundColor: 'transparent',
        borderTop: `1px solid ${theme.palette.divider}`,
        '&::before': { display: 'none' },
        '&:last-of-type': { borderBottom: `1px solid ${theme.palette.divider}` },
      }),
    },
  },
  MuiAccordionSummary: {
    styleOverrides: {
      root: ({ theme }) => ({ padding: 0, minHeight: target.touch, '&:hover': { backgroundColor: theme.palette.action.hover } }),
      content: ({ theme }) => ({ margin: theme.spacing(1, 0), minWidth: 0 }),
    },
  },
  MuiAccordionDetails: { styleOverrides: { root: ({ theme }) => ({ padding: theme.spacing(1, 0, 3) }) } },
  MuiMenuItem: {
    styleOverrides: { root: ({ theme }) => ({ ...theme.typography.body2, minHeight: `${target.desktop}px !important`, '&.Mui-focusVisible': { outlineOffset: -2 } }) },
  },
  MuiMenu: { styleOverrides: { paper: ({ theme }) => ({ border: `1px solid ${theme.palette.divider}`, borderRadius: radius.control }) } },
  MuiAutocomplete: {
    styleOverrides: {
      paper: ({ theme }) => ({ ...theme.typography.body2, border: `1px solid ${theme.palette.divider}`, borderRadius: radius.control }),
      listbox: { '&& .MuiAutocomplete-option': { minHeight: target.desktop } },
    },
  },
  MuiListSubheader: {
    styleOverrides: {
      root: ({ theme }) => ({ ...theme.typography.caption, lineHeight: '32px', color: theme.palette.text.secondary, backgroundColor: theme.palette.background.paper }),
    },
  },
  MuiBackdrop: {
    styleOverrides: { root: ({ theme }) => ({ '&:not(.MuiBackdrop-invisible)': { backgroundColor: colorTokens[theme.palette.mode].scrim } }) },
  },
  MuiDialogTitle: { styleOverrides: { root: ({ theme }) => ({ ...theme.typography.h4, padding: theme.spacing(3, 3, 1) }) } },
  MuiDialogContent: { styleOverrides: { root: ({ theme }) => ({ padding: theme.spacing(0, 3, 2) }) } },
  MuiDialogContentText: { styleOverrides: { root: ({ theme }) => ({ ...theme.typography.body2, overflowWrap: 'anywhere' }) } },
  MuiDialogActions: { styleOverrides: { root: ({ theme }) => ({ padding: theme.spacing(1, 3, 3) }) } },
};

export const componentOverrides: ThemedComponents = { ...base, ...controls, ...overlays };
