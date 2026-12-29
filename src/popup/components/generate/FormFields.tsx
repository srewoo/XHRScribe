import React from 'react';
import { Box, Checkbox, FormControl, FormControlLabel, FormLabel, ListSubheader, MenuItem, Radio, RadioGroup, Slider, TextField, Typography } from '@mui/material';
import { layout } from '@/designTokens';
import { AIModel, TestFramework } from '@/types';
import { modelsFor, PROVIDER_LABELS, providerOf, PROVIDERS } from '../modelOptions';
import { CHECK_LABELS, Coverage, entriesOf, EXTRAS, GenerateForm, OutputMode } from './form';
import { FRAMEWORKS } from './frameworks';

const MAX_PARALLEL = 5;

interface FieldsProps {
  form: GenerateForm;
  onChange: (changes: Partial<GenerateForm>) => void;
  disabled: boolean;
}

const twoColumns = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } } as const;

export function TargetFields({ form, onChange, disabled }: FieldsProps) {
  return (
    <Box sx={{ ...twoColumns, gap: 2 }}>
      <TextField select fullWidth size="small" label="Test framework" value={form.framework} disabled={disabled} onChange={(e) => onChange({ framework: e.target.value as TestFramework })}>
        {entriesOf(FRAMEWORKS).map(([value, { label }]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
      </TextField>
      <TextField
        select fullWidth size="small" label="AI model" value={form.model} disabled={disabled}
        onChange={(e) => {
          const model = e.target.value as AIModel;
          onChange({ model, provider: providerOf(model) });
        }}
      >
        {PROVIDERS.flatMap((provider) => [
          <ListSubheader key={provider} sx={{ pointerEvents: 'none' }}>{PROVIDER_LABELS[provider]}</ListSubheader>,
          ...modelsFor(provider).map(({ value, label }) => <MenuItem key={value} value={value}>{label}</MenuItem>),
        ])}
      </TextField>
    </Box>
  );
}

export function CheckFields({ form, onChange, disabled }: FieldsProps) {
  const { checks } = form;
  return (
    <>
      <FormControl component="fieldset" disabled={disabled} sx={{ display: 'flex' }}>
        <FormLabel component="legend">Tests to include</FormLabel>
        <Box sx={twoColumns}>
          {entriesOf(CHECK_LABELS).map(([key, label]) => (
            <FormControlLabel
              key={key}
              label={label}
              control={<Checkbox checked={checks[key]} onChange={(e) => onChange({ checks: { ...checks, [key]: e.target.checked } })} />}
            />
          ))}
        </Box>
      </FormControl>
      <FormControl component="fieldset" disabled={disabled} sx={{ mt: 2 }}>
        <FormLabel component="legend">How thorough</FormLabel>
        <RadioGroup row value={checks.testCoverage} onChange={(_, value) => onChange({ checks: { ...checks, testCoverage: value as Coverage } })}>
          <FormControlLabel value="minimal" control={<Radio />} label="Minimal" />
          <FormControlLabel value="standard" control={<Radio />} label="Standard" />
          <FormControlLabel value="exhaustive" control={<Radio />} label="Exhaustive" />
        </RadioGroup>
      </FormControl>
    </>
  );
}

function ExtraFields({ form, onChange, disabled }: FieldsProps) {
  return (
    <Box sx={{ mt: 1 }}>
      <Box sx={{ ...twoColumns, rowGap: 1 }}>
        {entriesOf(EXTRAS).map(([key, { label, hint }]) => (
          <FormControlLabel
            key={key}
            disabled={disabled}
            sx={{ alignItems: 'flex-start' }}
            control={<Checkbox checked={form.extras[key]} onChange={(e) => onChange({ extras: { ...form.extras, [key]: e.target.checked } })} />}
            label={(
              <Box component="span" sx={{ display: 'block', pt: 1 }}>
                {label}
                <Typography variant="caption" color="text.secondary" component="span" sx={{ display: 'block' }}>{hint}</Typography>
              </Box>
            )}
          />
        ))}
      </Box>
      <Box sx={{ mt: 2, px: 1, maxWidth: layout.proseWidth }}>
        <Typography id="parallel-tasks" sx={{ mx: -1, fontVariantNumeric: 'tabular-nums' }}>Work on {form.maxConcurrency} at a time</Typography>
        <Slider
          size="small" marks min={1} max={MAX_PARALLEL} aria-labelledby="parallel-tasks" disabled={disabled}
          value={form.maxConcurrency} onChange={(_, value) => onChange({ maxConcurrency: value as number })}
        />
      </Box>
    </Box>
  );
}

export function OutputFields(props: FieldsProps) {
  const { form, onChange, disabled } = props;
  return (
    <>
      <FormControl component="fieldset" disabled={disabled}>
        <FormLabel component="legend">Output</FormLabel>
        <RadioGroup value={form.mode} onChange={(_, value) => onChange({ mode: value as OutputMode })}>
          <FormControlLabel value="tests" control={<Radio />} label="Tests only" />
          <FormControlLabel value="bundle" control={<Radio />} label="Tests plus specs and reports" />
        </RadioGroup>
      </FormControl>
      {form.mode === 'bundle' && <ExtraFields {...props} />}
    </>
  );
}
