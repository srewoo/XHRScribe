import React, { useState } from 'react';
import { Box, TextField } from '@mui/material';
import { SectionProps, SettingsSection } from './SettingsSection';

const toList = (text: string) => text.split(',').map((item) => item.trim()).filter(Boolean);

function DomainField({ label, hint, value, onChange }: { label: string; hint: string; value: string[]; onChange: (value: string[]) => void }) {
  // Local text keeps half-typed commas; the parsed list is what gets saved.
  const [text, setText] = useState(value.join(', '));
  const outOfDate = toList(text).join() !== value.join();
  return (
    <TextField
      fullWidth size="small" label={label} placeholder="api.example.com, example.org" helperText={hint}
      value={outOfDate ? value.join(', ') : text}
      onChange={(e) => { setText(e.target.value); onChange(toList(e.target.value)); }}
    />
  );
}

export default function FilterSection({ settings, onChange }: SectionProps) {
  const { filtering } = settings;
  return (
    <SettingsSection title="Domains to record" description="Separate domains with commas. Subdomains are included.">
      <Box sx={{ display: 'grid', gap: 2 }}>
        <DomainField
          label="Only record" hint="Leave empty to record every domain" value={filtering.includeDomains}
          onChange={(includeDomains) => onChange({ filtering: { ...filtering, includeDomains } })}
        />
        <DomainField
          label="Never record" hint="Good for analytics and ads" value={filtering.excludeDomains}
          onChange={(excludeDomains) => onChange({ filtering: { ...filtering, excludeDomains } })}
        />
      </Box>
    </SettingsSection>
  );
}
