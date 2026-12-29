import React from 'react';
import { Autocomplete, Box, createFilterOptions, TextField, Typography } from '@mui/material';
import { ModelListState } from '@/components/useModelLists';
import { commonModels, isListed } from '@/popup/components/modelOptions';
import { listProblem } from '@/services/llm/models';
import { AIModel, AIProvider } from '@/types';
import { plural } from '@/utils/format';

interface ModelFieldProps {
  provider: AIProvider;
  /** What the user calls the provider. */
  name: string;
  value: AIModel;
  /** Undefined while the provider isn't set up. */
  list?: ModelListState;
  onChange: (model: AIModel) => void;
}

const MAX_SHOWN = 100;

function hint({ provider, name, value, list }: ModelFieldProps): string {
  if (!list) return provider === 'custom' ? 'Check the connection above to list its models' : `Add your ${name} API key above to list the models it can use`;
  if (list.status === 'loading') return 'Loading models…';
  if (list.status !== 'ready') return listProblem(list.status, { provider, name });
  if (list.models.length === 0) return provider === 'local' ? 'Ollama has no models yet. Run "ollama pull qwen2.5-coder", then reload the list.' : `${name} lists no models that can write text`;
  if (value && !isListed(provider, value, list.models)) return `${value} isn't in the list from ${name}, so it may not work`;
  const count = plural(list.models.length, 'model');
  return provider === 'local' ? `${count} installed` : provider === 'custom' ? `${count} available` : `${count} available to this key`;
}

/** Any model can be typed, because a list can be incomplete or not allowed for a key. */
export default function ModelField(props: ModelFieldProps) {
  const { provider, value, list, onChange } = props;
  const models = list?.status === 'ready' ? list.models : commonModels(provider);
  const labels = new Map(models.map(({ id, label }) => [id, label]));
  return (
    <Autocomplete
      freeSolo forcePopupIcon size="small"
      options={models.map(({ id }) => id)}
      filterOptions={createFilterOptions({ limit: MAX_SHOWN, stringify: (id) => `${labels.get(id)} ${id}` })}
      loading={list?.status === 'loading'}
      inputValue={value}
      value={value || null}
      onChange={(_, next) => onChange(next ?? '')}
      onInputChange={(_, next, reason) => { if (reason === 'input' || reason === 'clear') onChange(next); }}
      renderOption={({ key, ...option }, id) => (
        <Box key={key} component="li" {...option}>
          <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {labels.get(id)}
            {labels.get(id) !== id && <Typography variant="caption" component="span" color="text.secondary" sx={{ display: 'block' }}>{id}</Typography>}
          </Box>
        </Box>
      )}
      renderInput={(params) => (
        <TextField
          {...params} label="Model" helperText={hint(props)}
          slotProps={{ formHelperText: { role: 'status' }, htmlInput: { ...params.inputProps, spellCheck: false } }}
        />
      )}
    />
  );
}
