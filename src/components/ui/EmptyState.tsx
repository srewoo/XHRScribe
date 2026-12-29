import React from 'react';
import { Box, Typography } from '@mui/material';
import { layout } from '@/designTokens';

interface EmptyStateProps {
  title: string;
  description: string;
  actions?: React.ReactNode;
}

/** Says what belongs here and offers the action that fills it. */
export function EmptyState({ title, description, actions }: EmptyStateProps) {
  return (
    <Box sx={{ py: 4, maxWidth: layout.proseWidth }}>
      <Typography variant="h4" component="h2">{title}</Typography>
      <Typography color="text.secondary" sx={{ mt: 0.5 }}>{description}</Typography>
      {actions && <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 2 }}>{actions}</Box>}
    </Box>
  );
}
