import React, { useEffect, useState } from 'react';
import { Box, Button, ButtonBase, Checkbox, InputAdornment, TextField, Typography } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import Search from '@mui/icons-material/Search';
import { target } from '@/designTokens';
import { EmptyState } from '@/components/ui/EmptyState';
import { MethodLabel, StatusCode } from '@/components/ui/HttpLabels';
import { NetworkRequest } from '@/types';
import { formatDuration, pathOf } from '@/utils/format';
import RequestDetails from './RequestDetails';

interface RequestListProps {
  requests: NetworkRequest[];
  selectionMode?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
  emptyTitle?: string;
  emptyDescription?: string;
}

// Render only this many rows at once; a session can hold thousands of requests
// and mounting them all janks the panel. Rows are expandable (variable height)
// so a fixed-size virtual list is unsuitable: we window by render cap instead
// and let the user reveal more on demand. (plan.md 6.1)
const RENDER_CAP = 150;

function matches(request: NetworkRequest, filter: string): boolean {
  const needle = filter.toLowerCase();
  return [request.url, request.method, String(request.status ?? '')].some((text) => text.toLowerCase().includes(needle));
}

function RequestRow({ request, expanded, onToggle }: { request: NetworkRequest; expanded: boolean; onToggle: () => void }) {
  return (
    <ButtonBase
      onClick={onToggle}
      aria-expanded={expanded}
      title={request.url}
      sx={{ flex: 1, minWidth: 0, minHeight: target.primary, justifyContent: 'flex-start', gap: 1, textAlign: 'left', '&:hover': { bgcolor: 'action.hover' } }}
    >
      <MethodLabel method={request.method} />
      <Typography variant="monoSmall" noWrap sx={{ flex: 1, minWidth: 0 }}>{pathOf(request.url)}</Typography>
      <StatusCode status={request.status} />
      <Typography variant="monoSmall" color="text.secondary" sx={{ flexShrink: 0, minWidth: '4rem', textAlign: 'right' }}>
        {formatDuration(request.duration)}
      </Typography>
      <ExpandMore
        color="action"
        sx={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: (t) => t.transitions.create('transform') }}
      />
    </ButtonBase>
  );
}

export default function RequestList(props: RequestListProps) {
  const {
    requests, selectionMode, selectedIds, onToggleSelect,
    emptyTitle = 'No requests in this session',
    emptyDescription = 'Record again and use a part of the page that calls an API.',
  } = props;
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [visibleCount, setVisibleCount] = useState(RENDER_CAP);
  useEffect(() => { setVisibleCount(RENDER_CAP); }, [filter]);

  if (requests.length === 0) return <EmptyState title={emptyTitle} description={emptyDescription} />;

  const filtered = filter ? requests.filter((request) => matches(request, filter)) : requests;
  const visible = filtered.slice(0, visibleCount);
  const hidden = filtered.length - visible.length;

  return (
    <Box sx={{ pb: 3 }}>
      <TextField
        fullWidth
        size="small"
        type="search"
        placeholder="Filter by path, method or status"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        slotProps={{
          htmlInput: { 'aria-label': 'Filter requests' },
          input: { startAdornment: <InputAdornment position="start"><Search /></InputAdornment> },
        }}
        sx={{ mb: 1 }}
      />
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {visible.map((request) => (
          <Box component="li" key={request.id} sx={{ borderBottom: 1, borderColor: 'divider' }}>
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
              {selectionMode && (
                <Checkbox
                  checked={selectedIds?.has(request.id) ?? false}
                  onChange={() => onToggleSelect?.(request.id)}
                  slotProps={{ input: { 'aria-label': `Select ${request.method} ${pathOf(request.url)}` } }}
                />
              )}
              <RequestRow
                request={request}
                expanded={expandedId === request.id}
                onToggle={() => setExpandedId(expandedId === request.id ? null : request.id)}
              />
            </Box>
            {expandedId === request.id && <RequestDetails request={request} />}
          </Box>
        ))}
      </Box>
      {filtered.length === 0 && (
        <EmptyState
          title="No matching requests"
          description={`Nothing here matches "${filter}".`}
          actions={<Button variant="outlined" onClick={() => setFilter('')}>Clear filter</Button>}
        />
      )}
      {hidden > 0 && (
        <Button sx={{ mt: 1, ml: -1.5 }} onClick={() => setVisibleCount((n) => n + RENDER_CAP)}>
          Show {Math.min(hidden, RENDER_CAP)} more of {hidden.toLocaleString()}
        </Button>
      )}
    </Box>
  );
}
