import React, { useState } from 'react';
import { Box, Button, IconButton, InputAdornment, TextField, Tooltip } from '@mui/material';
import CheckCircle from '@mui/icons-material/CheckCircleOutline';
import Visibility from '@mui/icons-material/VisibilityOutlined';
import VisibilityOff from '@mui/icons-material/VisibilityOffOutlined';
import { KeyProvider, KeyStatus, verifyApiKey } from '../verifyApiKey';

interface ApiKeyFieldProps {
  provider: KeyProvider;
  /** Company name, e.g. "OpenAI". */
  name: string;
  value: string;
  onChange: (value: string) => void;
}

function statusText(name: string): Record<KeyStatus, React.ReactNode> {
  return {
    idle: ' ',
    checking: `Checking with ${name}…`,
    valid: (
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'success.main' }}>
        <CheckCircle fontSize="small" />{name} accepted this key
      </Box>
    ),
    rejected: `${name} refused this key. Copy it again, or create a new one.`,
    unreachable: `Couldn't reach ${name}. Check your connection and try again.`,
  };
}

export default function ApiKeyField({ provider, name, value, onChange }: ApiKeyFieldProps) {
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState<KeyStatus>('idle');
  const toggleLabel = `${visible ? 'Hide' : 'Show'} key for ${name}`;

  const handleVerify = async () => {
    setStatus('checking');
    setStatus(await verifyApiKey(provider, value));
  };

  return (
    <TextField
      fullWidth
      size="small"
      label={`${name} API key`}
      type={visible ? 'text' : 'password'}
      value={value}
      error={status === 'rejected' || status === 'unreachable'}
      helperText={statusText(name)[status]}
      onChange={(e) => { onChange(e.target.value); setStatus('idle'); }}
      slotProps={{
        htmlInput: { autoComplete: 'off', spellCheck: false },
        formHelperText: { role: 'status' },
        input: {
          endAdornment: (
            <InputAdornment position="end">
              {value && <Button onClick={handleVerify} disabled={status === 'checking'}>Verify</Button>}
              <Tooltip title={visible ? 'Hide' : 'Show'}>
                <IconButton edge="end" aria-label={toggleLabel} onClick={() => setVisible(!visible)}>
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
