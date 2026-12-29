import React from 'react';
import { Typography } from '@mui/material';

/** HTTP method as data, not decoration: weight carries it, colour does not. */
export function MethodLabel({ method }: { method: string }) {
  return (
    <Typography variant="monoSmall" sx={{ fontWeight: 'fontWeightBold', flexShrink: 0, width: '3.75rem' }}>
      {method.toUpperCase()}
    </Typography>
  );
}

/** The code itself is the signal; colour only reinforces failures. */
export function StatusCode({ status }: { status?: number }) {
  const color = !status || status < 400 ? 'text.secondary' : status < 500 ? 'warning.main' : 'error.main';
  return (
    <Typography
      variant="monoSmall"
      aria-label={status ? `Status ${status}` : 'No status'}
      sx={{ color, flexShrink: 0, minWidth: '1.75rem', textAlign: 'right', fontWeight: status && status >= 400 ? 'fontWeightBold' : undefined }}
    >
      {status || '–'}
    </Typography>
  );
}
