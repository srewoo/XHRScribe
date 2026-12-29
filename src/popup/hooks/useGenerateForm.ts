import { useEffect, useRef, useState } from 'react';
import { useStore } from '@/store/useStore';
import { DEFAULT_FORM, GenerateForm } from '../components/generate/form';
import { recipients } from '../components/generate/gates';
import { providerOf } from '../components/modelOptions';

/** Form state, seeded once from the saved default model. */
export function useGenerateForm() {
  const { settings, loadSettings } = useStore();
  const [form, setForm] = useState<GenerateForm>(DEFAULT_FORM);
  const modelChosen = useRef(false);

  // The API key is added on the settings page, in another tab: refresh on return.
  useEffect(() => {
    void loadSettings();
    const refresh = () => { if (document.visibilityState === 'visible') void loadSettings(); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [loadSettings]);

  useEffect(() => {
    if (!settings || modelChosen.current) return;
    const model = settings.aiModel || DEFAULT_FORM.model;
    setForm((prev) => ({ ...prev, model, provider: providerOf(model) }));
  }, [settings]);

  const updateForm = (changes: Partial<GenerateForm>) => {
    if (changes.model) modelChosen.current = true;
    setForm((prev) => ({ ...prev, ...changes }));
  };

  const keyMissing = settings !== undefined && form.provider !== 'local' && !settings.apiKeys?.[form.provider];
  /** No provider can be asked, so the recording alone decides. */
  const noModel = keyMissing && recipients(form.provider, settings).length === 0;
  return { form, updateForm, keyMissing, noModel, settingsLoaded: settings !== undefined };
}
