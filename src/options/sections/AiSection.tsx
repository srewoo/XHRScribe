import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, MenuItem, TextField } from '@mui/material';
import { useModelLists } from '@/components/useModelLists';
import { suggestedModel } from '@/popup/components/modelOptions';
import { connectionKey } from '@/services/llm/models';
import { Connection, connectionFor, labelOf, PROVIDERS } from '@/services/llm/providers';
import { AIProvider } from '@/types';
import ApiKeyField from './ApiKeyField';
import CustomProviderFields from './CustomProviderFields';
import ModelField from './ModelField';
import { SectionProps, SettingsSection } from './SettingsSection';

const KEY_PROVIDERS = ['openai', 'anthropic', 'gemini'] as const;
const TYPING_PAUSE_MS = 600;

const AUTH_EXAMPLE = `1. POST /api/login with TEST_USERNAME and TEST_PASSWORD
2. Read accessToken from the response
3. Send it as a Bearer token on every other request`;

/** The lists behind this page. */
function useAiLists({ settings }: SectionProps) {
  // The key must not go to a half-typed address, so an edited one waits for "Check connection".
  const [checked, setChecked] = useState(() => connectionFor('custom', settings));
  const custom = connectionFor('custom', settings);
  const customChecked = checked && custom && connectionKey(checked) === connectionKey(custom) ? custom : undefined;
  const connection = (provider: AIProvider) => (provider === 'custom' ? customChecked : connectionFor(provider, settings));
  const { listFor, reload } = useModelLists([connection(settings.aiProvider), customChecked], TYPING_PAUSE_MS);
  const checkCustom = (next: Connection) => { setChecked(next); void reload(next); };
  return { custom, connection, listFor, reload, checkCustom };
}

function DefaultModel({ settings, onChange, connection, listFor, reload }: SectionProps & Pick<ReturnType<typeof useAiLists>, 'connection' | 'listFor' | 'reload'>) {
  const provider = settings.aiProvider;
  const chosen = connection(provider);
  const list = listFor(chosen);
  const [justSwitched, setJustSwitched] = useState(false);

  // Only the list knows what a custom or local provider offers, so the choice waits for it.
  useEffect(() => {
    if (!justSwitched || list?.status !== 'ready') return;
    setJustSwitched(false);
    if (list.models.length > 0) onChange({ aiModel: suggestedModel(provider, list.models) });
  }, [justSwitched, list, provider, onChange]);

  return (
    <>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } }}>
        <TextField
          select fullWidth size="small" label="Provider" value={provider}
          onChange={(e) => {
            const aiProvider = e.target.value as AIProvider;
            setJustSwitched(true);
            onChange({ aiProvider, aiModel: suggestedModel(aiProvider) });
          }}
        >
          {PROVIDERS.map((name) => <MenuItem key={name} value={name}>{labelOf(name, settings)}</MenuItem>)}
        </TextField>
        <ModelField
          provider={provider} name={labelOf(provider, settings)} value={settings.aiModel} list={list}
          onChange={(aiModel) => { setJustSwitched(false); onChange({ aiModel }); }}
        />
      </Box>
      {chosen && <Button sx={{ mt: 1, ml: -1.5 }} disabled={list?.status === 'loading'} onClick={() => void reload(chosen)}>Reload model list</Button>}
    </>
  );
}

export default function AiSection(props: SectionProps) {
  const { settings, onChange } = props;
  const lists = useAiLists(props);
  return (
    <>
      <SettingsSection title="API keys" description="Add a key for each provider you want to use.">
        <Box sx={{ display: 'grid', gap: 1 }}>
          {KEY_PROVIDERS.map((provider) => {
            const connection = connectionFor(provider, settings);
            return (
              <ApiKeyField
                key={provider} name={labelOf(provider)} value={settings.apiKeys[provider] ?? ''}
                onChange={(value) => onChange({ apiKeys: { ...settings.apiKeys, [provider]: value } })}
                connection={connection} list={lists.listFor(connection)} onVerify={lists.reload}
              />
            );
          })}
        </Box>
        <Alert severity="info" sx={{ mt: 1 }}>
          Keys are encrypted at rest in this browser and sent only to the provider they belong to. That stops
          casual inspection, but it is not a defence against malware on this profile, so use keys you can revoke.
        </Alert>
      </SettingsSection>

      <SettingsSection title="Custom provider" description="Any service or server with an OpenAI-compatible API, such as OpenRouter, Groq, LM Studio or a company gateway.">
        <CustomProviderFields {...props} connection={lists.custom} list={lists.listFor(lists.connection('custom'))} onCheck={lists.checkCustom} />
      </SettingsSection>

      <SettingsSection title="Default model" description="You can pick a different one each time you generate.">
        <DefaultModel {...props} {...lists} />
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
