import React, { useMemo, useState } from 'react';
import {
  Alert, Box, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { CodePane } from '@/components/ui/CodePane';
import { ProtobufDecoder } from '@/services/ProtobufDecoder';
import { ProtobufField } from '@/types';
import { plural } from '@/utils/format';

const MAX_VALUE_LENGTH = 100;
const MAX_INLINE_BYTES = 32;

interface ProtobufDetailProps {
  data: string;
  contentType?: string;
}

function formatValue(value: ProtobufField['value']): string {
  if (value instanceof Uint8Array) {
    if (value.length > MAX_INLINE_BYTES) return `<${value.length} bytes>`;
    return Array.from(value).map((byte) => byte.toString(16).padStart(2, '0')).join(' ');
  }
  const text = String(value);
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH)}…` : text;
}

function FieldTable({ fields }: { fields: ProtobufField[] }) {
  return (
    <TableContainer>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell align="right">Field</TableCell>
            <TableCell>Wire type</TableCell>
            <TableCell>Value</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {fields.map((field, index) => (
            <TableRow key={index}>
              <TableCell align="right"><Typography variant="monoSmall">{field.fieldNumber}</Typography></TableCell>
              <TableCell>{field.wireTypeName}</TableCell>
              <TableCell sx={{ overflowWrap: 'anywhere' }}><Typography variant="monoSmall">{formatValue(field.value)}</Typography></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export default function ProtobufDetail({ data, contentType }: ProtobufDetailProps) {
  const [viewMode, setViewMode] = useState<'decoded' | 'hex'>('decoded');
  const result = useMemo(() => ProtobufDecoder.getInstance().decode(data), [data]);
  const decoded = result.success && result.fields.length > 0;

  return (
    <Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" component="h4">Protobuf response</Typography>
          <Typography color="text.secondary" noWrap>
            {[decoded ? plural(result.fields.length, 'field') : '', contentType].filter(Boolean).join(', ')}
          </Typography>
        </Box>
        <ToggleButtonGroup size="small" exclusive value={viewMode} aria-label="Response format" onChange={(_, value) => value && setViewMode(value)}>
          <ToggleButton value="decoded">Decoded</ToggleButton>
          <ToggleButton value="hex">Hex</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      {viewMode === 'decoded' && decoded && <FieldTable fields={result.fields} />}
      {viewMode === 'decoded' && !decoded && (
        <>
          {result.error && <Alert severity="warning" sx={{ mb: 1 }}>Couldn&apos;t decode this message: {result.error}. Raw bytes are shown instead.</Alert>}
          <CodePane label="Raw bytes" wrap>{result.rawHex || data}</CodePane>
        </>
      )}
      {viewMode === 'hex' && <CodePane label="Raw bytes">{result.rawHex || ProtobufDecoder.getInstance().toHexDump(data)}</CodePane>}
    </Box>
  );
}
