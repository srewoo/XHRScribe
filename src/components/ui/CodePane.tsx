import React from 'react';
import { Box, Typography } from '@mui/material';
import { layout } from '@/designTokens';

interface CodePaneProps {
  label?: string;
  children: React.ReactNode;
  wrap?: boolean;
}

/** Scrollable, keyboard-reachable block of machine text. */
export function CodePane({ label, children, wrap = false }: CodePaneProps) {
  return (
    <Box sx={{ minWidth: 0 }}>
      {label && <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 0.5 }}>{label}</Typography>}
      <Typography
        variant="monoSmall"
        component="pre"
        tabIndex={0}
        role="region"
        aria-label={label ?? 'Code'}
        sx={{
          m: 0, p: 1, bgcolor: 'raised', borderRadius: 1, overflow: 'auto',
          maxHeight: layout.scrollRegion,
          whiteSpace: wrap ? 'pre-wrap' : 'pre',
          overflowWrap: wrap ? 'anywhere' : 'normal',
        }}
      >
        {children}
      </Typography>
    </Box>
  );
}
