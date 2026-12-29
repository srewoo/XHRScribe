import React from 'react';
import { Autocomplete, Box, createFilterOptions, TextField } from '@mui/material';
import { useModelLists } from '@/components/useModelLists';
import { connectionFor, PROVIDERS } from '@/services/llm/providers';
import { useStore } from '@/store/useStore';
import { AIProvider } from '@/types';
import { GenerateForm } from './form';
import { choicesNote, chosenOf, ModelChoice, modelChoices } from './modelChoices';

interface ModelPickerProps {
  form: GenerateForm;
  onChange: (changes: Partial<GenerateForm>) => void;
  disabled: boolean;
}

const MAX_SHOWN = 200;
const filterOptions = createFilterOptions<ModelChoice>({ limit: MAX_SHOWN, stringify: ({ label, id, group }) => `${label} ${id} ${group}` });

/** Lists what the saved keys give access to, grouped by provider. */
export default function ModelPicker({ form, onChange, disabled }: ModelPickerProps) {
  const { settings } = useStore();
  const connections = settings ? PROVIDERS.flatMap((provider) => connectionFor(provider, settings) ?? []) : [];
  const { listFor } = useModelLists(connections);
  const listOf = (provider: AIProvider) => listFor(connections.find((connection) => connection.provider === provider));
  const choices = modelChoices(form, settings, listOf);

  return (
    <Autocomplete
      size="small" forcePopupIcon clearIcon={null}
      disabled={disabled || choices.length === 0}
      options={choices}
      value={chosenOf(choices, form)}
      filterOptions={filterOptions}
      groupBy={({ group }) => group}
      getOptionLabel={({ label }) => label}
      getOptionKey={({ provider, id }) => `${provider}:${id}`}
      isOptionEqualToValue={(option, value) => option.provider === value.provider && option.id === value.id}
      onChange={(_, choice) => { if (choice) onChange({ provider: choice.provider, model: choice.id }); }}
      renderOption={({ key, ...option }, { label, id }) => (
        <Box key={key} component="li" {...option} title={id}><Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{label}</Box></Box>
      )}
      renderInput={(params) => (
        <TextField {...params} label="AI model" helperText={settings && choicesNote(connections, listOf, form.provider, choices.length)} />
      )}
    />
  );
}
