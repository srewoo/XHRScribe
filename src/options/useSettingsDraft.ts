import { useCallback, useEffect, useState } from 'react';
import { StorageService } from '@/services/StorageService';
import { Logger } from '@/services/logging/Logger';
import { Settings } from '@/types';
import { defaultSettings } from './defaultSettings';

const SOURCE = 'OptionsApp';

export interface Notice {
  severity: 'success' | 'error';
  message: string;
}

/** Edits stay in a draft until saved, so the page can say what is unsaved. */
export function useSettingsDraft() {
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);

  const load = useCallback(async () => {
    let settings = defaultSettings();
    try {
      // NOTE: never log these settings: they contain decrypted API keys.
      settings = (await StorageService.getInstance().getSettings()) ?? settings;
    } catch (error) {
      Logger.getInstance().error('Failed to load settings', error, SOURCE);
      setNotice({ severity: 'error', message: "Your settings couldn't be read, so defaults are shown. If this keeps happening, use Clear encrypted data under Advanced." });
    }
    setSaved(settings);
    setDraft(settings);
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const update = (changes: Partial<Settings>) => {
    setNotice(null);
    setDraft((prev) => prev && { ...prev, ...changes });
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await StorageService.getInstance().saveSettings(draft);
      setSaved(draft);
      setNotice({ severity: 'success', message: 'Settings saved' });
    } catch (error) {
      Logger.getInstance().error('Failed to save settings', error, SOURCE);
      setNotice({ severity: 'error', message: "Settings weren't saved. Try again." });
    } finally {
      setSaving(false);
    }
  };

  const clearEncryptedData = async () => {
    try {
      await StorageService.getInstance().resetCorruptedData();
      await load();
      setNotice({ severity: 'success', message: 'Encrypted data cleared. Add your API keys again.' });
    } catch (error) {
      Logger.getInstance().error('Failed to clear encrypted data', error, SOURCE);
      setNotice({ severity: 'error', message: "The data wasn't cleared. Try again." });
    }
  };

  return { draft, dirty, saving, notice, update, save, discard: () => setDraft(saved), resetToDefaults: () => update(defaultSettings()), clearEncryptedData };
}
