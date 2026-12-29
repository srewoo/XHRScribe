import React, { useState } from 'react';
import { IconButton, InputAdornment, TextField, Tooltip } from '@mui/material';
import Visibility from '@mui/icons-material/VisibilityOutlined';
import VisibilityOff from '@mui/icons-material/VisibilityOffOutlined';

interface SecretFieldProps {
  label: string;
  /** Whose key it is, e.g. "OpenAI", for the show and hide button. */
  owner: string;
  value: string;
  onChange: (value: string) => void;
  error?: boolean;
  helperText?: React.ReactNode;
  action?: React.ReactNode;
}

/** A key, hidden until the person asks to see it. */
export default function SecretField({ label, owner, value, onChange, error, helperText, action }: SecretFieldProps) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      fullWidth size="small" label={label} type={visible ? 'text' : 'password'}
      value={value} error={error} helperText={helperText} onChange={(e) => onChange(e.target.value)}
      slotProps={{
        htmlInput: { autoComplete: 'off', spellCheck: false },
        formHelperText: { role: 'status' },
        input: {
          endAdornment: (
            <InputAdornment position="end">
              {action}
              <Tooltip title={visible ? 'Hide' : 'Show'}>
                <IconButton edge="end" aria-label={`${visible ? 'Hide' : 'Show'} key for ${owner}`} onClick={() => setVisible(!visible)}>
                  {visible ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                </IconButton>
              </Tooltip>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}
