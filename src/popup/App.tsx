import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, LinearProgress, Tab, Tabs } from '@mui/material';
import { TabPanel, tabProps } from '@/components/ui/TabPanel';
import { useStore } from '@/store/useStore';
import { RecordingSession } from '@/types';
import PanelHeader from './components/PanelHeader';
import RecordingBar from './components/RecordingBar';
import RecordingPanel from './components/RecordingPanel';
import SessionList from './components/SessionList';
import ImportPanel from './components/ImportPanel';
import GeneratePanel from './components/GeneratePanel';
import SessionDiffPanel from './components/SessionDiffPanel';
import { useRecording } from './hooks/useRecording';

const TAB = { record: 0, sessions: 1, import: 2, generate: 3, compare: 4 } as const;
const TAB_LABELS = ['Record', 'Sessions', 'Import', 'Generate', 'Compare'];
const ID_PREFIX = 'xhrscribe';

export default function App() {
  const [tab, setTab] = useState<number>(TAB.record);
  const { sessions, loading, error, loadSessions, selectSession, clearError } = useStore();
  const showSessions = useCallback(() => setTab(TAB.sessions), []);
  const { recording, currentSession, start, stop } = useRecording(showSessions);

  useEffect(() => { loadSessions(); }, [loadSessions]);

  const openSession = (session: RecordingSession) => {
    selectSession(session);
    setTab(TAB.generate);
  };

  const emptyActions = (
    <>
      <Button variant="contained" onClick={() => setTab(TAB.record)}>Record a session</Button>
      <Button onClick={() => setTab(TAB.import)}>Import a file</Button>
    </>
  );
  const panel = (index: number, children: React.ReactNode) => (
    <TabPanel idPrefix={ID_PREFIX} index={index} value={tab} keepMounted={index >= TAB.import}>{children}</TabPanel>
  );

  return (
    <Box sx={{ position: 'relative', height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', bgcolor: 'background.default' }}>
      {loading && <LinearProgress aria-label="Loading" sx={{ position: 'absolute', inset: '0 0 auto', zIndex: 'tooltip' }} />}

      <Box sx={{ flexShrink: 0, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}>
        <PanelHeader />
        <Tabs
          value={tab}
          onChange={(_, value: number) => setTab(value)}
          aria-label="XHRScribe sections"
          variant="scrollable"
          scrollButtons={false}
          sx={{ px: 1.5 }}
        >
          {TAB_LABELS.map((label, index) => <Tab key={label} label={label} {...tabProps(ID_PREFIX, index)} />)}
        </Tabs>
      </Box>

      {recording && currentSession && tab !== TAB.record && (
        <RecordingBar session={currentSession} loading={loading} onStop={stop} />
      )}

      {error && (
        <Alert severity="error" onClose={clearError} sx={{ mx: { xs: 2, sm: 3 }, mt: 2, flexShrink: 0 }}>{error}</Alert>
      )}

      <Box component="main" sx={{ px: { xs: 2, sm: 3 }, flex: 1, overflow: 'auto' }}>
        {panel(TAB.record, (
          <RecordingPanel
            recording={recording}
            currentSession={currentSession}
            sessions={sessions}
            loading={loading}
            onStart={start}
            onStop={stop}
            onImport={() => setTab(TAB.import)}
            onOpenSession={openSession}
          />
        ))}
        {panel(TAB.sessions, <SessionList sessions={sessions} loading={loading} onOpen={openSession} emptyActions={emptyActions} />)}
        {panel(TAB.import, <ImportPanel onOpen={openSession} />)}
        {panel(TAB.generate, <GeneratePanel sessions={sessions} emptyActions={emptyActions} />)}
        {panel(TAB.compare, <SessionDiffPanel sessions={sessions} emptyActions={emptyActions} />)}
      </Box>
    </Box>
  );
}
