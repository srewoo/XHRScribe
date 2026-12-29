import React, { useRef, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { useStore } from '@/store/useStore';
import { RecordingSession } from '@/types';
import { ParsedImport, parseImportFile } from '../utils/importFiles';
import FilePreviewCard from './FilePreviewCard';
import ImportFormats from './ImportFormats';
import ImportHistory, { ImportedFile } from './ImportHistory';

const ACCEPTED = '.har,.json,.yaml,.yml,.xhrscribe';

interface ImportPanelProps {
  onOpen: (session: RecordingSession) => void;
}

function DropZone({ disabled, onFiles }: { disabled: boolean; onFiles: (files: File[]) => void }) {
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDrag = (over: boolean) => (event: React.DragEvent) => {
    event.preventDefault();
    setDragOver(over);
  };
  const handleDrop = (event: React.DragEvent) => {
    handleDrag(false)(event);
    if (!disabled) onFiles(Array.from(event.dataTransfer.files));
  };
  const handlePick = (event: React.ChangeEvent<HTMLInputElement>) => {
    onFiles(Array.from(event.target.files ?? []));
    // Lets the same file be picked again after a fix.
    event.target.value = '';
  };

  return (
    <Box
      onDragOver={handleDrag(true)}
      onDragLeave={handleDrag(false)}
      onDrop={handleDrop}
      sx={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, p: 3, mt: 3,
        border: 1, borderStyle: 'dashed', borderRadius: 1.5,
        borderColor: dragOver ? 'primary.main' : 'controlLine',
        bgcolor: dragOver ? 'action.selected' : 'background.paper',
      }}
    >
      <input ref={inputRef} type="file" hidden multiple accept={ACCEPTED} onChange={handlePick} aria-label="Files to import" />
      <Button variant="contained" size="large" disabled={disabled} onClick={() => inputRef.current?.click()}>Choose files</Button>
      <Typography color="text.secondary">{dragOver ? 'Drop to import' : 'or drop them here'}</Typography>
    </Box>
  );
}

export default function ImportPanel({ onOpen }: ImportPanelProps) {
  const { importSession, clearError } = useStore();
  const [preview, setPreview] = useState<ParsedImport | null>(null);
  const [importing, setImporting] = useState(false);
  const [history, setHistory] = useState<ImportedFile[]>([]);
  const nextKey = useRef(0);

  const record = (entry: Omit<ImportedFile, 'key'>) => {
    nextKey.current += 1;
    const key = String(nextKey.current);
    setHistory((prev) => [{ ...entry, key }, ...prev]);
  };
  const recordFailure = (name: string, size: number, error: unknown) => {
    record({ name, size, error: error instanceof Error ? error.message : 'Import failed.' });
  };

  const save = async (file: ParsedImport) => {
    try {
      const sessionId = await importSession(file.data);
      record({ name: file.fileName, size: file.size, requestCount: file.data.requests.length, sessionId });
    } catch (error) {
      // The row below carries the message, so the panel-wide alert would repeat it.
      clearError();
      recordFailure(file.fileName, file.size, error);
    }
  };

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setPreview(null);
    setImporting(true);
    for (const file of files) {
      try {
        const parsed = await parseImportFile(file);
        if (files.length === 1) setPreview(parsed);
        else await save(parsed);
      } catch (error) {
        recordFailure(file.name, file.size, error);
      }
    }
    setImporting(false);
  };

  const confirmPreview = async () => {
    if (!preview) return;
    setImporting(true);
    await save(preview);
    setPreview(null);
    setImporting(false);
  };

  const openImported = (sessionId: string) => {
    const session = useStore.getState().sessions.find((s) => s.id === sessionId);
    if (session) onOpen(session);
  };

  return (
    <Box sx={{ pt: 3, pb: 4 }}>
      <Typography variant="h2">Import API requests</Typography>
      <Typography color="text.secondary">Each file becomes a session. Files are read on this computer.</Typography>
      {preview
        ? <FilePreviewCard file={preview} importing={importing} onConfirm={confirmPreview} onCancel={() => setPreview(null)} />
        : <DropZone disabled={importing} onFiles={handleFiles} />}
      <ImportHistory
        files={history}
        onOpen={openImported}
        onDismiss={(key) => setHistory((prev) => prev.filter((file) => file.key !== key))}
      />
      {!preview && <ImportFormats />}
    </Box>
  );
}
