import React, { useState } from 'react';
import { Box, Button, Checkbox, FormControlLabel, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { MethodLabel } from '@/components/ui/HttpLabels';
import { plural } from '@/utils/format';
import { EndpointSummary, mainHostOf, resourceOf } from './endpoints';

const ROWS_SHOWN = 6;

interface EndpointPickerProps {
  endpoints: EndpointSummary[];
  excluded: Set<string>;
  onChange: (excluded: Set<string>) => void;
  disabled: boolean;
}

function EndpointRow({ endpoint, checked, disabled, showHost, onToggle }: {
  endpoint: EndpointSummary; checked: boolean; disabled: boolean; showHost: boolean; onToggle: () => void;
}) {
  const path = showHost && endpoint.host ? `${endpoint.host}${endpoint.path}` : endpoint.path;
  return (
    <Box component="li" sx={{ borderBottom: 1, borderColor: 'divider' }}>
      <FormControlLabel
        disabled={disabled}
        control={<Checkbox checked={checked} onChange={onToggle} />}
        sx={{ display: 'flex', mr: 0, '& .MuiFormControlLabel-label': { flex: 1, minWidth: 0 } }}
        label={(
          <Box component="span" title={path} sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
            <MethodLabel method={endpoint.method} />
            <Typography variant="monoSmall" noWrap sx={{ flex: 1, minWidth: 0 }}>{path}</Typography>
            <Typography variant="caption" color="text.secondary" component="span" sx={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
              {plural(endpoint.count, 'call')}
            </Typography>
          </Box>
        )}
      />
    </Box>
  );
}

function groupByResource(endpoints: EndpointSummary[]): Array<[string, EndpointSummary[]]> {
  const groups = new Map<string, EndpointSummary[]>();
  endpoints.forEach((endpoint) => {
    const resource = resourceOf(endpoint.path);
    groups.set(resource, [...(groups.get(resource) ?? []), endpoint]);
  });
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

export default function EndpointPicker({ endpoints, excluded, onChange, disabled }: EndpointPickerProps) {
  const [showAll, setShowAll] = useState(false);
  const [view, setView] = useState<'list' | 'resource'>('list');
  const selected = endpoints.filter(({ signature }) => !excluded.has(signature)).length;
  const mainHost = mainHostOf(endpoints);
  const visible = showAll ? endpoints : endpoints.slice(0, ROWS_SHOWN);
  const groups: Array<[string, EndpointSummary[]]> = view === 'resource' ? groupByResource(visible) : [['', visible]];

  const toggle = (signature: string) => {
    const next = new Set(excluded);
    if (!next.delete(signature)) next.add(signature);
    onChange(next);
  };
  const toggleAll = () => onChange(selected === endpoints.length ? new Set(endpoints.map(({ signature }) => signature)) : new Set());

  return (
    <Box component="section" aria-label="Endpoints">
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
        <FormControlLabel
          disabled={disabled}
          control={<Checkbox checked={selected > 0 && selected === endpoints.length} indeterminate={selected > 0 && selected < endpoints.length} onChange={toggleAll} />}
          label={<Typography variant="subtitle2" component="span">{selected} of {plural(endpoints.length, 'endpoint')}</Typography>}
          sx={{ flex: 1 }}
        />
        {endpoints.length > ROWS_SHOWN && (
          <ToggleButtonGroup exclusive size="small" value={view} aria-label="Arrange endpoints" onChange={(_, value) => value && setView(value)}>
            <ToggleButton value="list">List</ToggleButton>
            <ToggleButton value="resource">By resource</ToggleButton>
          </ToggleButtonGroup>
        )}
      </Box>
      {groups.map(([resource, rows]) => (
        <Box key={resource}>
          {resource && <Typography variant="subtitle2" component="h4" sx={{ mt: 2 }}>{resource}</Typography>}
          <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {rows.map((endpoint) => (
              <EndpointRow
                key={endpoint.signature}
                endpoint={endpoint}
                checked={!excluded.has(endpoint.signature)}
                disabled={disabled}
                showHost={endpoint.host !== mainHost}
                onToggle={() => toggle(endpoint.signature)}
              />
            ))}
          </Box>
        </Box>
      ))}
      {endpoints.length > ROWS_SHOWN && (
        <Button sx={{ mt: 1, ml: -1.5 }} onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `Show ${endpoints.length - ROWS_SHOWN} more`}
        </Button>
      )}
    </Box>
  );
}
