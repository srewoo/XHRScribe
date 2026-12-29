import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { plural } from '@/utils/format';
import { FORMAT_LABELS, hostsIn, methodCounts, ParsedImport } from '../utils/importFiles';

const HOSTS_SHOWN = 5;

interface FilePreviewCardProps {
  file: ParsedImport;
  importing: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: 'contents' }}>
      <Typography component="dt" color="text.secondary">{label}</Typography>
      <Typography component="dd" sx={{ m: 0, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' }}>{children}</Typography>
    </Box>
  );
}

/** What this file contains, shown before anything is saved. */
export default function FilePreviewCard({ file, importing, onConfirm, onCancel }: FilePreviewCardProps) {
  const { requests } = file.data;
  const hosts = hostsIn(requests);
  const extraHosts = hosts.length - HOSTS_SHOWN;
  return (
    <Box component="section" aria-label="File preview" sx={{ mt: 3 }}>
      <Typography variant="h1" component="h3">{plural(requests.length, 'request')}</Typography>
      <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', columnGap: 2, rowGap: 0.5, my: 2 }}>
        <Fact label="File">{file.fileName}</Fact>
        <Fact label="Format">{FORMAT_LABELS[file.format]}</Fact>
        <Fact label="Methods">{methodCounts(requests).map(([method, count]) => `${count.toLocaleString()} ${method}`).join(', ')}</Fact>
        <Fact label="Hosts">
          {hosts.slice(0, HOSTS_SHOWN).join(', ') || 'None found'}{extraHosts > 0 && ` and ${extraHosts} more`}
        </Fact>
      </Box>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Button variant="contained" size="large" onClick={onConfirm} disabled={importing}>{importing ? 'Importing…' : 'Import'}</Button>
        <Button size="large" onClick={onCancel} disabled={importing}>Cancel</Button>
      </Box>
    </Box>
  );
}
