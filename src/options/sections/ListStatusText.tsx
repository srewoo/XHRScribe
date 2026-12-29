import React from 'react';
import { Box } from '@mui/material';
import CheckCircle from '@mui/icons-material/CheckCircleOutline';
import { ModelListState } from '@/components/useModelLists';
import { listProblem } from '@/services/llm/models';
import { Connection } from '@/services/llm/providers';
import { plural } from '@/utils/format';

export const listFailed = (list?: ModelListState): boolean => list !== undefined && list.status !== 'loading' && list.status !== 'ready';

/** One line on whether a connection works and what it offers. */
export function ListStatusText({ list, connection }: { list?: ModelListState; connection: Pick<Connection, 'provider' | 'name'> }) {
  if (!list) return <> </>;
  if (list.status === 'loading') return <>Checking with {connection.name}…</>;
  if (list.status !== 'ready') return <>{listProblem(list.status, connection)}</>;
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'success.main' }}>
      <CheckCircle fontSize="small" />{connection.name} answered with {plural(list.models.length, 'model')}
    </Box>
  );
}
