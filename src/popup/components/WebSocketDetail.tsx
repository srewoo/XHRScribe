import React, { useMemo, useState } from 'react';
import { Box, ButtonBase, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import { layout, target } from '@/designTokens';
import { CodePane } from '@/components/ui/CodePane';
import { WebSocketParser } from '@/services/WebSocketParser';
import { ParsedWebSocketFrame } from '@/types';
import { asText, formatBytes, formatDuration, plural } from '@/utils/format';

type Direction = 'all' | ParsedWebSocketFrame['direction'];

interface WebSocketDetailProps {
  // Raw CDP frames; WebSocketParser is the boundary that gives them a shape.
  frames: any[];
}

function FrameRow({ frame, expanded, onToggle }: { frame: ParsedWebSocketFrame; expanded: boolean; onToggle: () => void }) {
  const sent = frame.direction === 'sent';
  return (
    <Box component="li" sx={{ borderBottom: 1, borderColor: 'divider' }}>
      <ButtonBase
        onClick={onToggle}
        aria-expanded={expanded}
        sx={{ width: '100%', minHeight: target.desktop, gap: 1, justifyContent: 'flex-start', textAlign: 'left', '&:hover': { bgcolor: 'action.hover' } }}
      >
        {sent ? <ArrowUpward fontSize="small" color="action" /> : <ArrowDownward fontSize="small" color="action" />}
        <Typography variant="caption" color="text.secondary" sx={{ width: '3.5rem', flexShrink: 0 }}>{sent ? 'Sent' : 'Received'}</Typography>
        {frame.eventType && <Typography variant="monoSmall" sx={{ fontWeight: 'fontWeightBold', flexShrink: 0 }}>{frame.eventType}</Typography>}
        <Typography variant="monoSmall" noWrap sx={{ flex: 1, minWidth: 0 }}>{frame.data}</Typography>
        <Typography variant="monoSmall" color="text.secondary" sx={{ flexShrink: 0 }}>{formatBytes(frame.size)}</Typography>
      </ButtonBase>
      {expanded && (
        <Box sx={{ pb: 1 }}>
          <CodePane wrap>{frame.parsedData ? asText(frame.parsedData) : frame.data}</CodePane>
        </Box>
      )}
    </Box>
  );
}

export default function WebSocketDetail({ frames }: WebSocketDetailProps) {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [filter, setFilter] = useState('');
  const [direction, setDirection] = useState<Direction>('all');

  const parsed = useMemo(() => WebSocketParser.getInstance().parseFrames(frames), [frames]);
  const stats = useMemo(() => WebSocketParser.getInstance().computeStats(parsed), [parsed]);
  const filtered = useMemo(() => {
    const needle = filter.toLowerCase();
    return parsed.filter((frame) => (direction === 'all' || frame.direction === direction)
      && [frame.data, frame.eventType ?? '', frame.channel ?? ''].some((text) => text.toLowerCase().includes(needle)));
  }, [parsed, filter, direction]);

  const summary = [
    plural(stats.totalFrames, 'frame'), `${stats.sentFrames} sent`, `${stats.receivedFrames} received`,
    formatBytes(stats.totalBytes), stats.durationMs > 0 ? formatDuration(stats.durationMs) : '',
  ].filter(Boolean).join(', ');

  return (
    <Box>
      <Typography variant="subtitle2" component="h4">WebSocket frames</Typography>
      <Typography color="text.secondary">{summary}</Typography>
      {stats.channels.length > 0 && (
        <Typography color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>Channels: {stats.channels.join(', ')}</Typography>
      )}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, my: 1 }}>
        <TextField
          size="small"
          type="search"
          placeholder="Filter frames"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          slotProps={{ htmlInput: { 'aria-label': 'Filter frames' } }}
          sx={{ flex: '1 1 10rem' }}
        />
        <ToggleButtonGroup size="small" exclusive value={direction} aria-label="Frame direction" onChange={(_, value: Direction | null) => value && setDirection(value)}>
          <ToggleButton value="all">All</ToggleButton>
          <ToggleButton value="sent">Sent</ToggleButton>
          <ToggleButton value="received">Received</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, maxHeight: layout.scrollRegion, overflow: 'auto' }}>
        {filtered.map((frame, index) => (
          <FrameRow
            key={index}
            frame={frame}
            expanded={expandedIndex === index}
            onToggle={() => setExpandedIndex(expandedIndex === index ? null : index)}
          />
        ))}
      </Box>
      {filtered.length === 0 && (
        <Typography color="text.secondary" sx={{ py: 1 }}>No frames match. Clear the filter or choose All.</Typography>
      )}
    </Box>
  );
}
