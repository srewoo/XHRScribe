import React, { useState } from 'react';
import { Box, Button, TextField, Typography } from '@mui/material';
import { ModelListState } from '@/components/useModelLists';
import { checkBaseUrl, Connection } from '@/services/llm/providers';
import { listFailed, ListStatusText } from './ListStatusText';
import SecretField from './SecretField';
import { SectionProps } from './SettingsSection';

interface CustomProviderFieldsProps extends SectionProps {
  connection?: Connection;
  list?: ModelListState;
  onCheck: (connection: Connection) => void;
}

const EMPTY = { name: '', baseUrl: '' };

export default function CustomProviderFields({ settings, onChange, connection, list, onCheck }: CustomProviderFieldsProps) {
  const [left, setLeft] = useState(false);
  const { name, baseUrl } = settings.customProvider ?? EMPTY;
  const update = (changes: Partial<typeof EMPTY>) => onChange({ customProvider: { name, baseUrl, ...changes } });
  const problem = baseUrl.trim() && left ? checkBaseUrl(baseUrl).error : undefined;

  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <TextField
        fullWidth size="small" label="Name (optional)" placeholder="OpenRouter" value={name}
        onChange={(e) => update({ name: e.target.value })}
      />
      <TextField
        fullWidth size="small" type="url" label="Base URL" placeholder="https://openrouter.ai/api/v1" value={baseUrl}
        error={Boolean(problem)} helperText={problem ?? 'The part before /chat/completions'}
        onFocus={() => setLeft(false)} onBlur={() => setLeft(true)} onChange={(e) => update({ baseUrl: e.target.value })}
        slotProps={{ htmlInput: { autoComplete: 'off', spellCheck: false } }}
      />
      <SecretField
        label="Custom provider API key (optional)" owner="custom provider" value={settings.apiKeys.custom ?? ''}
        onChange={(value) => onChange({ apiKeys: { ...settings.apiKeys, custom: value } })}
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, rowGap: 0.5 }}>
        <Button variant="outlined" disabled={!connection || list?.status === 'loading'} onClick={() => connection && onCheck(connection)}>Check connection</Button>
        <Typography role="status" variant="caption" color={listFailed(list) ? 'error' : 'text.secondary'} sx={{ flex: '1 1 0', minWidth: 'min(100%, 200px)' }}>
          {connection && <ListStatusText list={list} connection={connection} />}
        </Typography>
      </Box>
    </Box>
  );
}
