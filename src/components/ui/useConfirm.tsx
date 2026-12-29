import React, { useCallback, useRef, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
}

export type AskConfirm = (options: ConfirmOptions) => Promise<boolean>;

/** Promise-based confirm dialog; the single confirmation pattern in the app. */
export function useConfirm(): { askConfirm: AskConfirm; confirmDialog: React.ReactElement } {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);

  const askConfirm = useCallback<AskConfirm>((next) => new Promise((resolve) => {
    resolver.current?.(false);
    resolver.current = resolve;
    setOptions(next);
    setOpen(true);
  }), []);

  const settle = (confirmed: boolean) => {
    setOpen(false);
    resolver.current?.(confirmed);
    resolver.current = null;
  };

  const confirmDialog = (
    <Dialog open={open} onClose={() => settle(false)} maxWidth="sm" fullWidth aria-labelledby="confirm-title" aria-describedby="confirm-message">
      <DialogTitle id="confirm-title">{options?.title}</DialogTitle>
      <DialogContent>
        <DialogContentText id="confirm-message" sx={{ whiteSpace: 'pre-line' }}>{options?.message}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => settle(false)}>Cancel</Button>
        <Button variant="contained" color={options?.destructive ? 'error' : 'primary'} onClick={() => settle(true)}>
          {options?.confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );

  return { askConfirm, confirmDialog };
}
