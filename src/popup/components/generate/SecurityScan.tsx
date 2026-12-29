import React, { useState } from 'react';
import { Alert, Box, Button, LinearProgress, Typography } from '@mui/material';
import { layout } from '@/designTokens';
import { AskConfirm } from '@/components/ui/useConfirm';
import { Logger } from '@/services/logging/Logger';
import { RecordingSession } from '@/types';
import { hostOf, plural } from '@/utils/format';
import { SecurityFinding, SecurityFindings } from '../SecurityFindings';

interface SecurityScanProps {
  session: RecordingSession;
  askConfirm: AskConfirm;
}

/** Page URL for recordings; the API's own origin for imports, which have none. */
export function scanTarget(session: RecordingSession): string | undefined {
  if (hostOf(session.url)) return session.url;
  const request = session.requests.find(({ url }) => hostOf(url));
  return request && new URL(request.url).origin;
}

export default function SecurityScan({ session, askConfirm }: SecurityScanProps) {
  const [scanning, setScanning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [findings, setFindings] = useState<SecurityFinding[]>([]);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const target = scanTarget(session);
  const vulnerable = findings.filter(({ status }) => status === 'vulnerable').length;

  const runScan = async (baseUrl: string) => {
    setScanning(true);
    setFinished(false);
    setFindings([]);
    setExpanded(null);
    setError(null);
    try {
      const { SecurityTestGenerator } = await import('@/services/SecurityTestGenerator');
      const { SecurityTestRunner } = await import('@/services/SecurityTestRunner');
      for (const suite of SecurityTestGenerator.getInstance().generateSecurityTests(session)) {
        await SecurityTestRunner.getInstance().runSuite(suite, baseUrl, { authorized: true, allowDestructive: false },
          (_current, _total, result) => setFindings((prev) => [...prev, result]));
      }
      setFinished(true);
    } catch (e) {
      Logger.getInstance().error('Security scan failed', e, 'SecurityScan');
      setError(e instanceof Error ? e.message : 'The scan stopped unexpectedly.');
    } finally {
      setScanning(false);
    }
  };

  const handleScan = async () => {
    if (!target) return;
    // Active scanning fires real requests from the user's authenticated
    // context. Require explicit, target-specific authorization first.
    const authorised = await askConfirm({
      title: 'Run an active security scan?',
      message: `Target: ${target}\n\nThis sends real attack-style requests from your logged-in browser session. `
        + 'Only continue if you own this target or have permission to test it. Destructive payloads (DROP, DELETE, time delays) are skipped.',
      confirmLabel: 'Run scan',
    });
    if (authorised) await runScan(target);
  };

  return (
    <Box>
      <Typography color="text.secondary" sx={{ mb: 2, maxWidth: layout.proseWidth }}>
        Sends attack-style requests to {target ? hostOf(target) : 'the recorded API'} and checks how it responds.
      </Typography>
      <Button variant="outlined" onClick={handleScan} disabled={scanning || !target}>{scanning ? 'Scanning…' : 'Run scan'}</Button>
      {scanning && <LinearProgress aria-label="Security scan running" sx={{ mt: 2 }} />}
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      {(scanning || finished) && (
        <Typography variant="h4" component="p" role="status" sx={{ mt: 2 }}>
          {plural(vulnerable, 'vulnerability', 'vulnerabilities')} in {plural(findings.length, 'check')}
        </Typography>
      )}
      <SecurityFindings results={findings} expanded={expanded} onToggle={setExpanded} />
    </Box>
  );
}
