import React, { useState } from 'react';
import { Box, Button, TextField, Typography } from '@mui/material';
import { layout } from '@/designTokens';

interface CorrectionEditorProps {
  code: string;
  framework: string;
}

/** Saves the user's edits, which later files for the same framework repeat. */
export default function CorrectionEditor({ code, framework }: CorrectionEditorProps) {
  const [draft, setDraft] = useState(code);
  const [savedDraft, setSavedDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = savedDraft === draft;

  const handleSave = async () => {
    setError(null);
    try {
      const { CorrectionTracker } = await import('@/services/CorrectionTracker');
      const count = await CorrectionTracker.getInstance().recordCorrection(code, draft, framework);
      if (count === 0) throw new Error('these lines repeat in the file, so there is no single place to change next time');
      setSavedDraft(draft);
    } catch (e) {
      setError(`Not saved: ${e instanceof Error ? e.message : 'unknown error'}.`);
    }
  };

  return (
    <Box>
      <Typography color="text.secondary" sx={{ mb: 1, maxWidth: layout.proseWidth }}>
        Edit the code the way you want it. The next file for this framework gets the same edits wherever these lines come back.
      </Typography>
      <TextField
        multiline fullWidth size="small" minRows={6} maxRows={16}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        error={Boolean(error)}
        helperText={error}
        slotProps={{
          htmlInput: { 'aria-label': 'Corrected code', spellCheck: false },
          input: { sx: (t) => ({ ...t.typography.monoSmall }) },
        }}
      />
      <Button variant="outlined" sx={{ mt: 1 }} disabled={saved || draft === code} onClick={handleSave}>
        {saved ? 'Saved' : 'Save correction'}
      </Button>
    </Box>
  );
}
