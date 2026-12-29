import React from 'react';
import { Box, Typography } from '@mui/material';
import { Disclosure } from '@/components/ui/Disclosure';
import { MethodLabel } from '@/components/ui/HttpLabels';
import { EndpointDiff, SessionDiffResult } from '@/types';
import { formatDuration } from '@/utils/format';

function changesOf(endpoint: EndpointDiff): string[] {
  const { changes, countA, countB } = endpoint;
  const lines: string[] = [];
  if (countA !== undefined && countB !== undefined && countA !== countB) lines.push(`Calls ${countA} → ${countB}`);
  if (changes?.statusCodeChanged) {
    lines.push(`Status ${changes.statusCodeChanged.from.join(', ')} → ${changes.statusCodeChanged.to.join(', ')}`);
  }
  if (changes?.durationChanged) {
    lines.push(`Duration ${formatDuration(changes.durationChanged.from)} → ${formatDuration(changes.durationChanged.to)}`);
  }
  if (changes?.responseSchemaChanged) {
    const { addedKeys, removedKeys } = changes.responseSchemaChanged;
    if (addedKeys.length) lines.push(`Response keys added: ${addedKeys.join(', ')}`);
    if (removedKeys.length) lines.push(`Response keys removed: ${removedKeys.join(', ')}`);
  }
  return lines;
}

function EndpointList({ endpoints }: { endpoints: EndpointDiff[] }) {
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1 }}>
      {endpoints.map((endpoint) => (
        <Box component="li" key={endpoint.signature} sx={{ display: 'flex', gap: 1 }}>
          <MethodLabel method={endpoint.method} />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="monoSmall" component="p" sx={{ overflowWrap: 'anywhere' }}>{endpoint.path}</Typography>
            {changesOf(endpoint).map((line) => (
              <Typography key={line} color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{line}</Typography>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export default function SessionDiffResults({ result }: { result: SessionDiffResult }) {
  const { summary } = result;
  const changed = summary.added + summary.removed + summary.modified;
  const groups = [
    { title: 'Modified', endpoints: result.modified, open: true },
    { title: 'Removed', endpoints: result.removed, open: true },
    { title: 'Added', endpoints: result.added, open: true },
    { title: 'Unchanged', endpoints: result.unchanged, open: false },
  ].filter((group) => group.endpoints.length > 0);

  return (
    <Box component="section" sx={{ mt: 6 }} aria-live="polite">
      <Typography variant="h1" component="h3" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {changed === 0 ? 'No differences' : `${changed} of ${summary.total} endpoints differ`}
      </Typography>
      <Box sx={{ mt: 2 }}>
        {groups.map(({ title, endpoints, open }) => (
          <Disclosure key={title} title={title} detail={String(endpoints.length)} defaultExpanded={open}>
            <EndpointList endpoints={endpoints} />
          </Disclosure>
        ))}
      </Box>
    </Box>
  );
}
