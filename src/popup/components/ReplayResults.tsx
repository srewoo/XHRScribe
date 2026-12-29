import React from 'react';
import { Box, Typography } from '@mui/material';
import CheckCircle from '@mui/icons-material/CheckCircleOutline';
import ErrorIcon from '@mui/icons-material/ErrorOutline';
import Warning from '@mui/icons-material/WarningAmber';
import { layout } from '@/designTokens';
import { MethodLabel } from '@/components/ui/HttpLabels';
import { ReplayResult, ReplaySessionResult } from '@/types';
import { formatDuration, pathOf } from '@/utils/format';

function outcomeOf(result: ReplayResult): string {
  if (result.error) return `Failed: ${result.error}`;
  const { bodyDiff } = result;
  const parts = [result.originalStatus === result.replayStatus ? `Status ${result.replayStatus}` : `Status ${result.originalStatus} → ${result.replayStatus}`];
  if (bodyDiff?.matched) parts.push('same body');
  else if (bodyDiff) {
    const counts = [[bodyDiff.addedKeys.length, 'added'], [bodyDiff.removedKeys.length, 'removed'], [bodyDiff.changedKeys.length, 'changed']] as const;
    parts.push(`body keys: ${counts.filter(([n]) => n > 0).map(([n, label]) => `${n} ${label}`).join(', ') || 'differ'}`);
  }
  return parts.join(', ');
}

function OutcomeIcon({ result }: { result: ReplayResult }) {
  if (result.error) return <ErrorIcon color="error" titleAccess="Error" />;
  if (result.matched) return <CheckCircle color="success" titleAccess="Matched" />;
  return <Warning color="warning" titleAccess="Different" />;
}

export function ReplaySummary({ summary }: { summary: ReplaySessionResult }) {
  return (
    <Box sx={{ mt: 2 }}>
      <Typography variant="h4" component="p">
        {summary.passed} matched, {summary.failed} different, {summary.errors} failed
      </Typography>
      <Typography color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        Average response {formatDuration(summary.avgReplayDuration)}, was {formatDuration(summary.avgOriginalDuration)}
      </Typography>
    </Box>
  );
}

export function ReplayResultList({ results }: { results: ReplayResult[] }) {
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, mt: 1, maxHeight: layout.scrollRegion, overflow: 'auto' }}>
      {results.map((result, index) => (
        <Box component="li" key={index} sx={{ display: 'flex', gap: 1, py: 1, borderBottom: 1, borderColor: 'divider' }}>
          <OutcomeIcon result={result} />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <MethodLabel method={result.method} />
              <Typography variant="monoSmall" noWrap title={result.requestUrl}>{pathOf(result.requestUrl)}</Typography>
            </Box>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ overflowWrap: 'anywhere' }}>{outcomeOf(result)}</Typography>
          </Box>
          <Typography variant="monoSmall" color="text.secondary" sx={{ flexShrink: 0 }}>{formatDuration(result.replayDuration)}</Typography>
        </Box>
      ))}
    </Box>
  );
}
