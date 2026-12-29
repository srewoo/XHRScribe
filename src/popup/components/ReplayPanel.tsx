import React, { useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, LinearProgress, Slider, TextField, Typography } from '@mui/material';
import { layout } from '@/designTokens';
import { TrafficReplayService } from '@/services/TrafficReplayService';
import { RecordingSession, ReplayConfig, ReplayResult, ReplaySessionResult } from '@/types';
import { hostOf, plural } from '@/utils/format';
import { ReplayResultList, ReplaySummary } from './ReplayResults';

const MAX_DELAY_MS = 2000;
const DELAY_STEP_MS = 50;

export default function ReplayPanel({ session }: { session: RecordingSession }) {
  const [config, setConfig] = useState<ReplayConfig>({ baseUrl: '', delayMs: 100, includeHeaders: true, skipPatterns: [] });
  const [skipPatternsText, setSkipPatternsText] = useState('');
  const [replaying, setReplaying] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [results, setResults] = useState<ReplayResult[]>([]);
  const [summary, setSummary] = useState<ReplaySessionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const baseUrlInvalid = Boolean(config.baseUrl) && !hostOf(config.baseUrl);
  const patch = (changes: Partial<ReplayConfig>) => setConfig((prev) => ({ ...prev, ...changes }));

  const handleReplay = async () => {
    setReplaying(true);
    setResults([]);
    setSummary(null);
    setError(null);
    setProgress({ current: 0, total: session.requests.length });
    const skipPatterns = skipPatternsText.split(',').map((s) => s.trim()).filter(Boolean);
    try {
      const outcome = await TrafficReplayService.getInstance().replaySession(session, { ...config, skipPatterns }, (current, total, result) => {
        setProgress({ current, total });
        setResults((prev) => [...prev, result]);
      });
      setSummary(outcome);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Replay stopped unexpectedly.');
    } finally {
      setReplaying(false);
    }
  };

  const handleCancel = () => {
    TrafficReplayService.getInstance().cancel();
    setReplaying(false);
  };

  return (
    <Box>
      <Typography color="text.secondary" sx={{ mb: 2, maxWidth: layout.proseWidth }}>
        Sends the captured requests again and compares the responses. Requests that change data will run for real.
      </Typography>
      <Box sx={{ display: 'grid', gap: 2 }}>
        <TextField
          fullWidth size="small" type="url" label="Send to a different server (optional)" placeholder="https://staging.example.com"
          value={config.baseUrl} onChange={(e) => patch({ baseUrl: e.target.value })} disabled={replaying}
          error={baseUrlInvalid} helperText={baseUrlInvalid ? 'Enter a full URL, including https://' : undefined}
        />
        <TextField
          fullWidth size="small" label="Skip URLs containing (comma-separated)" placeholder="analytics, tracking, cdn"
          value={skipPatternsText} onChange={(e) => setSkipPatternsText(e.target.value)} disabled={replaying}
        />
        <Box sx={{ px: 1 }}>
          <Typography id="replay-delay" sx={{ mx: -1, fontVariantNumeric: 'tabular-nums' }}>Wait {config.delayMs} ms between requests</Typography>
          <Slider
            size="small" aria-labelledby="replay-delay" min={0} max={MAX_DELAY_MS} step={DELAY_STEP_MS}
            value={config.delayMs} onChange={(_, value) => patch({ delayMs: value as number })} disabled={replaying}
          />
        </Box>
      </Box>
      <FormControlLabel
        control={<Checkbox checked={config.includeHeaders} onChange={(e) => patch({ includeHeaders: e.target.checked })} disabled={replaying} />}
        label="Send the captured headers"
      />
      <Box sx={{ mt: 1 }}>
        {replaying ? (
          <>
            <Button variant="outlined" color="error" onClick={handleCancel}>Stop replay</Button>
            <Typography role="status" sx={{ mt: 1, mb: 0.5, fontVariantNumeric: 'tabular-nums' }}>{progress.current} of {progress.total} sent</Typography>
            <LinearProgress variant="determinate" value={progress.total ? (progress.current / progress.total) * 100 : 0} aria-label="Replay progress" />
          </>
        ) : (
          <Button variant="outlined" onClick={handleReplay} disabled={session.requests.length === 0 || baseUrlInvalid}>
            Replay {plural(session.requests.length, 'request')}
          </Button>
        )}
      </Box>
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      {summary && <ReplaySummary summary={summary} />}
      {results.length > 0 && <ReplayResultList results={results} />}
    </Box>
  );
}
