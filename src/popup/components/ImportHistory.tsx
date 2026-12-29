import React from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import CheckCircle from '@mui/icons-material/CheckCircleOutline';
import ErrorIcon from '@mui/icons-material/ErrorOutline';
import Close from '@mui/icons-material/Close';
import { formatBytes, plural } from '@/utils/format';

export interface ImportedFile {
  key: string;
  name: string;
  size: number;
  requestCount?: number;
  sessionId?: string;
  error?: string;
}

interface ImportHistoryProps {
  files: ImportedFile[];
  onOpen: (sessionId: string) => void;
  onDismiss: (key: string) => void;
}

/** Result of each file handled since the panel was opened. */
export default function ImportHistory({ files, onOpen, onDismiss }: ImportHistoryProps) {
  if (files.length === 0) return null;
  return (
    <Box component="ul" role="status" aria-label="Imported files" sx={{ listStyle: 'none', m: 0, p: 0, mt: 3 }}>
      {files.map((file) => (
        <Box component="li" key={file.key} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1, borderBottom: 1, borderColor: 'divider' }}>
          {file.error ? <ErrorIcon color="error" titleAccess="Failed" /> : <CheckCircle color="success" titleAccess="Imported" />}
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle2" component="p" noWrap title={file.name}>{file.name}</Typography>
            <Typography color={file.error ? 'error' : 'text.secondary'} sx={{ overflowWrap: 'anywhere' }}>
              {file.error ?? `${plural(file.requestCount ?? 0, 'request')} imported, ${formatBytes(file.size)}`}
            </Typography>
          </Box>
          {file.sessionId && <Button variant="outlined" onClick={() => file.sessionId && onOpen(file.sessionId)}>Generate tests</Button>}
          <IconButton aria-label={`Dismiss ${file.name}`} onClick={() => onDismiss(file.key)}><Close fontSize="small" /></IconButton>
        </Box>
      ))}
    </Box>
  );
}
