import React from 'react';
import { Alert, Box, Button, LinearProgress, Typography } from '@mui/material';
import Stop from '@mui/icons-material/Stop';
import { plural } from '@/utils/format';
import { GenerationStatus } from '../../hooks/useGeneration';

interface GenerateBarProps {
  status: GenerationStatus | null;
  error: string | null;
  endpointCount: number;
  /** Undefined for local models. 0 when no model will be asked. */
  cost?: number;
  ready: boolean;
  /** A result is already on screen, so downloading it is the main action. */
  hasResult: boolean;
  onGenerate: () => void;
  onCancel: () => void;
  onDismissError: () => void;
}

function costLabel(cost: number | undefined): string {
  if (cost === undefined) return 'Free, runs locally';
  if (cost === 0) return 'Free, no model needed';
  return cost < 0.01 ? 'Under $0.01' : `About $${cost.toFixed(2)}`;
}

function Progress({ status, onCancel }: { status: GenerationStatus; onCancel: () => void }) {
  const known = status.percent > 0;
  return (
    <>
      <LinearProgress variant={known ? 'determinate' : 'indeterminate'} value={status.percent} aria-label="Generation progress" />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mt: 1.5 }}>
        <Box role="status" sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" component="p" sx={{ fontVariantNumeric: 'tabular-nums' }}>
            {status.total ? `Endpoint ${status.current} of ${status.total}` : 'Generating tests'}
          </Typography>
          <Typography color="text.secondary" noWrap title={status.stage}>{status.stage}</Typography>
        </Box>
        <Button variant="outlined" color="error" size="large" startIcon={<Stop />} onClick={onCancel}>Stop</Button>
      </Box>
    </>
  );
}

/** Stays at the bottom edge so the primary action is reachable at any scroll position. */
export default function GenerateBar(props: GenerateBarProps) {
  const { status, error, endpointCount, cost, ready, hasResult, onGenerate, onCancel, onDismissError } = props;
  return (
    <Box
      sx={{
        position: 'sticky', bottom: 0, zIndex: 1, mt: 4, mx: { xs: -2, sm: -3 }, px: { xs: 2, sm: 3 }, py: 1.5,
        bgcolor: 'background.paper', borderTop: 1, borderColor: 'divider',
      }}
    >
      {error && <Alert severity="error" onClose={onDismissError} sx={{ mb: 1.5 }}>{error}</Alert>}
      {status ? <Progress status={status} onCancel={onCancel} /> : (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Box sx={{ flex: 1, minWidth: 0, fontVariantNumeric: 'tabular-nums' }}>
            <Typography variant="subtitle2" component="p">{costLabel(cost)}</Typography>
            <Typography color="text.secondary" noWrap>
              {endpointCount === 0 ? 'Tick at least one endpoint' : `Estimate for ${plural(endpointCount, 'endpoint')}`}
            </Typography>
          </Box>
          <Button variant={hasResult ? 'outlined' : 'contained'} size="large" onClick={onGenerate} disabled={!ready || endpointCount === 0}>
            {hasResult ? 'Generate again' : 'Generate tests'}
          </Button>
        </Box>
      )}
    </Box>
  );
}
