import React, { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import { layout } from '@/designTokens';
import { Disclosure } from '@/components/ui/Disclosure';
import { GeneratedTest, RecordingSession } from '@/types';
import { downloadText } from '@/utils/download';
import { formatDuration, plural } from '@/utils/format';
import { GenerationResult } from '../../hooks/useGeneration';
import { CodeBlock } from '../CodeBlock';
import CorrectionEditor from './CorrectionEditor';
import ExportFiles from './ExportFiles';
import { frameworkInfo } from './frameworks';

const COPIED_MS = 2000;

interface ResultsSectionProps {
  result: GenerationResult;
  session: RecordingSession;
}

/** Only what was counted in this file. */
function summaryOf({ framework, test, bundle, code }: GenerationResult): string {
  const facts = test?.validation;
  return [
    frameworkInfo(framework).label,
    ...(facts ? [
      plural(facts.tests, 'test'),
      `${facts.endpoints.covered} of ${plural(facts.endpoints.total, 'endpoint')} covered`,
      `${facts.responses.covered} of ${plural(facts.responses.total, 'recorded response')} checked`,
    ] : [plural(code.split('\n').length, 'line')]),
    ...(facts?.syntaxOk ? ['syntax checked'] : []),
    ...(bundle ? [`finished in ${formatDuration(bundle.timing.total)}`] : []),
  ].join(', ');
}

function warningsOf(test: GeneratedTest | undefined, bundle: GenerationResult['bundle']): string[] {
  return [
    ...(test?.warnings ?? []),
    ...(bundle?.errors ?? []).map(({ task, error }) => `Couldn't produce ${task}: ${error}`),
  ];
}

/** Opt-in tests guess at behaviour the recording didn't show, so say how to run them. */
function OptionalTests({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <Typography color="text.secondary" sx={{ mt: 1, maxWidth: layout.proseWidth }}>
      {plural(count, 'more test')} {count === 1 ? 'is' : 'are'} off by default because the recording doesn&apos;t show what your API should answer.
      Set RUN_EXPLORATORY=1 to run {count === 1 ? 'it' : 'them'}, then keep the ones that match your API&apos;s rules.
    </Typography>
  );
}

function CopyButton({ code }: { code: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state !== 'copied') return undefined;
    const timer = setTimeout(() => setState('idle'), COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setState('copied');
    } catch {
      setState('failed');
    }
  };
  const label = { idle: 'Copy', copied: 'Copied', failed: "Couldn't copy" }[state];
  return <Button variant="outlined" size="large" onClick={handleCopy} aria-live="polite">{label}</Button>;
}

export default function ResultsSection({ result, session }: ResultsSectionProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { code, framework, test, bundle } = result;
  const warnings = warningsOf(test, bundle);

  // A new result lands above the form; bring it into view and into the reading order.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.scrollIntoView?.({ block: 'start' });
  }, [result]);

  const handleDownload = () => {
    const { ext, mime } = frameworkInfo(framework);
    downloadText(code, `test-${session.id}.${ext}`, mime);
  };

  return (
    <Box component="section" aria-label="Generated tests" sx={{ pt: 3 }}>
      <Typography ref={headingRef} tabIndex={-1} variant="h2" component="h3" sx={{ outline: 'none' }}>Your tests are ready</Typography>
      <Typography color="text.secondary">{summaryOf(result)}</Typography>
      <OptionalTests count={test?.validation?.optional ?? 0} />
      <Box sx={{ display: 'flex', gap: 1, my: 2 }}>
        <Button variant="contained" size="large" onClick={handleDownload}>Download</Button>
        <CopyButton code={code} />
      </Box>
      {warnings.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {warnings.map((warning) => <Typography key={warning}>{warning}</Typography>)}
        </Alert>
      )}
      <CodeBlock code={code} />
      <ExportFiles session={session} framework={framework} code={code} test={test} bundle={bundle} />
      <Box sx={{ mt: 2 }}>
        <Disclosure title="Correct this code">
          <CorrectionEditor key={code} code={code} framework={framework} />
        </Disclosure>
      </Box>
    </Box>
  );
}
