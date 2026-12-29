import React, { useState } from 'react';
import { Button, Checkbox, FormControlLabel, InputAdornment, TextField } from '@mui/material';
import { DEFAULT_COST_CAP_USD } from '@/popup/components/generate/costEstimate';
import { SectionProps, SettingsSection } from './SettingsSection';

interface AdvancedSectionProps extends SectionProps {
  onReset: () => void;
  onClearData: () => void;
}

function CostLimitField({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  const invalid = text.trim() === '' || !(Number(text) >= 0);
  return (
    <TextField
      size="small" label="Ask before spending more than" value={text} error={invalid}
      helperText={invalid ? 'Enter 0 or more, for example 0.50' : 'Estimated cost per run. Local models are free.'}
      onChange={(e) => {
        setText(e.target.value);
        if (e.target.value.trim() !== '' && Number(e.target.value) >= 0) onChange(Number(e.target.value));
      }}
      onBlur={() => setText(String(value))}
      slotProps={{ htmlInput: { inputMode: 'decimal' }, input: { startAdornment: <InputAdornment position="start">$</InputAdornment> } }}
    />
  );
}

export default function AdvancedSection({ settings, onChange, onReset, onClearData }: AdvancedSectionProps) {
  const { advanced } = settings;
  return (
    <>
      <SettingsSection title="AI usage">
        <CostLimitField
          key={advanced.maxGenerationCost === undefined ? 'default' : 'custom'}
          value={advanced.maxGenerationCost ?? DEFAULT_COST_CAP_USD}
          onChange={(maxGenerationCost) => onChange({ advanced: { ...advanced, maxGenerationCost } })}
        />
        <FormControlLabel
          sx={{ display: 'flex', mt: 1 }}
          control={<Checkbox checked={advanced.cacheResponses} onChange={(e) => onChange({ advanced: { ...advanced, cacheResponses: e.target.checked } })} />}
          label="Reuse the last answer when nothing has changed"
        />
      </SettingsSection>
      <SettingsSection title="Reset settings" description="Puts every setting back to its default and empties the API key fields.">
        <Button variant="outlined" onClick={onReset}>Reset to defaults</Button>
      </SettingsSection>
      <SettingsSection title="Clear encrypted data" description={'Use this if settings won\'t save or you see "Malformed UTF-8 data". It deletes your API keys and recorded sessions.'}>
        <Button variant="outlined" color="error" onClick={onClearData}>Clear encrypted data</Button>
      </SettingsSection>
    </>
  );
}
