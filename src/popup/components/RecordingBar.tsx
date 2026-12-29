import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import FiberManualRecord from '@mui/icons-material/FiberManualRecord';
import { RecordingSession } from '@/types';
import { formatClock, plural } from '@/utils/format';
import { useElapsed } from '../hooks/useElapsed';

interface RecordingBarProps {
  session: RecordingSession;
  loading: boolean;
  onStop: () => void;
}

/** Keeps an active recording visible, and stoppable, from every tab. */
export default function RecordingBar({ session, loading, onStop }: RecordingBarProps) {
  const elapsed = useElapsed(session.startTime);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: { xs: 2, sm: 3 }, py: 0.5, bgcolor: 'raised' }}>
      <FiberManualRecord fontSize="small" color="error" />
      <Typography sx={{ flex: 1, minWidth: 0 }} noWrap>
        Recording, {plural(session.requests.length, 'request')}{' '}
        <Typography variant="mono" color="text.secondary">{formatClock(elapsed)}</Typography>
      </Typography>
      <Button onClick={onStop} disabled={loading} color="error">Stop</Button>
    </Box>
  );
}
