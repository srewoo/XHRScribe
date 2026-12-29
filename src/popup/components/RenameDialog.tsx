import React, { useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material';

interface RenameDialogProps {
  initialName: string;
  onClose: () => void;
  onRename: (name: string) => Promise<void>;
}

export default function RenameDialog({ initialName, onClose, onRename }: RenameDialogProps) {
  const [name, setName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const trimmed = name.trim();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmed) return;
    setSaving(true);
    await onRename(trimmed);
    onClose();
  };

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="rename-title">
      <form onSubmit={submit}>
        <DialogTitle id="rename-title">Rename session</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            margin="dense"
            label="Session name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={!trimmed}
            helperText={trimmed ? ' ' : 'Enter a name for this session.'}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={!trimmed} loading={saving}>Rename</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
