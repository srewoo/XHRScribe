import React, { useState } from 'react';
import { Button } from '@mui/material';
import { ModelListState } from '@/components/useModelLists';
import { Connection } from '@/services/llm/providers';
import { listFailed, ListStatusText } from './ListStatusText';
import SecretField from './SecretField';

interface ApiKeyFieldProps {
  /** Company name, e.g. "OpenAI". */
  name: string;
  value: string;
  onChange: (value: string) => void;
  connection?: Connection;
  list?: ModelListState;
  onVerify: (connection: Connection) => Promise<void>;
}

export default function ApiKeyField({ name, value, onChange, connection, list, onVerify }: ApiKeyFieldProps) {
  const [verified, setVerified] = useState(false);
  const shown = verified ? list : undefined;
  return (
    <SecretField
      label={`${name} API key`}
      owner={name}
      value={value}
      onChange={(next) => { setVerified(false); onChange(next); }}
      error={listFailed(shown)}
      helperText={connection && shown ? <ListStatusText list={shown} connection={connection} /> : ' '}
      action={connection && (
        <Button disabled={shown?.status === 'loading'} onClick={() => { setVerified(true); void onVerify(connection); }}>Verify</Button>
      )}
    />
  );
}
