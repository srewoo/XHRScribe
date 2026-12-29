import React, { useState } from 'react';
import { Alert, Box, Button, MenuItem, TextField, Typography } from '@mui/material';
import { EmptyState } from '@/components/ui/EmptyState';
import { SessionDiffService } from '@/services/SessionDiffService';
import { RecordingSession, SessionDiffResult } from '@/types';
import { plural } from '@/utils/format';
import SessionDiffResults from './SessionDiffResults';

interface SessionDiffPanelProps {
  sessions: RecordingSession[];
  emptyActions?: React.ReactNode;
}

export default function SessionDiffPanel({ sessions, emptyActions }: SessionDiffPanelProps) {
  const [beforeId, setBeforeId] = useState('');
  const [afterId, setAfterId] = useState('');
  const [result, setResult] = useState<SessionDiffResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (sessions.length < 2) {
    return (
      <EmptyState
        title="Two sessions are needed to compare"
        description={`Record the same flow before and after a change to see which endpoints moved. You have ${plural(sessions.length, 'session')} so far.`}
        actions={emptyActions}
      />
    );
  }

  const handleCompare = () => {
    const before = sessions.find((s) => s.id === beforeId);
    const after = sessions.find((s) => s.id === afterId);
    if (!before || !after) return;
    setError(null);
    try {
      setResult(SessionDiffService.getInstance().diff(before, after));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'These sessions could not be compared.');
    }
  };

  const picker = (label: string, value: string, otherId: string, onPick: (id: string) => void) => (
    <TextField
      select fullWidth size="small" label={label} value={value} sx={{ minWidth: 0 }}
      onChange={(e) => { onPick(e.target.value); setResult(null); }}
    >
      {sessions.map((s) => (
        <MenuItem key={s.id} value={s.id} disabled={s.id === otherId}>
          <Typography noWrap component="span">{s.name}</Typography>
        </MenuItem>
      ))}
    </TextField>
  );

  return (
    <Box sx={{ pt: 3, pb: 4 }}>
      <Typography variant="h2">Compare sessions</Typography>
      <Typography color="text.secondary">See which endpoints were added, removed or changed.</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2, my: 2 }}>
        {picker('Before', beforeId, afterId, setBeforeId)}
        {picker('After', afterId, beforeId, setAfterId)}
      </Box>
      <Button variant="contained" size="large" onClick={handleCompare} disabled={!beforeId || !afterId}>Compare</Button>
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      {result && <SessionDiffResults result={result} />}
    </Box>
  );
}
