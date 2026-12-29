import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import Stop from '@mui/icons-material/Stop';
import { layout, target } from '@/designTokens';
import { RecordingSession } from '@/types';
import { formatClock, hostOf, plural } from '@/utils/format';
import { useElapsed } from '../hooks/useElapsed';
import RequestList from './RequestList';

const RECENT_COUNT = 3;

interface RecordingPanelProps {
  recording: boolean;
  currentSession?: RecordingSession;
  sessions: RecordingSession[];
  loading: boolean;
  onStart: () => void;
  onStop: () => void;
  onImport: () => void;
  onOpenSession: (session: RecordingSession) => void;
}

function ActiveRecording({ session, loading, onStop }: { session: RecordingSession; loading: boolean; onStop: () => void }) {
  const elapsed = useElapsed(session.startTime);
  const host = hostOf(session.url);
  return (
    <>
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: 'flex-start', gap: 2, pt: 3, pb: 4 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h1" component="h2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
            {plural(session.requests.length, 'request')}
          </Typography>
          <Typography color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
            Recording{host ? ` ${host}` : ''} for <Typography variant="mono" color="text.primary">{formatClock(elapsed)}</Typography>
          </Typography>
        </Box>
        <Button variant="contained" color="error" size="large" startIcon={<Stop />} onClick={onStop} disabled={loading}>
          Stop recording
        </Button>
      </Box>
      <RequestList
        requests={session.requests}
        emptyTitle="Waiting for the first request"
        emptyDescription="Use the page as you normally would. API calls appear here as they finish."
      />
    </>
  );
}

function RecentSessions({ sessions, onOpen }: { sessions: RecordingSession[]; onOpen: (session: RecordingSession) => void }) {
  const recent = [...sessions].sort((a, b) => b.startTime - a.startTime).slice(0, RECENT_COUNT);
  if (recent.length === 0) return null;
  return (
    <Box component="section" sx={{ mt: 6 }}>
      <Typography variant="h4" component="h3">Recent sessions</Typography>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, mt: 1 }}>
        {recent.map((session) => (
          <Box component="li" key={session.id} sx={{ display: 'flex', alignItems: 'center', gap: 2, minHeight: target.primary }}>
            <Typography noWrap title={session.name} sx={{ flex: 1, minWidth: 0 }}>{session.name}</Typography>
            <Typography color="text.secondary" sx={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
              {plural(session.requests.length, 'request')}
            </Typography>
            <Button onClick={() => onOpen(session)} aria-label={`Open ${session.name}`}>Open</Button>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

export default function RecordingPanel(props: RecordingPanelProps) {
  const { recording, currentSession, sessions, loading, onStart, onStop, onImport, onOpenSession } = props;
  if (recording && currentSession) {
    return <ActiveRecording session={currentSession} loading={loading} onStop={onStop} />;
  }
  return (
    <Box sx={{ pt: 4, pb: 4 }}>
      <Typography variant="h1" component="h2">Record this tab</Typography>
      <Typography color="text.secondary" sx={{ mt: 1, maxWidth: layout.proseWidth }}>
        Start, then use the page as you normally would. XHR, fetch, GraphQL, WebSocket and gRPC calls
        are captured until you stop.
      </Typography>
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: 'flex-start', gap: 1, mt: 3 }}>
        <Button variant="contained" size="large" onClick={onStart} disabled={loading}>Start recording</Button>
        <Button size="large" onClick={onImport} sx={{ ml: { xs: -2, sm: 0 } }}>Import a file instead</Button>
      </Box>
      <RecentSessions sessions={sessions} onOpen={onOpenSession} />
    </Box>
  );
}
