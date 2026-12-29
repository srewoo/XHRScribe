import React, { useState } from 'react';
import { Box, Button, Checkbox, FormControlLabel, IconButton, TextField, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import { Settings } from '@/types';
import { SectionProps, SettingsSection } from './SettingsSection';

type Masking = Settings['dataMasking'];
type MaskKey = 'maskTokens' | 'maskPII' | 'maskEmails';

const MASKS: Array<{ key: MaskKey; label: string; hint: string }> = [
  { key: 'maskTokens', label: 'Tokens, keys and passwords', hint: 'API keys, passwords, JWTs and auth headers' },
  { key: 'maskPII', label: 'Personal information', hint: 'Phone numbers, SSNs, card numbers and IP addresses' },
  { key: 'maskEmails', label: 'Email addresses', hint: 'Replaced with ***EMAIL***' },
];

function MaskCheckbox({ label, hint, checked, disabled, onChange }: {
  label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void;
}) {
  return (
    <FormControlLabel
      disabled={disabled}
      sx={{ display: 'flex', alignItems: 'flex-start' }}
      control={<Checkbox checked={checked} onChange={(e) => onChange(e.target.checked)} />}
      label={(
        <Box component="span" sx={{ display: 'block', py: 1 }}>
          {label}
          <Typography variant="caption" color="text.secondary" component="span" sx={{ display: 'block' }}>{hint}</Typography>
        </Box>
      )}
    />
  );
}

function CustomPatterns({ masking, onChange }: { masking: Masking; onChange: (patterns: string[]) => void }) {
  const [pattern, setPattern] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      new RegExp(pattern);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'This is not a valid regular expression.');
      return;
    }
    if (masking.customPatterns.includes(pattern)) {
      setError('This pattern is already in the list.');
      return;
    }
    onChange([...masking.customPatterns, pattern]);
    setPattern('');
  };

  return (
    <>
      <Box component="form" onSubmit={handleAdd} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        <TextField
          fullWidth size="small" label="Regular expression" placeholder="CUST-\d{6}" value={pattern} disabled={!masking.enabled}
          onChange={(e) => { setPattern(e.target.value); setError(null); }}
          error={Boolean(error)} helperText={error}
        />
        <Button type="submit" variant="outlined" size="large" disabled={!masking.enabled || !pattern.trim()}>Add</Button>
      </Box>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, mt: 1 }}>
        {masking.customPatterns.map((item) => (
          <Box component="li" key={item} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5, borderBottom: 1, borderColor: 'divider' }}>
            <Typography variant="mono" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{item}</Typography>
            <IconButton aria-label={`Remove pattern ${item}`} onClick={() => onChange(masking.customPatterns.filter((p) => p !== item))}>
              <Close fontSize="small" />
            </IconButton>
          </Box>
        ))}
      </Box>
    </>
  );
}

export default function PrivacySection({ settings, onChange }: SectionProps) {
  const { dataMasking } = settings;
  const patch = (changes: Partial<Masking>) => onChange({ dataMasking: { ...dataMasking, ...changes } });
  return (
    <>
      <SettingsSection title="Data masking" description="Sensitive values are replaced before a session is stored or sent to an AI provider.">
        <MaskCheckbox label="Mask sensitive data" hint="Turns every rule on this page on or off" checked={dataMasking.enabled} onChange={(enabled) => patch({ enabled })} />
        <Box sx={{ pl: 3.5 }}>
          {MASKS.map(({ key, label, hint }) => (
            <MaskCheckbox key={key} label={label} hint={hint} checked={dataMasking[key]} disabled={!dataMasking.enabled} onChange={(checked) => patch({ [key]: checked })} />
          ))}
        </Box>
      </SettingsSection>
      <SettingsSection title="Your own patterns" description="Mask anything else that matches, such as customer or order numbers.">
        <CustomPatterns masking={dataMasking} onChange={(customPatterns) => patch({ customPatterns })} />
      </SettingsSection>
    </>
  );
}
