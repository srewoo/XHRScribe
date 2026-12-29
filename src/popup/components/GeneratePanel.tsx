import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, MenuItem, TextField, Typography } from '@mui/material';
import { Disclosure } from '@/components/ui/Disclosure';
import { EmptyState } from '@/components/ui/EmptyState';
import { useConfirm } from '@/components/ui/useConfirm';
import { labelOf } from '@/services/llm/providers';
import { useStore } from '@/store/useStore';
import { AIProvider, RecordingSession } from '@/types';
import { hostOf, plural } from '@/utils/format';
import { useGenerateForm } from '../hooks/useGenerateForm';
import { useGeneration } from '../hooks/useGeneration';
import { useMaintenanceHints } from '../hooks/useMaintenanceHints';
import { sessionSource } from '../sessionLabels';
import CapturedRequests from './generate/CapturedRequests';
import { costLabel, estimateCost } from './generate/costEstimate';
import EndpointPicker from './generate/EndpointPicker';
import { summariseEndpoints } from './generate/endpoints';
import { CheckFields, OutputFields, TargetFields } from './generate/FormFields';
import GenerateBar from './generate/GenerateBar';
import ResultsSection from './generate/ResultsSection';
import SecurityScan from './generate/SecurityScan';
import ReplayPanel from './ReplayPanel';

interface GeneratePanelProps {
  sessions: RecordingSession[];
  emptyActions?: React.ReactNode;
}

function SessionPicker({ session, sessions, disabled }: { session: RecordingSession; sessions: RecordingSession[]; disabled: boolean }) {
  const { selectSession } = useStore();
  const options = sessions.some(({ id }) => id === session.id) ? sessions : [session, ...sessions];
  const details = [sessionSource(session), plural(session.requests.length, 'request'), hostOf(session.url)].filter(Boolean).join(', ');
  return (
    <TextField
      select fullWidth size="small" label="Session" value={session.id} disabled={disabled} helperText={details}
      onChange={(e) => {
        const next = options.find(({ id }) => id === e.target.value);
        if (next) selectSession(next);
      }}
    >
      {options.map(({ id, name }) => <MenuItem key={id} value={id}><Typography noWrap component="span">{name}</Typography></MenuItem>)}
    </TextField>
  );
}

function SessionTools({ session, askConfirm }: { session: RecordingSession; askConfirm: ReturnType<typeof useConfirm>['askConfirm'] }) {
  return (
    <Box component="section" aria-label="Session tools" sx={{ mt: 6 }}>
      <Disclosure title="Captured requests" detail={String(session.requests.length)}>
        <CapturedRequests session={session} askConfirm={askConfirm} />
      </Disclosure>
      <Disclosure title="Security scan" detail="Sends live requests">
        <SecurityScan session={session} askConfirm={askConfirm} />
      </Disclosure>
      <Disclosure title="Traffic replay" detail="Sends live requests">
        <ReplayPanel session={session} />
      </Disclosure>
    </Box>
  );
}

function SetupNotice({ provider, noModel }: { provider: AIProvider; noModel: boolean }) {
  const { settings } = useStore();
  const name = labelOf(provider, settings);
  const custom = provider === 'custom';
  return (
    <Alert severity="info" action={<Button onClick={() => chrome.runtime.openOptionsPage()}>{custom ? 'Settings' : 'Add key'}</Button>}>
      {noModel
        ? `Without ${custom ? 'a provider' : 'a key'}, tests come from the recording alone. ${custom ? `Add the address of ${settings?.customProvider?.name.trim() || 'your custom provider'}` : `Add your ${name} API key`} to get suggestions for extra cases too.`
        : `There is no ${name} API key, so your other provider will suggest the extra cases.`}
    </Alert>
  );
}

function GenerateForSession({ session, sessions }: { session: RecordingSession; sessions: RecordingSession[] }) {
  const { form, updateForm, keyMissing, noModel, settingsLoaded } = useGenerateForm();
  const { askConfirm, confirmDialog } = useConfirm();
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const hints = useMaintenanceHints(session);
  const endpoints = useMemo(() => summariseEndpoints(session.requests), [session.requests]);
  const { status, error, dismissError, result, generate, cancel } = useGeneration({ session, form, excluded, askConfirm });
  useEffect(() => { setExcluded(new Set()); }, [session.id]);

  const busy = status !== null;
  const estimate = estimateCost(session, form.provider, form.model, form.checks, excluded);
  const fields = { form, onChange: updateForm, disabled: busy };

  return (
    <Box sx={{ minHeight: '100%' }}>
      {result && !busy && <ResultsSection result={result} session={session} />}
      <Box sx={{ pt: result && !busy ? 6 : 3, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 3 }}>
        <SessionPicker session={session} sessions={sessions} disabled={busy} />
        {keyMissing && <SetupNotice provider={form.provider} noModel={noModel} />}
        {hints.length > 0 && (
          <Alert severity="info">{hints.map((hint) => <Typography key={hint}>{hint}</Typography>)}</Alert>
        )}
        <TargetFields {...fields} />
        <EndpointPicker endpoints={endpoints} excluded={excluded} onChange={setExcluded} disabled={busy} />
        <Box><CheckFields {...fields} /></Box>
        <Box><OutputFields {...fields} /></Box>
      </Box>
      <SessionTools key={session.id} session={session} askConfirm={askConfirm} />
      <GenerateBar
        status={status}
        error={error}
        endpointCount={estimate.endpointCount}
        cost={costLabel(estimate, { local: form.provider === 'local', noModel })}
        ready={settingsLoaded}
        hasResult={Boolean(result)}
        onGenerate={generate}
        onCancel={cancel}
        onDismissError={dismissError}
      />
      {confirmDialog}
    </Box>
  );
}

export default function GeneratePanel({ sessions, emptyActions }: GeneratePanelProps) {
  const { selectedSession } = useStore();
  const session = selectedSession ?? sessions[0];
  if (!session) {
    return (
      <EmptyState
        title="No session selected"
        description="Tests are generated from captured requests. Record a session or import a file to begin."
        actions={emptyActions}
      />
    );
  }
  return <GenerateForSession session={session} sessions={sessions} />;
}
