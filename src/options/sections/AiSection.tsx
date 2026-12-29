import React from 'react';
import { Alert, Box, MenuItem, TextField } from '@mui/material';
import { modelsFor, PROVIDER_LABELS, PROVIDERS } from '@/popup/components/modelOptions';
import { AIModel, AIProvider } from '@/types';
import { KeyProvider } from '../verifyApiKey';
import ApiKeyField from './ApiKeyField';
import { SectionProps, SettingsSection } from './SettingsSection';

const KEY_PROVIDERS: KeyProvider[] = ['openai', 'anthropic', 'gemini'];

const SUGGESTED_MODEL: Record<AIProvider, AIModel> = {
  openai: 'gpt-4.1-mini',
  anthropic: 'claude-sonnet-4-6',
  gemini: 'gemini-2.5-flash',
  local: 'llama-3.2',
};

const AUTH_EXAMPLE = `1. POST /api/login with TEST_USERNAME and TEST_PASSWORD
2. Read accessToken from the response
3. Send it as a Bearer token on every other request`;

export default function AiSection({ settings, onChange }: SectionProps) {
  return (
    <>
      <SettingsSection title="API keys" description="Add a key for each provider you want to use.">
        <Box sx={{ display: 'grid', gap: 1 }}>
          {KEY_PROVIDERS.map((provider) => (
            <ApiKeyField
              key={provider}
              provider={provider}
              name={PROVIDER_LABELS[provider]}
              value={settings.apiKeys[provider] ?? ''}
              onChange={(value) => onChange({ apiKeys: { ...settings.apiKeys, [provider]: value } })}
            />
          ))}
        </Box>
        <Alert severity="info" sx={{ mt: 1 }}>
          Keys are encrypted at rest in this browser and sent only to the provider they belong to. That stops
          casual inspection, but it is not a defence against malware on this profile, so use keys you can revoke.
        </Alert>
      </SettingsSection>

      <SettingsSection title="Default model" description="You can pick a different one each time you generate.">
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } }}>
          <TextField
            select fullWidth size="small" label="Provider" value={settings.aiProvider}
            onChange={(e) => {
              const aiProvider = e.target.value as AIProvider;
              onChange({ aiProvider, aiModel: SUGGESTED_MODEL[aiProvider] });
            }}
          >
            {PROVIDERS.map((provider) => <MenuItem key={provider} value={provider}>{PROVIDER_LABELS[provider]}</MenuItem>)}
          </TextField>
          <TextField select fullWidth size="small" label="Model" value={settings.aiModel} onChange={(e) => onChange({ aiModel: e.target.value as AIModel })}>
            {modelsFor(settings.aiProvider).map(({ value, label }) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
          </TextField>
        </Box>
      </SettingsSection>

      <SettingsSection title="How your API signs in" description="Describe the login flow and generated tests will follow it. Don't put real passwords here.">
        <TextField
          multiline fullWidth size="small" minRows={4} maxRows={12} label="Sign-in steps (optional)" placeholder={AUTH_EXAMPLE}
          value={settings.authGuide ?? ''} onChange={(e) => onChange({ authGuide: e.target.value })}
        />
      </SettingsSection>
    </>
  );
}
